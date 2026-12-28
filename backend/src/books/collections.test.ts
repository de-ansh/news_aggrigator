import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify, { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { createTempDb } from '../test/temp-db.js';
import { collectionRoutes } from './collections.js';

let db: PrismaClient;
let cleanup: () => Promise<void>;
let app: FastifyInstance;

before(async () => {
  ({ db, cleanup } = createTempDb());
  app = Fastify();
  app.decorateRequest('userEmail', '');
  app.addHook('onRequest', async (request) => {
    request.userEmail = String(request.headers['x-user'] ?? '');
  });
  await app.register(collectionRoutes, { db });
  await app.ready();
});
after(async () => {
  await app.close();
  await cleanup();
});
beforeEach(async () => {
  await db.collection.deleteMany();
  await db.book.deleteMany();
});

const A = 'a@x';
const B = 'b@x';
const call = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  app.inject({ method, url, headers: { 'x-user': user }, ...(payload ? { payload } : {}) });
const book = async (user: string, n: number) =>
  (await db.book.create({ data: { userEmail: user, driveFileId: `file-${n}-aaaaaaaaa`, title: `Book ${n}`, mimeType: 'application/pdf' } })).id;

test('make collections, put books in them (a book can be in several), take them out', async () => {
  const [b1, b2] = [await book(A, 1), await book(A, 2)];
  const work = (await call(A, 'POST', '/api/collections', { name: '  Work ' })).json();
  const fun = (await call(A, 'POST', '/api/collections', { name: 'Fun' })).json();
  assert.equal(work.name, 'Work');
  for (const [c, b] of [[work.id, b1], [work.id, b2], [fun.id, b1]]) assert.equal((await call(A, 'PUT', `/api/collections/${c}/books/${b}`)).statusCode, 200);
  assert.equal((await call(A, 'PUT', `/api/collections/${work.id}/books/${b1}`)).statusCode, 200); // twice is fine
  assert.deepEqual((await call(A, 'GET', '/api/collections')).json(), [
    { id: fun.id, name: 'Fun', bookIds: [b1] },
    { id: work.id, name: 'Work', bookIds: [b1, b2] },
  ]);
  await call(A, 'DELETE', `/api/collections/${work.id}/books/${b1}`);
  assert.deepEqual((await call(A, 'GET', '/api/collections')).json()[1].bookIds, [b2]);
});

test('rename and delete; deleting a collection keeps its books; removing a book leaves its collections', async () => {
  const b1 = await book(A, 1);
  const c = (await call(A, 'POST', '/api/collections', { name: 'Old' })).json();
  await call(A, 'PUT', `/api/collections/${c.id}/books/${b1}`);
  assert.equal((await call(A, 'PATCH', `/api/collections/${c.id}`, { name: 'New' })).json().name, 'New');
  await db.book.delete({ where: { id: b1 } });
  assert.deepEqual((await call(A, 'GET', '/api/collections')).json()[0].bookIds, []);
  const b2 = await book(A, 2);
  await call(A, 'PUT', `/api/collections/${c.id}/books/${b2}`);
  assert.equal((await call(A, 'DELETE', `/api/collections/${c.id}`)).statusCode, 200);
  assert.deepEqual((await call(A, 'GET', '/api/collections')).json(), []);
  assert.ok(await db.book.findUnique({ where: { id: b2 } }));
});

test('names are unique per reader (any case), and not empty', async () => {
  await call(A, 'POST', '/api/collections', { name: 'Work' });
  assert.equal((await call(A, 'POST', '/api/collections', { name: 'work' })).statusCode, 409);
  assert.equal((await call(B, 'POST', '/api/collections', { name: 'Work' })).statusCode, 200); // someone else's is theirs
  assert.equal((await call(A, 'POST', '/api/collections', { name: '   ' })).statusCode, 400);
  const fun = (await call(A, 'POST', '/api/collections', { name: 'Fun' })).json();
  assert.equal((await call(A, 'PATCH', `/api/collections/${fun.id}`, { name: 'WORK' })).statusCode, 409);
});

test("another reader can't see, change or fill your collections, or put your books in theirs", async () => {
  const mine = await book(A, 1);
  const theirsBook = await book(B, 2);
  const c = (await call(A, 'POST', '/api/collections', { name: 'Mine' })).json();
  const theirs = (await call(B, 'POST', '/api/collections', { name: 'Theirs' })).json();
  assert.deepEqual((await call(B, 'GET', '/api/collections')).json().map((x: { name: string }) => x.name), ['Theirs']);
  assert.equal((await call(B, 'PATCH', `/api/collections/${c.id}`, { name: 'x' })).statusCode, 404);
  assert.equal((await call(B, 'DELETE', `/api/collections/${c.id}`)).statusCode, 404);
  assert.equal((await call(B, 'PUT', `/api/collections/${c.id}/books/${theirsBook}`)).statusCode, 404);
  assert.equal((await call(B, 'PUT', `/api/collections/${theirs.id}/books/${mine}`)).statusCode, 404);
  assert.equal((await call('', 'GET', '/api/collections')).statusCode, 401);
});
