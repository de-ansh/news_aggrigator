import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from './test/temp-db.js';
import { installOwnerAuth } from './owner-auth.js';
import { explainRoutes, keyTerms, sentences, localWriter, tidy, explanationEvidence, canonicalPassage, sourceSelectionSummary, fallbackSourceSummary, type Write } from './explain.js';

// Fictional text only. "pool" sentences are the article's subject; the "lunch" ones are an aside.
const TEXT = [
  'The connection pool ceiling was raised from 512 to 4096 on every node.',
  'The team had a long lunch while the deploy finished in the background.',
  'Because the pool change skipped the canary, every node picked it up at once.',
  'The database ran out of file descriptors when the pool grew that large.',
  'Health checks failed, and the load balancer drained the nodes that used the pool.',
  'Engineers rolled back the pool setting after 38 minutes, and TLS sessions recovered.',
].join(' ');

const temp = createTempDb();
const owner = 'owner@example.test';
const calls = { embed: 0, write: 0 };
const embed = async (inputs: string[]) => {
  calls.embed++;
  return inputs.map((s) => { const v = [s.includes('pool') ? 1 : 0.1, s.includes('lunch') ? 1 : 0.1]; const n = Math.hypot(...v); return v.map((x) => x / n); });
};
let writeReply = 'In plain words: they made a setting bigger and it broke things.';
const selectedReply=JSON.stringify({takeaway:1,howItWorks:[3,4,5],whyItMatters:[6]});
const selectedPlain=(text=TEXT)=>sourceSelectionSummary(text,selectedReply);
const write: Write = async (_system,user) => { calls.write++; return user.includes('SOURCE SENTENCES:')?selectedReply:writeReply; };

async function app(opts: { embed?: typeof embed | null; write?: Write | null; savedWriteMs?: number } = {}) {
  const a = Fastify();
  installOwnerAuth(a, owner);
  await a.register(explainRoutes, { db: temp.db, embed: opts.embed === undefined ? embed : opts.embed, write: opts.write === undefined ? write : opts.write, savedWriteMs: opts.savedWriteMs });
  return a;
}
const source = await temp.db.source.create({ data: { title: 'Fictional feed', feedUrl: 'https://example.test/rss' } });
const article = (plainText: string | null) => temp.db.article.create({ data: { sourceId: source.id, title: 'A fictional outage', canonicalUrl: 'https://example.test/' + Math.random(), status: 'extracted', ...(plainText === null ? {} : { content: { create: { plainText } } }) } });
const post = (a: Awaited<ReturnType<typeof app>>, url: string, payload?: object) => a.inject({ method: 'POST', url, headers: { 'x-forwarded-email': owner }, payload: payload ?? {} });
after(async () => { await temp.cleanup(); });

test('sentences skips fragments and very long runs', () => {
  assert.deepEqual(sentences('Short. ' + TEXT).length, 6);
  assert.equal(sentences('x'.repeat(900) + '. A normal sentence about something here.').length, 1);
  const long = Array.from({ length: 100 }, (_, i) => `Fictional sentence number ${i} says something.`).join(' ');
  const picked = sentences(long);
  assert.equal(picked.length, 24);
  assert.ok(picked[0].includes('number 0 ') && picked[23].includes('number 99 '), 'spread across the whole article');
});

test('key terms are acronyms and repeated names, most frequent first', () => {
  const terms = keyTerms('We use TLS and DNS. The Load Balancer talks TLS. Load Balancer health matters. Hello there.');
  assert.deepEqual(terms.slice(0, 3), ['TLS', 'Load Balancer', 'DNS']);
  assert.ok(!terms.includes('Hello') && !terms.includes('We'));
  assert.ok(!keyTerms('Make It Your Own. Between June and May we shipped TLS.').some((t) => t.includes(' ')), 'one-off headings are not terms');
});

test('status says which parts are on', async () => {
  const get = async (a: Awaited<ReturnType<typeof app>>) => (await a.inject({ url: '/api/explain/status', headers: { 'x-forwarded-email': owner } })).json();
  assert.deepEqual(await get(await app()), { enabled: true, simpler: true });
  assert.deepEqual(await get(await app({ write: null })), { enabled: true, simpler: false });
  assert.deepEqual(await get(await app({ embed: null, write: null })), { enabled: false, simpler: false });
});

