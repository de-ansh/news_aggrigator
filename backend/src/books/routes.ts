import { sqliteWrite } from '../lib/sqlite-write.js';
import { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { isFinished, isNewer } from './progress.js';
import { sameBookKey } from './titles.js';

// Books live in each user's Google Drive; this API stores only which files a user added and where they are in each.
// Every query is scoped by request.userEmail, so another user's book id behaves exactly like a missing one.

// MOBI and CBZ are converted to EPUB in the reader's browser; the server only stores which kind a book is.
const MIME_TYPES = ['application/pdf', 'application/epub+zip', 'application/x-mobipocket-ebook', 'application/vnd.comicbook+zip'];

const bookInput = {
  type: 'object',
  required: ['driveFileId', 'title', 'mimeType'],
  additionalProperties: false,
  properties: {
    driveFileId: { type: 'string', pattern: '^[A-Za-z0-9_-]{10,200}$' },
    title: { type: 'string', minLength: 1, maxLength: 500 },
    mimeType: { type: 'string', enum: MIME_TYPES },
  },
} as const;

const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1 } },
} as const;

const markParams = {
  type: 'object',
  required: ['id', 'markId'],
  properties: { id: { type: 'integer', minimum: 1 }, markId: { type: 'integer', minimum: 1 } },
} as const;

const note = { type: 'string', maxLength: 10000 } as const;
export const color = { type: 'string', enum: ['yellow', 'green', 'blue', 'pink'] } as const;

type MarkInput = { kind: 'bookmark' | 'highlight'; position: string; excerpt?: string; note?: string; color?: string };

type BookInput = { driveFileId: string; title: string; mimeType: string };
type ProgressInput = { position: string; percent: number; clientUpdatedAt: string; finished?: boolean };

