import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { sqliteWrite } from '../lib/sqlite-write.js';

const FAILED = ['fetch_failed', 'extract_failed'];

/** Articles whose page could not be read: listed so they can be opened at the source or tried again. */
export async function failedArticleRoutes(app: FastifyInstance, { db }: { db: PrismaClient }) {
  app.get<{ Querystring: { section?: string; offset?: string } }>('/api/articles/failed', async (request) => {
    const section = typeof request.query.section === 'string' ? request.query.section.slice(0, 40) : '';
    const offset = Math.max(0, Number.parseInt(request.query.offset ?? '0', 10) || 0);
    const where = { status: { in: FAILED }, ...(section ? { source: { section } } : {}) };
    const [total, rows] = await Promise.all([
      db.article.count({ where }),
      db.article.findMany({ where, orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }], take: 50, skip: offset,
        select: { id: true, title: true, canonicalUrl: true, publishedAt: true, source: { select: { title: true } } } }),
    ]);
    return { total, items: rows.map((a) => ({ id: a.id, title: a.title, canonical_url: a.canonicalUrl, published_at: a.publishedAt?.toISOString() ?? null, source_title: a.source.title })) };
  });

  app.post<{ Params: { id: string } }>('/api/articles/:id/retry', async (request, reply) => {
    if (!request.isAdmin) return reply.code(403).send({ error: 'Owner only' });
    const id = Number(request.params.id);
    if (!Number.isSafeInteger(id)) return reply.code(404).send({ error: 'No such failed article' });
    // Back in the queue for the next extraction run (every 5 minutes).
    const { count } = await sqliteWrite(db, (tx) => tx.article.updateMany({ where: { id, status: { in: FAILED } }, data: { status: 'pending', attempts: 0, nextTryAt: null } }));
    if (!count) return reply.code(404).send({ error: 'No such failed article' });
    return { queued: true };
  });
}