test('explains an article from its central sentences, once, and serves the saved copy after', async () => {
  const a = await app();
  const { id } = await article(TEXT);
  calls.embed = 0; calls.write = 0;
  const first = await post(a, `/api/articles/${id}/explain`);
  assert.equal(first.statusCode, 200);
  const body = first.json();
  assert.equal(body.mainPoint.length, 3);
  assert.ok(body.mainPoint.every((s: string) => s.includes('pool')), 'the aside about lunch is not a main point');
  assert.deepEqual(body.mainPoint, [...body.mainPoint].sort((x: string, y: string) => TEXT.indexOf(x) - TEXT.indexOf(y)), 'kept in article order');
  assert.equal(body.plain, selectedPlain());
  assert.equal(body.sourceStructured,true);
  assert.ok(body.keyTerms.includes('TLS'));
  assert.deepEqual((await post(a, `/api/articles/${id}/explain`)).json(), body);
  assert.equal(calls.write, 1);
});

test('without the writing model it still gives the main point, and adds plain words once the model is back', async () => {
  const { id } = await article(TEXT);
  const noWriter = (await post(await app({ write: null }), `/api/articles/${id}/explain`)).json();
  assert.equal(noWriter.plain, null);
  assert.equal(noWriter.mainPoint.length, 3);
  assert.equal((await post(await app(), `/api/articles/${id}/explain`)).json().plain, selectedPlain());
});

test('a writing failure still returns the main point and is retried next time', async () => {
  const { id } = await article(TEXT);
  const failing = async () => { throw new Error('Local model unavailable'); };
  const r = await post(await app({ write: failing }), `/api/articles/${id}/explain`);
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().plain, null);
  assert.equal((await post(await app(), `/api/articles/${id}/explain`)).json().plain, selectedPlain());
});

test('nothing to explain without text, and off without the models', async () => {
  const { id } = await article(null);
  assert.equal((await post(await app(), `/api/articles/${id}/explain`)).statusCode, 404);
  assert.equal((await post(await app(), `/api/articles/999999/explain`)).statusCode, 404);
  const { id: other } = await article(TEXT);
  assert.equal((await post(await app({ embed: null, write: null }), `/api/articles/${other}/explain`)).statusCode, 503);
});

test('a passage must come from the article; whitespace may differ', async () => {
  const a = await app();
  const { id } = await article(TEXT);
  assert.equal((await post(a, `/api/articles/${id}/explain-passage`, { text: 'Something this article never says at all.' })).statusCode, 400);
  assert.equal((await post(a, `/api/articles/${id}/explain-passage`, { text: 'short' })).statusCode, 400);
  const ok = await post(a, `/api/articles/${id}/explain-passage`, { text: 'The database ran out of\n   file descriptors when the pool grew that large.' });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(ok.json(), { simpler: writeReply });
  assert.equal((await post(await app({ write: null }), `/api/articles/${id}/explain-passage`, { text: 'The database ran out of file descriptors when the pool grew that large.' })).statusCode, 503);
});

test('the writer refuses an unapproved model before sending any text', async () => {
  const sent: string[] = [];
  const transport = (async (url: string) => {
    sent.push(String(url));
    return new Response(JSON.stringify({ models: [{ name: 'qwen2.5:1.5b', digest: 'b'.repeat(64) }] }));
  }) as unknown as typeof fetch;
  const w = localWriter({ READER_WRITER_ENABLED: '1', READER_WRITER_DIGEST: 'a'.repeat(64) }, transport)!;
  await assert.rejects(w('system', 'user', AbortSignal.timeout(1000)), /Approved model unavailable/);
  assert.deepEqual(sent.map((u) => new URL(u).pathname), ['/api/tags']);
  assert.equal(new URL(sent[0]).host, 'reader-writer:11434');
  await assert.rejects(localWriter({ READER_WRITER_ENABLED: '1', READER_WRITER_DIGEST: 'a'.repeat(64), READER_WRITER_TRANSPORT: 'loopback' }, transport)!('s', 'u', AbortSignal.timeout(1000)));
  assert.equal(new URL(sent[1]).host, '127.0.0.1:11435');
  assert.equal(localWriter({ READER_WRITER_ENABLED: '1', READER_WRITER_DIGEST: 'nope' }), null);
  assert.equal(localWriter({}), null);
});

