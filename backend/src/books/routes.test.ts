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
  // Stands in for the auth hook in server.ts, which sets userEmail from X-Forwarded-Email.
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
const pdf = { driveFileId: 'file-aaaaaaaaaa', title: 'Designing Data-Intensive Applications', mimeType: 'application/pdf' };
const epub = { driveFileId: 'file-bbbbbbbbbb', title: 'The Pragmatic Programmer', mimeType: 'application/epub+zip' };

const as = (user: string) => ({ 'x-user': user });
const add = (user: string, books: unknown[]) => app.inject({ method: 'POST', url: '/api/books', headers: as(user), payload: { books } });
const list = async (user: string) => (await app.inject({ method: 'GET', url: '/api/books', headers: as(user) })).json();
const save = (user: string, id: number, body: Record<string, unknown>) =>
  app.inject({ method: 'PUT', url: `/api/books/${id}/progress`, headers: as(user), payload: body });

test('adds books and skips duplicates', async () => {
  assert.deepEqual((await add(A, [pdf, epub])).json(), { added: 2, skipped: [] });
  assert.deepEqual((await add(A, [pdf])).json(), { added: 0, skipped: [pdf.title] });
  const books = await list(A);
  assert.equal(books.length, 2);
  assert.ok(books.every((b: { progress: unknown }) => b.progress === null));
});

test('skips a second copy of a book already on the shelf, even as a different Drive file with a slightly different name', async () => {
  await add(A, [pdf]);
  const copy = { ...pdf, driveFileId: 'file-cccccccccc', title: 'Designing Data-Intensive Applications (1).pdf' };
  const sameBatch = [
    { driveFileId: 'file-dddddddddd', title: 'Refactoring.pdf', mimeType: 'application/pdf' },
    { driveFileId: 'file-eeeeeeeeee', title: 'Refactoring (1).pdf', mimeType: 'application/pdf' },
  ];
  assert.deepEqual((await add(A, [copy, ...sameBatch])).json(), { added: 1, skipped: [copy.title, 'Refactoring (1).pdf'] });
  assert.equal((await list(A)).length, 2);
  // Another user's shelf, and the EPUB of the same book, are not duplicates.
  assert.equal((await add(B, [copy])).json().added, 1);
  assert.equal((await add(A, [{ ...epub, title: pdf.title.replace('.pdf', '.epub') }])).json().added, 1);
});

test("only lists the caller's books", async () => {
  await add(A, [pdf]);
  assert.deepEqual(await list(B), []);
});

test('saves progress and keeps the newest write', async () => {
  await add(A, [pdf]);
  const [book] = await list(A);
  const t1 = '2026-12-20T10:00:00.000Z';
  const t2 = '2026-12-20T10:05:00.000Z';
  assert.deepEqual((await save(A, book.id, { position: '12', percent: 0.3, clientUpdatedAt: t2 })).json(), { accepted: true });
  assert.deepEqual((await save(A, book.id, { position: '3', percent: 0.05, clientUpdatedAt: t1 })).json(), { accepted: false });
  const [after] = await list(A);
  assert.equal(after.progress.position, '12');
  assert.equal(after.progress.percent, 0.3);
  assert.equal(after.progress.updatedAt, t2);
});

test('marks finished at 98%', async () => {
  await add(A, [pdf]);
  const [book] = await list(A);
  await save(A, book.id, { position: '400', percent: 0.985, clientUpdatedAt: new Date().toISOString() });
  assert.equal((await list(A))[0].progress.finished, true);
});

