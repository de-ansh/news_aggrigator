import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';

const params = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } as const;
const markParams = {
  type: 'object',
  required: ['id', 'markId'],
  properties: { id: { type: 'integer', minimum: 1 }, markId: { type: 'integer', minimum: 1 } },
} as const;
const note = { type: 'string', maxLength: 10000 } as const;

/** "start-end" with start < end, or null. */
const range = (position: string) => {
  const m = /^(\d{1,9})-(\d{1,9})$/.exec(position);
  return m && Number(m[1]) < Number(m[2]) ? [Number(m[1]), Number(m[2])] : null;
};

const show = (m: { id: number; position: string; excerpt: string; note: string; createdAt: Date }) => ({
  id: m.id,
  kind: 'highlight' as const, // the same shape as book marks, so the readers share the notes panel
  position: m.position,
  excerpt: m.excerpt,
  note: m.note,
  createdAt: m.createdAt.toISOString(),
});

/** Highlights and notes in articles. Articles are shared by everyone; each reader's marks are their own. */
export async function articleMarkRoutes(fastify: FastifyInstance, opts: { db: PrismaClient }) {
  const { db } = opts;
  const own = (articleId: number, markId: number, userEmail: string) => db.articleMark.findFirst({ where: { id: markId, articleId, userEmail } });

  fastify.addHook('onRequest', async (request, reply) => {
    if (!request.userEmail) return reply.status(401).send({ error: 'Not signed in' });
  });

  fastify.get<{ Params: { id: number } }>('/api/articles/:id/marks', { schema: { params } }, async (request) => {
    const marks = await db.articleMark.findMany({ where: { articleId: request.params.id, userEmail: request.userEmail } });
    return marks.sort((a, b) => range(a.position)![0] - range(b.position)![0]).map(show);
  });

  fastify.post<{ Params: { id: number }; Body: { position: string; excerpt?: string; note?: string } }>(
    '/api/articles/:id/marks',
    {
      schema: {
        params,
        body: {
          type: 'object',
          required: ['position'],
          additionalProperties: false,
          properties: { position: { type: 'string', minLength: 3, maxLength: 40 }, excerpt: { type: 'string', maxLength: 2000 }, note },
        },
      },
    },
    async (request, reply) => {
      if (!range(request.body.position)) return reply.status(400).send({ error: 'position must be "start-end"' });
      const article = await db.article.findUnique({ where: { id: request.params.id }, select: { id: true } });
      if (!article) return reply.status(404).send({ error: 'Article not found' });
      return show(await db.articleMark.create({ data: { ...request.body, articleId: article.id, userEmail: request.userEmail } }));
    },
  );

  fastify.patch<{ Params: { id: number; markId: number }; Body: { note: string } }>(
    '/api/articles/:id/marks/:markId',
    { schema: { params: markParams, body: { type: 'object', required: ['note'], additionalProperties: false, properties: { note } } } },
    async (request, reply) => {
      const mark = await own(request.params.id, request.params.markId, request.userEmail);
      if (!mark) return reply.status(404).send({ error: 'Mark not found' });
      return show(await db.articleMark.update({ where: { id: mark.id }, data: { note: request.body.note } }));
    },
  );

  fastify.delete<{ Params: { id: number; markId: number } }>('/api/articles/:id/marks/:markId', { schema: { params: markParams } }, async (request, reply) => {
    const mark = await own(request.params.id, request.params.markId, request.userEmail);
    if (!mark) return reply.status(404).send({ error: 'Mark not found' });
    await db.articleMark.delete({ where: { id: mark.id } });
    return { success: true };
  });
}