export async function bookRoutes(fastify: FastifyInstance, opts: { db: PrismaClient }): Promise<void> {
  const { db } = opts;

  const ownBook = (id: number, userEmail: string) => db.book.findFirst({ where: { id, userEmail }, include: { progress: true } });

  fastify.get('/api/books', async (request) => {
    const books = await db.book.findMany({ where: { userEmail: request.userEmail }, include: { progress: true } });
    const lastTouched = (b: (typeof books)[number]) => (b.progress?.updatedAt ?? b.addedAt).getTime();
    books.sort((x, y) => lastTouched(y) - lastTouched(x));
    return books.map((b) => ({
      id: b.id,
      driveFileId: b.driveFileId,
      title: b.title,
      author: b.author,
      mimeType: b.mimeType,
      addedAt: b.addedAt.toISOString(),
      progress: b.progress && {
        position: b.progress.position,
        percent: b.progress.percent,
        finished: b.progress.finished,
        updatedAt: b.progress.updatedAt.toISOString(),
      },
    }));
  });

  fastify.post<{ Body: { books: BookInput[] } }>(
    '/api/books',
    {
      schema: {
        body: {
          type: 'object',
          required: ['books'],
          additionalProperties: false,
          properties: { books: { type: 'array', minItems: 1, maxItems: 200, items: bookInput } },
        },
      },
    },
    async (request) => {
      // A book already on the shelf is skipped: the same Drive file, or another copy of the same book in the same format.
      const shelf = await db.book.findMany({ where: { userEmail: request.userEmail }, select: { title: true, mimeType: true } });
      const onShelf = new Set(shelf.map((b) => sameBookKey(b.title, b.mimeType)));
      let added = 0;
      const skipped: string[] = [];
      for (const book of request.body.books) {
        const key = sameBookKey(book.title, book.mimeType);
        if (onShelf.has(key)) {
          skipped.push(book.title);
          continue;
        }
        try {
          await db.book.create({ data: { ...book, userEmail: request.userEmail } });
          added++;
          onShelf.add(key);
        } catch (err) {
          // The same Drive file already on this user's shelf (SQLite has no createMany skipDuplicates).
          if ((err as { code?: string }).code !== 'P2002') throw err;
          skipped.push(book.title);
        }
      }
      return { added, skipped };
    },
  );

  fastify.delete<{ Params: { id: number } }>('/api/books/:id', { schema: { params: idParams } }, async (request, reply) => {
    // Removes the shelf entry (and its progress) only; the file in Google Drive is never touched.
    const { count } = await db.book.deleteMany({ where: { id: request.params.id, userEmail: request.userEmail } });
    if (count === 0) return reply.status(404).send({ error: 'Book not found' });
    return { success: true };
  });

  // Edit details: the title and author the reader wants shown (the Drive file keeps its own name).
  fastify.patch<{ Params: { id: number }; Body: { title?: string; author?: string } }>(
    '/api/books/:id',
    {
      schema: {
        params: idParams,
        body: {
          type: 'object',
          minProperties: 1,
          additionalProperties: false,
          properties: { title: { type: 'string', maxLength: 300 }, author: { type: 'string', maxLength: 200 } },
        },
      },
    },
    async (request, reply) => {
      const book = await ownBook(request.params.id, request.userEmail);
      if (!book) return reply.status(404).send({ error: 'Book not found' });
      const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
      const data: { title?: string; author?: string } = {};
      if (request.body.title !== undefined) {
        data.title = tidy(request.body.title);
        if (!data.title) return reply.status(400).send({ error: 'A book needs a title' });
      }
      if (request.body.author !== undefined) data.author = tidy(request.body.author);
      const updated = await db.book.update({ where: { id: book.id }, data });
      return { id: updated.id, title: updated.title, author: updated.author };
    },
  );

  // Mark as unread: the book goes back to not started, on every device.
  fastify.delete<{ Params: { id: number } }>('/api/books/:id/progress', { schema: { params: idParams } }, async (request, reply) => {
    const book = await db.book.findFirst({ where: { id: request.params.id, userEmail: request.userEmail }, select: { id: true } });
    if (!book) return reply.status(404).send({ error: 'Book not found' });
    await db.bookProgress.deleteMany({ where: { bookId: book.id } });
    return reply.status(204).send();
  });

  fastify.put<{ Params: { id: number }; Body: ProgressInput }>(
    '/api/books/:id/progress',
    {
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['position', 'percent', 'clientUpdatedAt'],
          additionalProperties: false,
          properties: {
            position: { type: 'string', minLength: 1, maxLength: 2000 },
            percent: { type: 'number', minimum: 0, maximum: 1 },
            clientUpdatedAt: { type: 'string', format: 'date-time' },
            finished: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      const book = await ownBook(request.params.id, request.userEmail);
      if (!book) return reply.status(404).send({ error: 'Book not found' });

      const { position, percent, clientUpdatedAt, finished } = request.body;
      // Clamped to the server's clock, so a device whose clock runs ahead can't win every write until real time catches up.
      const updatedAt = new Date(Math.min(Date.parse(clientUpdatedAt), Date.now()));
      if (!isNewer(book.progress?.updatedAt ?? null, updatedAt)) return { accepted: false };

      // Once finished (marked or reached 98%), later page saves that don't repeat the flag keep it.
      const data = { position, percent, finished: isFinished(percent, finished) || book.progress?.finished === true, updatedAt };
      await sqliteWrite(db, tx => tx.bookProgress.upsert({ where: { bookId: book.id }, update: data, create: { ...data, bookId: book.id } }));
      return { accepted: true };
    },
  );

  // Bookmarks and highlights. A mark is reached only through a book its user owns, so another user's ids act missing.
  const showMark = (m: { id: number; kind: string; position: string; excerpt: string; note: string; color: string; createdAt: Date }) => ({
    id: m.id,
    kind: m.kind,
    position: m.position,
    excerpt: m.excerpt,
    note: m.note,
    color: m.color,
    createdAt: m.createdAt.toISOString(),
  });
  const ownMark = (bookId: number, markId: number, userEmail: string) =>
    db.bookMark.findFirst({ where: { id: markId, bookId, book: { userEmail } } });

  fastify.get<{ Params: { id: number } }>('/api/books/:id/marks', { schema: { params: idParams } }, async (request, reply) => {
    const book = await ownBook(request.params.id, request.userEmail);
    if (!book) return reply.status(404).send({ error: 'Book not found' });
    const marks = await db.bookMark.findMany({ where: { bookId: book.id }, orderBy: { id: 'asc' } });
    return marks.map(showMark);
  });

  fastify.post<{ Params: { id: number }; Body: MarkInput }>(
    '/api/books/:id/marks',
    {
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['kind', 'position'],
          additionalProperties: false,
          properties: {
            kind: { type: 'string', enum: ['bookmark', 'highlight'] },
            position: { type: 'string', minLength: 1, maxLength: 2000 },
            excerpt: { type: 'string', maxLength: 2000 },
            note,
            color,
          },
        },
      },
    },
    async (request, reply) => {
      const book = await ownBook(request.params.id, request.userEmail);
      if (!book) return reply.status(404).send({ error: 'Book not found' });
      return showMark(await db.bookMark.create({ data: { ...request.body, bookId: book.id } }));
    },
  );

  fastify.patch<{ Params: { id: number; markId: number }; Body: { note?: string; color?: string } }>(
    '/api/books/:id/marks/:markId',
    { schema: { params: markParams, body: { type: 'object', minProperties: 1, additionalProperties: false, properties: { note, color } } } },
    async (request, reply) => {
      const mark = await ownMark(request.params.id, request.params.markId, request.userEmail);
      if (!mark) return reply.status(404).send({ error: 'Mark not found' });
      return showMark(await db.bookMark.update({ where: { id: mark.id }, data: request.body }));
    },
  );

  fastify.delete<{ Params: { id: number; markId: number } }>(
    '/api/books/:id/marks/:markId',
    { schema: { params: markParams } },
    async (request, reply) => {
      const mark = await ownMark(request.params.id, request.params.markId, request.userEmail);
      if (!mark) return reply.status(404).send({ error: 'Mark not found' });
      await db.bookMark.delete({ where: { id: mark.id } });
      return { success: true };
    },
  );
}