test('other users get 404', async () => {
  await add(A, [pdf]);
  const [book] = await list(A);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/books/${book.id}`, headers: as(B) })).statusCode, 404);
  assert.equal((await save(B, book.id, { position: '1', percent: 0.1, clientUpdatedAt: new Date().toISOString() })).statusCode, 404);
  const mine = await list(A);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].progress, null);
});

test('rejects bad input', async () => {
  assert.equal((await add(A, [{ ...pdf, mimeType: 'text/plain' }])).statusCode, 400);
  assert.equal((await add(A, [{ ...pdf, title: '' }])).statusCode, 400);
  assert.equal((await add(A, [{ ...pdf, driveFileId: '../x' }])).statusCode, 400);
  assert.equal((await add(A, [])).statusCode, 400);
  assert.equal(await db.book.count(), 0);
  await add(A, [pdf]);
  const [book] = await list(A);
  assert.equal((await save(A, book.id, { position: '1', percent: 1.5, clientUpdatedAt: new Date().toISOString() })).statusCode, 400);
  assert.equal((await save(A, book.id, { position: '1', percent: 0.5, clientUpdatedAt: 'yesterday' })).statusCode, 400);
});

test('delete removes progress too', async () => {
  await add(A, [pdf]);
  const [book] = await list(A);
  await save(A, book.id, { position: '5', percent: 0.1, clientUpdatedAt: new Date().toISOString() });
  assert.deepEqual((await app.inject({ method: 'DELETE', url: `/api/books/${book.id}`, headers: as(A) })).json(), { success: true });
  assert.equal(await db.bookProgress.count(), 0);
  assert.deepEqual(await list(A), []);
});

test('a clock running ahead cannot lock out other devices', async () => {
  await add(A, [pdf]);
  const [book] = await list(A);
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  assert.deepEqual((await save(A, book.id, { position: '80', percent: 0.5, clientUpdatedAt: tomorrow })).json(), { accepted: true });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual((await save(A, book.id, { position: '81', percent: 0.51, clientUpdatedAt: new Date().toISOString() })).json(), { accepted: true });
  assert.equal((await list(A))[0].progress.position, '81');
});

test('finished stays set when later saves omit it', async () => {
  await add(A, [pdf]);
  const [book] = await list(A);
  await save(A, book.id, { position: '10', percent: 0.2, clientUpdatedAt: '2026-12-20T10:00:00.000Z', finished: true });
  await save(A, book.id, { position: '11', percent: 0.21, clientUpdatedAt: '2026-12-20T10:00:05.000Z' });
  const [after] = await list(A);
  assert.equal(after.progress.position, '11');
  assert.equal(after.progress.finished, true);
});

test('mark as unread: the progress goes, for that user only', async () => {
  await add(A, [pdf]);
  await add(B, [pdf]);
  const [a] = await list(A);
  const [b] = await list(B);
  await save(A, a.id, { position: '10', percent: 0.99, clientUpdatedAt: new Date().toISOString(), finished: true });
  await save(B, b.id, { position: '5', percent: 0.1, clientUpdatedAt: new Date().toISOString() });
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/books/${a.id}/progress`, headers: as(B) })).statusCode, 404);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/books/${a.id}/progress`, headers: as(A) })).statusCode, 204);
  assert.equal((await list(A))[0].progress, null);
  assert.equal((await list(B))[0].progress.position, '5');
});

test('edit a book: its title and author, for its owner only', async () => {
  await add(A, [pdf]);
  const [book] = await list(A);
  assert.equal(book.author, '');
  const edit = (user: string, body: object) => app.inject({ method: 'PATCH', url: `/api/books/${book.id}`, headers: as(user), payload: body });
  const r = await edit(A, { title: '  Designing Data-Intensive Applications (2nd ed.) ', author: 'Martin Kleppmann' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual([r.json().title, r.json().author], ['Designing Data-Intensive Applications (2nd ed.)', 'Martin Kleppmann']);
  assert.equal((await edit(A, { author: '' })).json().author, ''); // the title stays
  assert.equal((await list(A))[0].title, 'Designing Data-Intensive Applications (2nd ed.)');
  assert.equal((await edit(A, { title: '   ' })).statusCode, 400);
  assert.equal((await edit(A, {})).statusCode, 400);
  assert.equal((await edit(B, { title: 'Mine now' })).statusCode, 404);
});

test('accepts MOBI and CBZ books, converted on the reader device', async () => {
  const mobi = { driveFileId: 'file-mmmmmmmmmm', title: 'Dune.mobi', mimeType: 'application/x-mobipocket-ebook' };
  const cbz = { driveFileId: 'file-cccccccccc', title: 'Saga #1.cbz', mimeType: 'application/vnd.comicbook+zip' };
  assert.equal((await add(A, [mobi, cbz])).statusCode, 200);
  assert.deepEqual((await list(A)).map((b: { mimeType: string }) => b.mimeType).sort(), [cbz.mimeType, mobi.mimeType]);
});
