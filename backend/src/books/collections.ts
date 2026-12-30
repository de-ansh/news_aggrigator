import { sqliteWrite } from '../lib/sqlite-write.js';
import type { FastifyInstance } from 'fastify';
import { Prisma, type PrismaClient } from '@prisma/client';

const idParams = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } as const;
const bookParams = {
  type: 'object',
  required: ['id', 'bookId'],
  properties: { id: { type: 'integer', minimum: 1 }, bookId: { type: 'integer', minimum: 1 } },
} as const;
const nameBody = { type: 'object', required: ['name'], additionalProperties: false, properties: { name: { type: 'string', maxLength: 80 } } } as const;

/** A reader's collections: their own named groups of their own books. */
export async function collectionRoutes(fastify: FastifyInstance, opts: { db: PrismaClient }) {
  const { db } = opts;
  const own = (id: number, userEmail: string) => db.collection.findFirst({ where: { id, userEmail } });
  const clean = (name: string) => name.replace(/\s+/g, ' ').trim();
  // A name already used (in any case) by this reader.
  const taken = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

  fastify.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control','no-store');
    if (!request.userEmail) return reply.status(401).send({ error: 'Not signed in' });
  });

  fastify.get('/api/collections', async (request) => {
    const list = await db.collection.findMany({
      where: { userEmail: request.userEmail },
      orderBy: { nameKey: 'asc' },
      select: { id: true, name: true, books: { select: { bookId: true }, orderBy: { bookId: 'asc' } } },
    });
    return list.map((c) => ({ id: c.id, name: c.name, bookIds: c.books.map((b) => b.bookId) }));
  });

  fastify.post<{ Body: { name: string } }>('/api/collections', { schema: { body: nameBody } }, async (request, reply) => {
    const name = clean(request.body.name);
    if (!name) return reply.status(400).send({ error: 'A collection needs a name' });
    try {
      const c = await db.collection.create({ data: { userEmail: request.userEmail, name, nameKey: name.toLowerCase() } });
      return { id: c.id, name: c.name, bookIds: [] };
    } catch (e) {
      if (taken(e)) return reply.status(409).send({ error: `You already have a collection called “${name}”` });
      throw e;
    }
  });

  fastify.patch<{ Params: { id: number }; Body: { name: string } }>('/api/collections/:id', { schema: { params: idParams, body: nameBody } }, async (request, reply) => {
    const name = clean(request.body.name);
    if (!name) return reply.status(400).send({ error: 'A collection needs a name' });
    const c = await own(request.params.id, request.userEmail);
    if (!c) return reply.status(404).send({ error: 'Collection not found' });
    try {
      const updated = await db.collection.update({ where: { id: c.id }, data: { name, nameKey: name.toLowerCase() } });
      return { id: updated.id, name: updated.name };
    } catch (e) {
      if (taken(e)) return reply.status(409).send({ error: `You already have a collection called “${name}”` });
      throw e;
    }
  });

  fastify.delete<{ Params: { id: number } }>('/api/collections/:id', { schema: { params: idParams } }, async (request, reply) => {
    const c = await own(request.params.id, request.userEmail);
    if (!c) return reply.status(404).send({ error: 'Collection not found' });
    await db.collection.delete({ where: { id: c.id } }); // memberships only; books and saved articles remain
    return { success: true };
  });

  // Both must be the reader's own: someone else's ids act missing.
  const both = async (id: number, bookId: number, userEmail: string) =>
    (await own(id, userEmail)) && (await db.book.findFirst({ where: { id: bookId, userEmail }, select: { id: true } }));

  fastify.put<{ Params: { id: number; bookId: number } }>('/api/collections/:id/books/:bookId', { schema: { params: bookParams } }, async (request, reply) => {
    const { id, bookId } = request.params;
    if (!(await both(id, bookId, request.userEmail))) return reply.status(404).send({ error: 'Collection or book not found' });
    await sqliteWrite(db, tx => tx.collectionBook.upsert({ where: { collectionId_bookId: { collectionId: id, bookId } }, create: { collectionId: id, bookId }, update: {} }));
    return { success: true };
  });

  fastify.delete<{ Params: { id: number; bookId: number } }>('/api/collections/:id/books/:bookId', { schema: { params: bookParams } }, async (request, reply) => {
    const { id, bookId } = request.params;
    if (!(await both(id, bookId, request.userEmail))) return reply.status(404).send({ error: 'Collection or book not found' });
    await db.collectionBook.deleteMany({ where: { collectionId: id, bookId } });
    return { success: true };
  });
}