test('tidy drops comparisons and repeated sentences from the small model', () => {
  assert.equal(tidy("The DNS got simpler. It's like moving house. This makes it reliable. It is like a club. This makes it reliable."), 'The DNS got simpler. This makes it reliable.');
  assert.equal(tidy("It's like a toy."), "It's like a toy.", 'never empties the answer');
  assert.equal(tidy('Names are copied to storage. This helps, just like how you remember where a friend lives. It is similar to how a map works.'), 'Names are copied to storage.');
});

test('a stalled writer does not hold back a saved main point', async () => {
  const { id } = await article(TEXT);
  await post(await app({ write: null }), `/api/articles/${id}/explain`);
  const stalled = (_s: string, _u: string, signal: AbortSignal) => new Promise<string>((_, reject) => signal.addEventListener('abort', () => reject(new Error('timed out'))));
  const keepAlive = setTimeout(() => {}, 5000); // AbortSignal.timeout alone doesn't keep the test process running
  const started = Date.now();
  const r = await post(await app({ write: stalled, savedWriteMs: 50 }), `/api/articles/${id}/explain`);
  clearTimeout(keepAlive);
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().plain, null);
  assert.ok(Date.now() - started < 2000);
});

test('two taps at once do the work once; a saved view does not write again', async () => {
  const { id } = await article(TEXT);
  let embeds = 0, writes = 0;
  const slowEmbed = async (inputs: string[]) => { embeds++; await new Promise((r) => setTimeout(r, 50)); return embed(inputs); };
  const counted = temp.db.$extends({ query: { articleExplanation: { async upsert({ args, query }) { writes++; return query(args); } } } }) as unknown as typeof temp.db;
  const a = Fastify();
  installOwnerAuth(a, owner);
  await a.register(explainRoutes, { db: counted, embed: slowEmbed, write });
  const [one, two] = await Promise.all([post(a, `/api/articles/${id}/explain`), post(a, `/api/articles/${id}/explain`)]);
  assert.deepEqual(one.json(), two.json());
  assert.equal(embeds, 1);
  assert.equal(writes, 1);
  await post(a, `/api/articles/${id}/explain`);
  assert.equal(writes, 1, 'nothing changed, nothing written');
});

test('a selection with footnote numbers or list bullets still counts as the article text', async () => {
  const a = await app();
  const { id } = await article('Intro sentence for the fictional piece. The pool grew to 4096 [1] connections on each node that day. Next part.\n• The database ran out of descriptors.\n• Health checks failed.');
  assert.equal((await post(a, `/api/articles/${id}/explain-passage`, { text: 'The pool grew to 4096 1 connections on each node that day.' })).statusCode, 200);
  assert.equal((await post(a, `/api/articles/${id}/explain-passage`, { text: 'The database ran out of descriptors.\nHealth checks failed.' })).statusCode, 200);
  assert.equal((await post(a, `/api/articles/${id}/explain-passage`, { text: 'The database ran out of patience and went home.' })).statusCode, 400);
  assert.equal((await post(a, `/api/articles/${id}/explain-passage`, { text: '1234 5678 9012 3456 7890' })).statusCode, 400, 'no letters, no match');
});


test('the writer receives the whole short article, not only three central sentences', async () => {
  const { id } = await article(TEXT);
  let prompt = '';
  const capture: Write = async (_system, user) => { prompt = user; return selectedReply; };
  const response = await post(await app({ write: capture }), `/api/articles/${id}/explain`);
  assert.equal(response.statusCode, 200);
  assert.ok(prompt.includes('4096') && prompt.includes('38 minutes') && prompt.includes('file descriptors'));
  assert.ok(TEXT.split(/(?<=[.!?])\s+/).every(line=>prompt.includes(line)));
  assert.ok(prompt.includes('SOURCE SENTENCES')&&prompt.includes('howItWorks')&&prompt.includes('whyItMatters'));
  assert.ok(response.json().evidence.length > 3);
  assert.ok(response.json().evidence.every((quote: string) => TEXT.includes(quote)));
  assert.equal(response.json().plain, selectedPlain());
  assert.equal(response.headers['cache-control'], 'no-store');
});

