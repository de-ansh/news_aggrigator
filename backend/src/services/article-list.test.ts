import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTempDb } from '../test/temp-db.js';

// The service uses the app's shared Prisma client, so point it at a throwaway database before loading it.
const temp = createTempDb();
process.env.READER_TEST_DB = temp.url;
const { fetchAllFeeds: fetchAll, feedEntries, extractPendingArticles:extract, readPage } = await import('./feed-service.js');
const fetchAllFeeds = ()=>fetchAll(false,source=>feedEntries(source,globalThis.fetch));
const extractPendingArticles=(n:number,d:number)=>extract(n,d,false,url=>readPage(url,globalThis.fetch));
const db = temp.db;

const LIST = 'https://raw.githubusercontent.com/someone/Articles/main/articles.json';
let list: unknown = {};
const MD = 'https://raw.githubusercontent.com/someone/post-mortems/master/README.md';
let markdown = '';
const asked: string[] = [];
const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = (async (url: string) => {
    asked.push(String(url));
    if (String(url) === LIST) return new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json' } });
    if (String(url) === MD) return new Response(markdown);
    throw new TypeError('fetch failed');
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await temp.cleanup();
});
beforeEach(async () => {
  await db.article.deleteMany();
  await db.source.deleteMany();
  await db.source.create({ data: { type: 'article-list', feedUrl: LIST, title: 'Technical Engineering Articles' } });
  asked.length = 0;
});

const entry = (n: number, extra: object = {}) => ({ title: `Design thing ${n}`, url: `https://x.com/someone/status/${n}`, category: 'HLD', date: `2026-04-1${n}`, description: `What thing ${n} covers <b>& why</b>.`, ...extra });

test('an article list: each entry becomes a readable article at once, never fetched from its site', async () => {
  list = { categories: ['HLD'], articles: [entry(1), entry(2), { title: 'No link' }, entry(3, { url: 'javascript:alert(1)' }), entry(4, { title: '' })] };
  const result = await fetchAllFeeds();
  assert.equal(result.failed, 0);
  assert.equal(result.added, 2);
  const saved = await db.article.findMany({ include: { content: true }, orderBy: { publishedAt: 'asc' } });
  assert.deepEqual(saved.map((a) => [a.title, a.canonicalUrl, a.status, a.publishedAt?.toISOString().slice(0, 10)]), [
    ['Design thing 1', 'https://x.com/someone/status/1', 'extracted', '2026-04-11'],
    ['Design thing 2', 'https://x.com/someone/status/2', 'extracted', '2026-04-12'],
  ]);
  const content = saved[0].content!;
  assert.equal(content.fromFeed, true); // the article page then offers "Read the full article on x.com"
  assert.match(content.cleanHtml ?? '', /HLD/);
  assert.match(content.cleanHtml ?? '', /What thing 1 covers &lt;b&gt;&amp; why&lt;\/b&gt;\./); // the description is text, not HTML
  await extractPendingArticles(20, 0);
  assert.deepEqual(asked, [LIST]); // x.com was never asked
});

test('an article list: later runs add only new entries and leave pasted text alone', async () => {
  list = { articles: [entry(1)] };
  await fetchAllFeeds();
  const first = await db.article.findFirstOrThrow({ include: { content: true } });
  await db.articleContent.update({ where: { articleId: first.id }, data: { cleanHtml: '<p>pasted</p>', fromFeed: false } });
  list = { articles: [entry(1), entry(2)] };
  assert.equal((await fetchAllFeeds()).added, 1);
  assert.equal(await db.article.count(), 2);
  assert.equal((await db.articleContent.findUniqueOrThrow({ where: { articleId: first.id } })).cleanHtml, '<p>pasted</p>');
});

test('an article list that is not one fails that source, and is reported', async () => {
  list = ['not', 'a', 'list'];
  const result = await fetchAllFeeds();
  assert.equal(result.failed, 1);
  assert.match(result.errors[0].error, /article list/i);
});

test('a markdown list: one heading’s links become articles to fetch, undated ones without a date', async () => {
  await db.source.create({ data: { type: 'markdown-list', feedUrl: `${MD}#database`, title: 'Postmortems: Database', section: 'Postmortems' } });
  markdown = '## Time\n\n[Leap](https://a.example/leap). A leap second.\n\n## Database\n\n[GitLab](https://b.example/2017/02/gitlab). Deleted the database. Oops.\n\n[Old](https://c.example/old). Lost a table.\n';
  list = { articles: [] };
  const result = await fetchAllFeeds();
  assert.equal(result.failed, 0);
  const saved = await db.article.findMany({ where: { source: { type: 'markdown-list' } }, orderBy: { id: 'asc' } });
  assert.deepEqual(saved.map((a) => [a.title, a.status, a.publishedAt?.toISOString().slice(0, 10) ?? null]), [
    ['GitLab: Deleted the database.', 'pending', '2017-02-01'],
    ['Old: Lost a table.', 'pending', null],
  ]);
  assert.match(saved[0].feedHtml ?? '', /Deleted the database\. Oops\./); // shown if the page can't be read
  assert.ok(asked.includes(MD)); // fetched without the #heading
});
