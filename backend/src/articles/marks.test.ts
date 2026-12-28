import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify, { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { createTempDb } from '../test/temp-db.js';
import { articleMarkRoutes } from './marks.js';

let db: PrismaClient;
let cleanup: () => Promise<void>;
let app: FastifyInstance;
let articleId = 0;

before(async () => {
  ({ db, cleanup } = createTempDb());
  app = Fastify();
  app.decorateRequest('userEmail', '');
  app.addHook('onRequest', async (request) => {
    request.userEmail = String(request.headers['x-user'] ?? '');
  });
  await app.register(articleMarkRoutes, { db });
  await app.ready();
});
after(async () => {
  await app.close();
  await cleanup();
});
beforeEach(async () => {
  await db.source.deleteMany();
  const source = await db.source.create({ data: { feedUrl: 'https://feed.example/rss', title: 'Example' } });
  articleId = (await db.article.create({ data: { sourceId: source.id, title: 'An article', canonicalUrl: 'https://a.example/1', guid: 'g1' } })).id;
});

const as = (user: string) => ({ 'x-user': user });
const call = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
  app.inject({ method, url, headers: as(user), payload: payload as never });

test('a reader highlights, adds a note, and removes it; marks come back in reading order', async () => {
  const a = (await call('a@x', 'POST', `/api/articles/${articleId}/marks`, { position: '120-150', excerpt: 'second' })).json();
  const b = (await call('a@x', 'POST', `/api/articles/${articleId}/marks`, { position: '10-40', excerpt: 'first', note: 'n' })).json();
  assert.equal(a.kind, 'highlight');
  assert.deepEqual((await call('a@x', 'GET', `/api/articles/${articleId}/marks`)).json().map((m: { excerpt: string }) => m.excerpt), ['first', 'second']);
  assert.equal((await call('a@x', 'PATCH', `/api/articles/${articleId}/marks/${a.id}`, { note: 'why it matters' })).json().note, 'why it matters');
  assert.equal((await call('a@x', 'DELETE', `/api/articles/${articleId}/marks/${b.id}`)).statusCode, 200);
  assert.equal((await call('a@x', 'GET', `/api/articles/${articleId}/marks`)).json().length, 1);
});

test('marks are private to each reader, though the article is shared', async () => {
  const a = (await call('a@x', 'POST', `/api/articles/${articleId}/marks`, { position: '1-5', excerpt: 'mine' })).json();
  assert.deepEqual((await call('b@x', 'GET', `/api/articles/${articleId}/marks`)).json(), []);
  assert.equal((await call('b@x', 'PATCH', `/api/articles/${articleId}/marks/${a.id}`, { note: 'x' })).statusCode, 404);
  assert.equal((await call('b@x', 'DELETE', `/api/articles/${articleId}/marks/${a.id}`)).statusCode, 404);
});

test('bad input is refused: an unknown article, a malformed position, no sign-in', async () => {
  assert.equal((await call('a@x', 'POST', `/api/articles/999999/marks`, { position: '1-5' })).statusCode, 404);
  assert.equal((await call('a@x', 'POST', `/api/articles/${articleId}/marks`, { position: 'cfi(/4)' })).statusCode, 400);
  assert.equal((await call('a@x', 'POST', `/api/articles/${articleId}/marks`, { position: '9-3' })).statusCode, 400);
  assert.equal((await call('', 'GET', `/api/articles/${articleId}/marks`)).statusCode, 401);
});

test('an article highlight has a colour too', async () => {
  const m = (await call('a@x', 'POST', `/api/articles/${articleId}/marks`, { position: '1-5', color: 'blue' })).json();
  assert.equal(m.color, 'blue');
  const r = (await call('a@x', 'PATCH', `/api/articles/${articleId}/marks/${m.id}`, { color: 'yellow' })).json();
  assert.equal(r.color, 'yellow');
  assert.equal((await call('a@x', 'POST', `/api/articles/${articleId}/marks`, { position: '1-5', color: 'mauve' })).statusCode, 400);
});