test('long evidence is bounded, exact, chronological, and reaches the conclusion', () => {
  const long = Array.from({ length: 100 }, (_, i) => `Section ${i}: ${'The technical system explains a realistic operational issue and how the team fixed it. '.repeat(3).replace(/[.] /g, ', ')} The result was measured at ${i + 10} requests.`).join(' ');
  const picked = sentences(long);
  const evidence = explanationEvidence(long, picked, [picked[5], picked[10], picked[15]]);
  assert.ok(Buffer.byteLength(evidence) <= 3000);
  const quotes = evidence.split('\n');
  assert.ok(quotes.length >= 5);
  const normalized = long.replace(/\s+/g, ' ').trim();
  assert.ok(quotes.every(q => normalized.includes(q)));
  assert.ok(quotes.includes(picked[0]) && quotes.includes(picked.at(-1)!));
  const positions = quotes.map(q => normalized.indexOf(q));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
});

test('an old cached explanation is regenerated, as is a changed article', async () => {
  const { id } = await article(TEXT);
  await temp.db.articleExplanation.create({ data: { articleId: id, mainPoint: JSON.stringify(['old']), keyTerms: '[]', plain: 'Old vague summary' } });
  let prompts = 0;
  const capture: Write = async (_system, user) => { prompts++; return selectedReply; };
  const a = await app({ write: capture });
  assert.equal((await post(a, `/api/articles/${id}/explain`)).json().plain, selectedPlain());
  assert.equal(prompts, 1);
  const updated = await temp.db.articleExplanation.findUniqueOrThrow({ where: { articleId: id } });
  assert.match(updated.inputHash!, /^[a-f0-9]{64}$/);
  await post(a, `/api/articles/${id}/explain`);
  assert.equal(prompts, 1);
  await temp.db.articleContent.update({ where: { articleId: id }, data: { plainText: TEXT.replace('38 minutes', '73 minutes') } });
  assert.equal((await post(a, `/api/articles/${id}/explain`)).json().plain, selectedPlain(TEXT.replace('38 minutes','73 minutes')));
  assert.equal(prompts, 2);
});

test('untrusted model prose falls back to exact source facts rather than displaying unsupported numbers', async () => {
  const { id } = await article(TEXT);
  const bad: Write = async () => 'The outage took 999 minutes.';
  const a = await app({ write: bad });
  const response = await post(a, `/api/articles/${id}/explain`);
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().plain, fallbackSourceSummary(TEXT,response.json().mainPoint));
  assert.ok(!response.json().plain.includes('999'));
  assert.equal(response.json().sourceStructured,true);
  assert.equal(response.json().mainPoint.length, 3);
  assert.equal((await post(a, `/api/articles/${id}/explain-passage`, { text: 'The connection pool ceiling was raised from 512 to 4096 on every node.' })).statusCode, 503);
});

test('passage input cannot swap quantities; punctuation variants use the stored source', async () => {
  const text = 'The pool grew to 4096 [1] connections on each node that day.';
  const { id } = await article(text);
  let input = '';
  const capture: Write = async (_system, user) => { input = user; return 'The pool grew to 4,096 connections.'; };
  const a = await app({ write: capture });
  const altered = await post(a, `/api/articles/${id}/explain-passage`, { text: 'The pool grew to 9999 1 connections on each node that day.' });
  assert.equal(altered.statusCode, 400);
  const ok = await post(a, `/api/articles/${id}/explain-passage`, { text: 'The pool grew to 4096 1 connections on each node that day.' });
  assert.equal(ok.statusCode, 200);
  assert.ok(input.includes('4096 [1] connections'));
  assert.equal(canonicalPassage('−20% was the measured change in traffic.', '20 was the measured change in traffic.'), '−20% was the measured change in traffic');
});

