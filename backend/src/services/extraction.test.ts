import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTempDb } from '../test/temp-db.js';

// The service uses the app's shared Prisma client, so point it at a throwaway database before loading it.
const temp = createTempDb();
process.env.READER_TEST_DB = temp.url;
const { extractPendingArticles, feedItemHtml } = await import('./feed-service.js');
const db = temp.db;

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const page = (body: string) => `<html><head><title>T</title></head><body><article><h1>Title</h1><p>${body}</p></article></body></html>`;
let replies: Record<string, () => Response> = {};
const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = (async (url: string) => {
    const reply = replies[String(url)];
    if (!reply) throw new TypeError('fetch failed');
    return reply();
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await temp.cleanup();
});

let sourceId = 0;
beforeEach(async () => {
  await db.article.deleteMany();
  await db.source.deleteMany();
  sourceId = (await db.source.create({ data: { feedUrl: 'https://feed.example/rss', title: 'Example' } })).id;
  replies = {};
});
const add = (url: string, feedHtml: string | null = null) =>
  db.article.create({ data: { sourceId, title: url, canonicalUrl: url, guid: url, publishedAt: new Date(), feedHtml } });
const get = (id: number) => db.article.findUniqueOrThrow({ where: { id }, include: { content: true } });

test('a readable page is extracted from the page', async () => {
  const a = await add('https://ok.example/1', `<p>${words(80)}</p>`);
  replies['https://ok.example/1'] = () => new Response(page(words(200)), { status: 200 });
  await extractPendingArticles(10, 0);
  const r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, false);
  assert.ok((r.content?.wordCount ?? 0) >= 200);
});

test('a failure that may pass (503, timeout) is retried later, not failed for good', async () => {
  const a = await add('https://busy.example/1');
  replies['https://busy.example/1'] = () => new Response('busy', { status: 503 });
  await extractPendingArticles(10, 0);
  let r = await get(a.id);
  assert.equal(r.status, 'pending');
  assert.equal(r.attempts, 1);
  assert.ok(r.nextTryAt && r.nextTryAt.getTime() > Date.now() + 20 * 60_000);
  // Not picked again before its time.
  replies['https://busy.example/1'] = () => new Response(page(words(200)), { status: 200 });
  await extractPendingArticles(10, 0);
  assert.equal((await get(a.id)).status, 'pending');
  // Once its time has come, it is.
  await db.article.update({ where: { id: a.id }, data: { nextTryAt: new Date(Date.now() - 1000) } });
  await extractPendingArticles(10, 0);
  r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, false);
});

test('a blocked page falls back to the feed’s copy, marked as such', async () => {
  const a = await add('https://blocked.example/1', `<p>${words(60)}</p><script>alert(1)</script><img src="/pic.png">`);
  replies['https://blocked.example/1'] = () => new Response('Just a moment...', { status: 403 });
  await extractPendingArticles(10, 0);
  const r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, true);
  assert.ok(!r.content?.cleanHtml?.includes('<script'));
  assert.equal(r.content?.leadImage, 'https://blocked.example/pic.png');
});

test('a blocked page with no feed copy (or a tiny one) fails', async () => {
  const a = await add('https://blocked.example/2', '<p>Read more…</p>');
  replies['https://blocked.example/2'] = () => new Response('no', { status: 403 });
  await extractPendingArticles(10, 0);
  assert.equal((await get(a.id)).status, 'fetch_failed');
});

test('after the last retry, the feed copy is used', async () => {
  const a = await add('https://down.example/1', `<p>${words(60)}</p>`);
  await db.article.update({ where: { id: a.id }, data: { attempts: 3 } });
  await extractPendingArticles(10, 0); // network error, 4th try
  const r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, true);
});

test('a page too short to be the article uses the feed copy when it is longer', async () => {
  const a = await add('https://short.example/1', `<p>${words(120)}</p>`);
  replies['https://short.example/1'] = () => new Response(page(words(10)), { status: 200 });
  await extractPendingArticles(10, 0);
  const r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, true);
});

test('the feed copy is the fullest text a feed item has', () => {
  assert.equal(feedItemHtml({ 'content:encoded': '<p>full</p>', content: '<p>short</p>', summary: 's' }), '<p>full</p>');
  assert.equal(feedItemHtml({ content: '<p>c</p>', contentSnippet: 'c' }), '<p>c</p>');
  assert.equal(feedItemHtml({ summary: 'just a summary' }), 'just a summary');
  assert.equal(feedItemHtml({}), null);
});
