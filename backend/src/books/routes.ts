import { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { isFinished, isNewer } from './progress.js';

// Books live in each user's Google Drive; this API stores only which files a user added and where they are in each.
// Every query is scoped by request.userEmail, so another user's book id behaves exactly like a missing one.

const MIME_TYPES = ['application/pdf', 'application/epub+zip'];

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
      let added = 0;
      for (const book of request.body.books) {
        try {
          await db.book.create({ data: { ...book, userEmail: request.userEmail } });
          added++;
        } catch (err) {
          // Already on this user's shelf (SQLite has no createMany skipDuplicates).
          if ((err as { code?: string }).code !== 'P2002') throw err;
        }
      }
      return { added };
    },
  );

  fastify.delete<{ Params: { id: number } }>('/api/books/:id', { schema: { params: idParams } }, async (request, reply) => {
    // Removes the shelf entry (and its progress) only; the file in Google Drive is never touched.
    const { count } = await db.book.deleteMany({ where: { id: request.params.id, userEmail: request.userEmail } });
    if (count === 0) return reply.status(404).send({ error: 'Book not found' });
    return { success: true };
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
      await db.bookProgress.upsert({ where: { bookId: book.id }, update: data, create: { ...data, bookId: book.id } });
      return { accepted: true };
    },
  );
}