test('writer formatting retains bullet breaks and rejects invalid transport selection', () => {
  assert.equal(tidy('- A technical fact.\n- A second fact.\n- A third fact.'), '- A technical fact.\n- A second fact.\n- A third fact.');
  assert.equal(localWriter({ READER_WRITER_ENABLED: '1', READER_WRITER_DIGEST: 'a'.repeat(64), READER_WRITER_TRANSPORT: 'other' }), null);
});

test('the private writer keeps its pinned origin and bounded request/response', async () => {
  const env = { READER_WRITER_ENABLED: '1', READER_WRITER_DIGEST: 'a'.repeat(64) };
  const signal = AbortSignal.timeout(1000);
  let request: Record<string, unknown> | undefined;
  const transport = (async (url: string, options: RequestInit) => {
    assert.equal(new URL(url).host, 'reader-writer:11434');
    assert.equal(options.redirect, 'error');
    if (url.endsWith('/api/tags')) return new Response(JSON.stringify({ models: [{ name: 'qwen2.5:1.5b', digest: 'a'.repeat(64) }] }));
    request = JSON.parse(String(options.body));
    return new Response(JSON.stringify({ message: { content: '- One detail.\n- Another detail.' } }));
  }) as unknown as typeof fetch;
  assert.equal(await localWriter(env, transport)!('system', 'source', signal), '- One detail.\n- Another detail.');
  assert.equal(request?.stream, false);
  assert.equal((request?.options as { num_predict: number }).num_predict, 420);
  const oversized = (async () => new Response('a'.repeat(200001))) as unknown as typeof fetch;
  await assert.rejects(localWriter(env, oversized)!('system', 'source', signal), /Invalid model response/);
});

test('non-owner requests cannot send article text to a model', async () => {
  const { id } = await article(TEXT);
  let called = false;
  const a = await app({ write: async () => { called = true; return 'not authorized'; } });
  const url = `/api/articles/${id}/explain`;
  assert.equal((await a.inject({ method: 'POST', url })).statusCode, 401);
  assert.equal((await a.inject({ method: 'POST', url, headers: { 'x-forwarded-email': 'other@example.test' } })).statusCode, 403);
  assert.equal(called, false);
});


