import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from '../test/temp-db.js';
import { installOwnerAuth } from '../owner-auth.js';
import { localEmbedding, semanticRoutes, MODEL } from './semantic-search.js';

const digest = '1'.repeat(64);
const config = { SEMANTIC_SEARCH_ENABLED: '1', SEMANTIC_MODEL_DIGEST: digest };
function vec(x: number, y = 0) { return [x, y, ...Array(766).fill(0)]; }

test('default off; invalid digest fails closed; fixed localhost, digest gate, redirect refusal and embeddings validation', async () => {
  assert.equal(localEmbedding({}), null);
  assert.equal(localEmbedding({ SEMANTIC_SEARCH_ENABLED: '1' }), null);
  const calls: { url: string; init?: RequestInit }[] = [];
  const fake = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return Response.json(url.endsWith('/tags') ? { models: [{ name: MODEL, digest }] } : { embeddings: [vec(3, 4)] });
  }) as typeof fetch;
  assert.equal(localEmbedding({...config,SEMANTIC_MODEL_TRANSPORT:'http://internet.example'},fake),null);
  const privateEmbed=localEmbedding({...config,SEMANTIC_MODEL_TRANSPORT:'private-compose'},fake)!;
  await privateEmbed(['synthetic'],AbortSignal.timeout(1000));
  assert.deepEqual(calls.map(c=>c.url),['http://reader-embedding:11434/api/tags','http://reader-embedding:11434/api/embed']);
  calls.length=0;
  const embed = localEmbedding(config, fake)!;
  const result = await embed(['search_query: synthetic'], AbortSignal.timeout(1000));
  assert.equal(result[0][0], .6);
  assert.equal(result[0][1], .8);
  assert.deepEqual(calls.map(c => c.url), ['http://127.0.0.1:11434/api/tags', 'http://127.0.0.1:11434/api/embed']);
  assert.ok(calls.every(c => c.init?.redirect === 'error'));
  const body = JSON.parse(calls[1].init!.body as string);
  assert.equal(body.model, MODEL);
  assert.equal(body.truncate, false);
  let requests = 0;
  const wrong = localEmbedding(config, (async () => { requests++; return Response.json({ models: [{ name: MODEL, digest: '0'.repeat(64) }] }); }) as typeof fetch)!;
  await assert.rejects(wrong(['secret text'], AbortSignal.timeout(1000)));
  assert.equal(requests, 1); // text was never sent
  const malformed = localEmbedding(config, (async (url: string) => Response.json(url.endsWith('/tags') ? { models: [{ name: MODEL, digest }] } : { embeddings: [[1, 2]] })) as typeof fetch)!;
  await assert.rejects(malformed(['synthetic'], AbortSignal.timeout(1000)));
});

test('owner-only saved excerpts and explicit notes, ranked, bounded, fresh after removals, no-store', async () => {
  const { db, cleanup } = createTempDb();
  const app = Fastify();
  installOwnerAuth(app, 'owner@example.test');
  const seen: string[] = [];
  await app.register(semanticRoutes, { db, embed: async inputs => {
    seen.push(...inputs);
    return inputs.map(text => /search_query|event bus/.test(text) ? vec(1) : vec(0, 1));
  } });
  const send = (body: object, email?: string) => app.inject({ method: 'POST', url: '/api/semantic/search', headers: email ? { 'x-forwarded-email': email } : {}, payload: body });
  try {
    const source = await db.source.create({ data: { feedUrl: 'https://example.test/feed', title: 'Fixtures' } });
    const a = await db.article.create({ data: { sourceId: source.id, title: 'Messaging patterns', canonicalUrl: 'https://example.test/1', content: { create: { plainText: 'An event bus decouples services.' + 'x'.repeat(6000) } } } });
    const b = await db.article.create({ data: { sourceId: source.id, title: 'Other article', canonicalUrl: 'https://example.test/2', content: { create: { plainText: 'PRIVATE_OTHER_OWNER' } } } });
    await db.userArticleState.createMany({ data: [
      { userEmail: 'owner@example.test', articleId: a.id, isStarred: true, notes: 'event bus links producers to consumers' },
      { userEmail: 'other@example.test', articleId: b.id, isStarred: true, notes: 'PRIVATE_OTHER_NOTE' },
    ] });
    const own = await db.book.create({ data: { userEmail: 'owner@example.test', driveFileId: 'private-drive-file-id', title: 'Software architecture', mimeType: 'application/pdf' } });
    const other = await db.book.create({ data: { userEmail: 'other@example.test', driveFileId: 'private-drive-file-id', title: 'PRIVATE_OTHER_BOOK', mimeType: 'application/pdf' } });
    await db.bookMark.createMany({ data: [
      { bookId: own.id, kind: 'highlight', position: '1', excerpt: 'event bus uses asynchronous delivery' },
      { bookId: other.id, kind: 'highlight', position: '1', excerpt: 'PRIVATE_OTHER_HIGHLIGHT' },
    ] });
    assert.equal((await send({ query: 'asynchronous communication', consent: true })).statusCode, 401);
    assert.equal((await send({ query: 'x', consent: true }, 'other@example.test')).statusCode, 403);
    assert.equal((await send({ query: 'x' }, 'owner@example.test')).statusCode, 400);
    assert.equal(seen.length, 0);
    const response = await send({ query: 'asynchronous communication', consent: true }, 'owner@example.test');
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.ok(response.json().matches.some((m: { kind: string }) => m.kind === 'book-highlight'));
    assert.ok(response.json().matches.some((m: { kind: string }) => m.kind === 'article'));
    assert.ok(seen.every(s => !/PRIVATE_OTHER|private-drive-file-id/.test(s)));
    assert.ok(seen.every(s => s.length < 2200));
    await db.userArticleState.updateMany({ where: { userEmail: 'owner@example.test' }, data: { isStarred: false, notes: null } });
    await db.bookMark.deleteMany({ where: { bookId: own.id } });
    seen.length = 0;
    const empty = await send({ query: 'asynchronous communication', consent: true }, 'owner@example.test');
    assert.equal(empty.statusCode, 200);
    assert.equal(empty.json().passagesSearched, 0);
    assert.equal(seen.length, 0);
  } finally { await app.close(); await cleanup(); }
});

