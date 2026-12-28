import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify, { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { createTempDb } from './test/temp-db.js';
import { statsRoutes } from './stats.js';

let db: PrismaClient;
let cleanup: () => Promise<void>;
let app: FastifyInstance;
const A = 'a@x';
const day = 86_400_000;

before(async () => {
  ({ db, cleanup } = createTempDb());
  app = Fastify();
  app.decorateRequest('userEmail', '');
  app.addHook('onRequest', async (request) => {
    request.userEmail = String(request.headers['x-user'] ?? '');
  });
  await app.register(statsRoutes, { db });
  await app.ready();
  const source = await db.source.create({ data: { feedUrl: 'https://f.example/rss', title: 'F' } });
  const now = Date.now();
  for (const [i, words, readDaysAgo, who] of [
    [1, 1000, 0, A],
    [2, 500, 1, A],
    [3, null, 200, A], // read long ago: counts in the total, not in the recent dates
    [4, 800, 0, 'b@x'], // someone else's read
  ] as const) {
    const a = await db.article.create({ data: { sourceId: source.id, title: `t${i}`, canonicalUrl: `https://a.example/${i}`, guid: `g${i}` } });
    if (words !== null) await db.articleContent.create({ data: { articleId: a.id, cleanHtml: '<p>x</p>', wordCount: words } });
    await db.userArticleState.create({ data: { articleId: a.id, userEmail: who, isRead: true, readAt: new Date(now - readDaysAgo * day) } });
    if (i === 1) await db.articleMark.create({ data: { articleId: a.id, userEmail: A, position: '1-5' } });
  }
  const book = (n: number, user = A) => db.book.create({ data: { userEmail: user, driveFileId: `file-${n}-aaaaaaaa`, title: `b${n}`, mimeType: 'application/pdf' } });
  const b1 = await book(1), b2 = await book(2), b3 = await book(3);
  await book(4, 'b@x');
  await db.bookProgress.create({ data: { bookId: b1.id, position: '3', percent: 0.4, updatedAt: new Date(now) } });
  await db.bookProgress.create({ data: { bookId: b2.id, position: '9', percent: 0.99, updatedAt: new Date(now - 3 * day) } });
  await db.bookProgress.create({ data: { bookId: b3.id, position: '1', percent: 0.1, finished: true, updatedAt: new Date(now - 400 * day) } });
  await db.bookMark.create({ data: { bookId: b1.id, kind: 'highlight', position: '3:1-9' } });
  await db.bookMark.create({ data: { bookId: b1.id, kind: 'bookmark', position: '4' } }); // a bookmark is not a highlight
});
after(async () => {
  await app.close();
  await cleanup();
});

test("a reader's stats: their own reads, words, books and highlights only", async () => {
  const res = await app.inject({ method: 'GET', url: '/api/reading-stats', headers: { 'x-user': A } });
  assert.equal(res.statusCode, 200);
  const s = res.json();
  assert.equal(s.articlesRead, 3);
  assert.equal(s.wordsRead, 1500);
  assert.equal(s.recentReads.length, 2); // the last 120 days only
  assert.ok(s.recentReads.every((t: string) => !Number.isNaN(Date.parse(t))));
  assert.equal(s.books.reading, 1);
  assert.equal(s.books.finished.length, 2); // 99% counts as finished, as in the library
  assert.equal(s.highlights, 2);
  // Book saves count as reading days too.
  assert.equal(s.bookDays.length, 2);
});

test('stats need a signed-in reader', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/reading-stats' })).statusCode, 401);
});