test('simplify and explain further are separate source-bound modes and caches', async () => {
  const { id } = await article(TEXT);
  const prompts: string[] = [];
  const a = await app({ write: async (_s, u) => { prompts.push(u); return u.includes('step by step') ? 'More technical detail.' : 'Clearer words.'; } });
  const text = 'The connection pool ceiling was raised from 512 to 4096 on every node.';
  const url = `/api/articles/${id}/explain-passage`;
  assert.deepEqual((await post(a, url, { text })).json(), { simpler: 'Clearer words.' });
  assert.deepEqual((await post(a, url, { text, mode: 'detail' })).json(), { simpler: 'More technical detail.' });
  assert.equal(prompts.length, 2);
  assert.ok(prompts.every(p => p.includes(text)));
  assert.deepEqual((await post(a, url, { text, mode: 'detail' })).json(), { simpler: 'More technical detail.' });
  assert.equal(prompts.length, 2);
  assert.equal((await post(a, url, { text, mode: 'anything' })).statusCode, 400);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function slowApp(opts: { embed?: typeof embed; write?: Write }) {
  const a = Fastify();
  installOwnerAuth(a, owner);
  await a.register(explainRoutes, { db: temp.db, embed: opts.embed ?? embed, write: opts.write ?? write, answerWithinMs: 50 });
  return a;
}

test('slow work answers "pending" quickly, and the next ask gets the result (proxies cut requests at 30 s)', async () => {
  const { id } = await article(TEXT);
  let embeds = 0;
  const a = await slowApp({ embed: async (inputs) => { embeds++; await sleep(200); return embed(inputs); } });
  const first = await post(a, `/api/articles/${id}/explain`);
  assert.equal(first.statusCode, 202);
  assert.deepEqual(first.json(), { pending: true });
  assert.equal((await post(a, `/api/articles/${id}/explain`)).statusCode, 202, 'still working: joins the same job');
  await sleep(300);
  const done = await post(a, `/api/articles/${id}/explain`);
  assert.equal(done.statusCode, 200);
  assert.equal(done.json().mainPoint.length, 3);
  assert.equal(embeds, 1);
});

test('a failure that happened while nobody was waiting is reported once, then a new ask tries again', async () => {
  const { id } = await article(TEXT);
  let tries = 0;
  const a = await slowApp({ embed: async () => { tries++; await sleep(100); throw new Error('Local model unavailable'); } });
  assert.equal((await post(a, `/api/articles/${id}/explain`)).statusCode, 202);
  await sleep(200);
  assert.equal((await post(a, `/api/articles/${id}/explain`)).statusCode, 503);
  assert.equal((await post(a, `/api/articles/${id}/explain`)).statusCode, 202);
  assert.equal(tries, 2);
});

test('a slow passage also answers "pending", then the simpler words', async () => {
  const { id } = await article(TEXT);
  const a = await slowApp({ write: async () => { await sleep(200); return 'Simpler, slowly.'; } });
  const text = 'The database ran out of file descriptors when the pool grew that large.';
  assert.equal((await post(a, `/api/articles/${id}/explain-passage`, { text })).statusCode, 202);
  await sleep(300);
  assert.deepEqual((await post(a, `/api/articles/${id}/explain-passage`, { text })).json(), { simpler: 'Simpler, slowly.' });
});

test('pending simplify and technical detail jobs remain separate and owner/source-bound', async () => {
  const { id } = await article(TEXT);
  const prompts: string[] = [];
  const a = await slowApp({ write: async (_s, u) => { prompts.push(u); await sleep(250); return u.includes('step by step') ? 'The ceiling became 4096.' : 'The ceiling was raised from 512.'; } });
  const url = `/api/articles/${id}/explain-passage`;
  const text = 'The connection pool ceiling was raised from 512 to 4096 on every node.';
  const [simple, detail] = await Promise.all([post(a,url,{text}),post(a,url,{text,mode:'detail'})]);
  assert.equal(simple.statusCode,202); assert.equal(detail.statusCode,202);
  assert.equal((await a.inject({method:'POST',url,payload:{text},headers:{'x-forwarded-email':'other@example.test'}})).statusCode,403);
  assert.equal((await post(a,url,{text:text.replace('4096','9999'),mode:'detail'})).statusCode,400);
  await sleep(350);
  assert.deepEqual((await post(a,url,{text})).json(),{simpler:'The ceiling was raised from 512.'});
  assert.deepEqual((await post(a,url,{text,mode:'detail'})).json(),{simpler:'The ceiling became 4096.'});
  assert.equal(prompts.length,2); assert.ok(prompts.every(x=>x.includes(text)));
});

test('late background explanation cannot overwrite or return evidence for a replaced article', async () => {
  const { id } = await article(TEXT);
  let release!:()=>void; let began!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const started=new Promise<void>(resolve=>{began=resolve;});
  const a=await slowApp({write:async (_s,u)=>{if(u.includes('38 minutes')){began();await gate;return selectedReply;}return selectedReply;}});
  const url=`/api/articles/${id}/explain`;
  try {
    assert.equal((await post(a,url)).statusCode,202); await started;
    await temp.db.articleContent.update({where:{articleId:id},data:{plainText:TEXT.replace('38 minutes','73 minutes')}});
    let current=await post(a,url);
    for(let i=0;current.statusCode===202&&i<8;i++){await sleep(60);current=await post(a,url);}
    assert.equal(current.statusCode,200);assert.equal(current.json().plain,selectedPlain(TEXT.replace('38 minutes','73 minutes')));
    assert.ok(current.json().evidence.every((x:string)=>!x.includes('38 minutes')));
    release();await sleep(150);
    const after=await post(a,url);assert.equal(after.statusCode,200);assert.equal(after.json().plain,selectedPlain(TEXT.replace('38 minutes','73 minutes')));
    const cached=await temp.db.articleExplanation.findUniqueOrThrow({where:{articleId:id}});assert.equal(cached.plain,selectedPlain(TEXT.replace('38 minutes','73 minutes')));
  } finally {release();}
});

test('tidy retains headings and removes all comparison forms', () => {
  assert.equal(tidy('HOW IT WORKS\n- The system queues work. Just like a shop.\n- It handles retries. Similar to how a person waits.\n- The queue bounds load.'),'HOW IT WORKS\n- The system queues work.\n- It handles retries.\n- The queue bounds load.');
});


test('article source selection renders only exact evidence and rejects extraneous prose or invalid IDs',()=>{
  const text=TEXT+' Results from the proposed mitigation have not been measured.';
  const summary=sourceSelectionSummary(text,selectedReply)!;
  assert.ok(summary.includes('not been measured'));
  const regrouped=sourceSelectionSummary(text,JSON.stringify({takeaway:1,howItWorks:[3,5],whyItMatters:[4,7]}))!;
  assert.ok(regrouped.split('WHY IT MATTERS:')[0].includes('file descriptors'),'cause belongs in the mechanism, not the implications');
  assert.ok(summary.split('\n').filter(line=>!line.endsWith(':')).every(line=>text.includes(line.replace(/^[-] /,''))));
  assert.equal(sourceSelectionSummary(text,'{"takeaway":1,"howItWorks":[999],"whyItMatters":[]}'),null);
  assert.equal(sourceSelectionSummary(text,'{"takeaway":1,"howItWorks":[2],"whyItMatters":[],"claim":"fabricated"}'),null);
});


test('invalid model selection still produces a useful deterministic source-only explanation',()=>{
  const result=fallbackSourceSummary(TEXT,[TEXT.split(/(?<=[.!?])\s+/)[0]])!;
  assert.ok(result.includes('512 to 4096'));assert.ok(result.includes('38 minutes'));assert.ok(result.split('\n').filter(line=>!line.endsWith(':')).every(line=>TEXT.includes(line.replace(/^[-] /,''))));
});

test('book passages: the owner\'s own book only, same limits and checks as articles', async () => {
  const a = await app();
  const book = await temp.db.book.create({ data: { userEmail: owner, title: 'A fictional handbook', driveFileId: 'drive-fixture-' + Math.random(), mimeType: 'application/epub+zip' } });
  const other = await temp.db.book.create({ data: { userEmail: 'other@example.test', title: 'Not yours', driveFileId: 'drive-fixture-' + Math.random(), mimeType: 'application/pdf' } });
  const passage = 'The cache was rebuilt from scratch every night, so the first requests of the day were slow.';
  writeReply = 'Every night the cache is emptied and refilled, which makes the morning requests slower.';
  const ok = await post(a, `/api/books/${book.id}/explain-passage`, { text: passage });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(ok.json().simpler, writeReply);
  const calls0 = calls.write;
  assert.equal((await post(a, `/api/books/${book.id}/explain-passage`, { text: passage })).json().simpler, writeReply);
  assert.equal(calls.write, calls0, 'the same passage is answered from the cache');
  assert.equal((await post(a, `/api/books/${book.id}/explain-passage`, { text: passage, mode: 'detail' })).statusCode, 200);
  assert.equal((await post(a, `/api/books/${other.id}/explain-passage`, { text: passage })).statusCode, 404);
  assert.equal((await post(a, `/api/books/999999/explain-passage`, { text: passage })).statusCode, 404);
  assert.equal((await post(a, `/api/books/abc/explain-passage`, { text: passage })).statusCode, 404);
  assert.equal((await post(a, `/api/books/${book.id}/explain-passage`, { text: 'short' })).statusCode, 400);
  writeReply = 'It was slow for 45 minutes every morning.'; // a number the passage never gives
  assert.equal((await post(a, `/api/books/${book.id}/explain-passage`, { text: 'The nightly rebuild made the first requests of the day noticeably slow.' })).statusCode, 503);
  assert.equal((await post(await app({ write: null }), `/api/books/${book.id}/explain-passage`, { text: passage })).statusCode, 503);
});