test('prepared passages stay in memory: the next search embeds only the query, and a slow model never holds a search long', async () => {
  const { db, cleanup } = createTempDb();
  const app = Fastify();
  installOwnerAuth(app, 'owner@example.test');
  const seen: string[] = [];
  let hold: Promise<void> | null = null;
  await app.register(semanticRoutes, { db, waitMs: 50, embed: async inputs => {
    seen.push(...inputs);
    if (hold && inputs.some(t => t.startsWith('search_document:'))) await hold;
    return inputs.map(text => /search_query|queue/.test(text) ? vec(1) : vec(0, 1));
  } });
  const send = () => app.inject({ method: 'POST', url: '/api/semantic/search', headers: { 'x-forwarded-email': 'owner@example.test' }, payload: { query: 'queues', consent: true } });
  try {
    const source = await db.source.create({ data: { feedUrl: 'https://example.test/feed', title: 'Fixtures' } });
    const a = await db.article.create({ data: { sourceId: source.id, title: 'Queues', canonicalUrl: 'https://example.test/q', content: { create: { plainText: 'A queue smooths bursts.' } } } });
    await db.userArticleState.create({ data: { userEmail: 'owner@example.test', articleId: a.id, isStarred: true } });
    const first = await send();
    assert.equal(first.statusCode, 200, first.body);
    assert.equal(first.json().passagesSearched, 1);
    assert.equal(first.json().passagesPending, 0);
    seen.length = 0;
    const again = await send();
    assert.equal(again.json().matches.length, 1);
    assert.deepEqual(seen, ['search_query: queues']);
    let release!: () => void;
    hold = new Promise(r => { release = r; });
    const b = await db.article.create({ data: { sourceId: source.id, title: 'Later', canonicalUrl: 'https://example.test/l', content: { create: { plainText: 'Backpressure on a queue.' } } } });
    await db.userArticleState.create({ data: { userEmail: 'owner@example.test', articleId: b.id, isStarred: true } });
    const started = Date.now();
    const partial = await send();
    assert.ok(Date.now() - started < 2000);
    assert.equal(partial.json().passagesSearched, 1);
    assert.equal(partial.json().passagesPending, 1);
    release(); hold = null;
    await new Promise(r => setTimeout(r, 20));
    const done = await send();
    assert.equal(done.json().passagesSearched, 2);
    assert.equal(done.json().passagesPending, 0);
  } finally { await app.close(); await cleanup(); }
});

test('disabled and failed model produce explicit unavailable response with no cloud fallback', async () => {
  const { db, cleanup } = createTempDb();
  const app = Fastify();
  installOwnerAuth(app, 'owner@example.test');
  await app.register(semanticRoutes, { db, embed: null });
  try {
    const headers = { 'x-forwarded-email': 'owner@example.test' };
    assert.deepEqual((await app.inject({ url: '/api/semantic/status', headers })).json(), { enabled: false });
    assert.equal((await app.inject({ method: 'POST', url: '/api/semantic/search', headers, payload: { query: 'fixture', consent: true } })).statusCode, 503);
  } finally { await app.close(); await cleanup(); }
});
