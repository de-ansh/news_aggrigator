import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from './test/temp-db.js';
import { installOwnerAuth } from './owner-auth.js';
import { explainRoutes, keyTerms, sentences, localWriter, tidy, type Write } from './explain.js';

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
const write: Write = async () => { calls.write++; return writeReply; };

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
  assert.equal(body.plain, writeReply);
  assert.ok(body.keyTerms.includes('TLS'));
  assert.deepEqual((await post(a, `/api/articles/${id}/explain`)).json(), body);
  assert.equal(calls.write, 1);
});

test('without the writing model it still gives the main point, and adds plain words once the model is back', async () => {
  const { id } = await article(TEXT);
  const noWriter = (await post(await app({ write: null }), `/api/articles/${id}/explain`)).json();
  assert.equal(noWriter.plain, null);
  assert.equal(noWriter.mainPoint.length, 3);
  assert.equal((await post(await app(), `/api/articles/${id}/explain`)).json().plain, writeReply);
});

test('a writing failure still returns the main point and is retried next time', async () => {
  const { id } = await article(TEXT);
  const failing = async () => { throw new Error('Local model unavailable'); };
  const r = await post(await app({ write: failing }), `/api/articles/${id}/explain`);
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().plain, null);
  assert.equal((await post(await app(), `/api/articles/${id}/explain`)).json().plain, writeReply);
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
