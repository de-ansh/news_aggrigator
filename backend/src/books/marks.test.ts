import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify, { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { createTempDb } from '../test/temp-db.js';
import { bookRoutes } from './routes.js';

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
  await app.register(bookRoutes, { db });
  await app.ready();
});

after(async () => {
  await app.close();
  await cleanup();
});

beforeEach(async () => {
  await db.book.deleteMany();
});

const A = 'a@example.test';
const B = 'b@example.test';
const as = (user: string) => ({ 'x-user': user });
const call = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: Record<string, unknown>) =>
  app.inject({ method, url, headers: as(user), ...(payload ? { payload } : {}) });

async function bookOf(user: string): Promise<number> {
  await call(user, 'POST', '/api/books', { books: [{ driveFileId: 'file-aaaaaaaaaa', title: 'A book.epub', mimeType: 'application/epub+zip' }] });
  return (await call(user, 'GET', '/api/books')).json()[0].id;
}

const highlight = { kind: 'highlight', position: 'epubcfi(/6/8!/4/2,/1:0,/1:42)', excerpt: 'The best code is no code at all.', note: 'Quote this' };
const bookmark = { kind: 'bookmark', position: 'epubcfi(/6/14!/4/2/1:0)', excerpt: 'Chapter 3' };

test('saves bookmarks and highlights with notes, and lists them for the book', async () => {
  const id = await bookOf(A);
  const created = await call(A, 'POST', `/api/books/${id}/marks`, highlight);
  assert.equal(created.statusCode, 200);
  assert.equal(created.json().note, 'Quote this');
  await call(A, 'POST', `/api/books/${id}/marks`, bookmark);
  const marks = (await call(A, 'GET', `/api/books/${id}/marks`)).json();
  assert.deepEqual(
    marks.map((m: Record<string, unknown>) => [m.kind, m.position, m.excerpt, m.note]),
    [
      ['highlight', highlight.position, highlight.excerpt, 'Quote this'],
      ['bookmark', bookmark.position, 'Chapter 3', ''],
    ],
  );
});

test('edits a note and deletes a mark', async () => {
  const id = await bookOf(A);
  const mark = (await call(A, 'POST', `/api/books/${id}/marks`, highlight)).json();
  const edited = await call(A, 'PATCH', `/api/books/${id}/marks/${mark.id}`, { note: 'Better note' });
  assert.equal(edited.json().note, 'Better note');
  assert.equal((await call(A, 'DELETE', `/api/books/${id}/marks/${mark.id}`)).statusCode, 200);
  assert.deepEqual((await call(A, 'GET', `/api/books/${id}/marks`)).json(), []);
  assert.equal((await call(A, 'DELETE', `/api/books/${id}/marks/${mark.id}`)).statusCode, 404);
});

test("another user can't read, add, edit or delete marks on someone's book", async () => {
  const id = await bookOf(A);
  const mark = (await call(A, 'POST', `/api/books/${id}/marks`, highlight)).json();
  assert.equal((await call(B, 'GET', `/api/books/${id}/marks`)).statusCode, 404);
  assert.equal((await call(B, 'POST', `/api/books/${id}/marks`, bookmark)).statusCode, 404);
  assert.equal((await call(B, 'PATCH', `/api/books/${id}/marks/${mark.id}`, { note: 'x' })).statusCode, 404);
  assert.equal((await call(B, 'DELETE', `/api/books/${id}/marks/${mark.id}`)).statusCode, 404);
  // B's own book id must not reach A's mark either.
  const other = await bookOf(B);
  assert.equal((await call(B, 'PATCH', `/api/books/${other}/marks/${mark.id}`, { note: 'x' })).statusCode, 404);
  assert.equal((await call(A, 'GET', `/api/books/${id}/marks`)).json()[0].note, 'Quote this');
});

test('removing a book from the shelf removes its marks', async () => {
  const id = await bookOf(A);
  await call(A, 'POST', `/api/books/${id}/marks`, highlight);
  await call(A, 'DELETE', `/api/books/${id}`);
  assert.equal(await db.bookMark.count(), 0);
});

test('rejects bad input', async () => {
  const id = await bookOf(A);
  assert.equal((await call(A, 'POST', `/api/books/${id}/marks`, { ...highlight, kind: 'scribble' })).statusCode, 400);
  assert.equal((await call(A, 'POST', `/api/books/${id}/marks`, { ...highlight, position: '' })).statusCode, 400);
  assert.equal((await call(A, 'POST', `/api/books/${id}/marks`, { ...highlight, note: 'x'.repeat(10_001) })).statusCode, 400);
  // Unknown fields are dropped (Fastify's default), never stored.
  const extra = await call(A, 'POST', `/api/books/${id}/marks`, { ...highlight, extra: 1 });
  assert.equal(extra.json().extra, undefined);
});

test('a highlight has a colour: yellow unless chosen, changeable, and only one of the four', async () => {
  const id = await bookOf(A);
  const plain = (await call(A, 'POST', `/api/books/${id}/marks`, highlight)).json();
  assert.equal(plain.color, 'yellow');
  const green = (await call(A, 'POST', `/api/books/${id}/marks`, { ...highlight, color: 'green' })).json();
  assert.equal(green.color, 'green');
  const recoloured = await call(A, 'PATCH', `/api/books/${id}/marks/${green.id}`, { color: 'pink' });
  assert.deepEqual([recoloured.json().color, recoloured.json().note], ['pink', 'Quote this']); // the note stays
  assert.equal((await call(A, 'POST', `/api/books/${id}/marks`, { ...highlight, color: 'red' })).statusCode, 400);
  assert.equal((await call(A, 'PATCH', `/api/books/${id}/marks/${green.id}`, {})).statusCode, 400);
});
