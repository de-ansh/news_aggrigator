import { sqliteWrite } from '../lib/sqlite-write.js';
import type { FastifyPluginAsync } from 'fastify';
import type { Prisma, PrismaClient } from '@prisma/client';
import { feedWhere } from './feed-filter.js';

/** What the reader's mutes hide: articles from muted sources, and ones whose title contains a muted word (any case). */
export async function muteFilter(db: PrismaClient, userEmail: string): Promise<Prisma.ArticleWhereInput> {
  const mutes = await db.mute.findMany({ where: { userEmail }, select: { kind: true, value: true } });
  const hidden: Prisma.ArticleWhereInput[] = [];
  const sources = mutes.filter((m) => m.kind === 'source').map((m) => Number(m.value));
  if (sources.length) hidden.push({ sourceId: { in: sources } });
  // SQLite's LIKE (Prisma's contains) ignores case for ASCII letters.
  for (const m of mutes) if (m.kind === 'word') hidden.push({ title: { contains: m.value } });
  return hidden.length ? { NOT: { OR: hidden } } : {};
}

/** Mute words and sources, and mark the whole list as read. Owner only. */
export const muteRoutes: FastifyPluginAsync<{ db: PrismaClient }> = async (app, { db }) => {
  app.addHook('preHandler', async (request, reply) => {
    if (!request.isAdmin) return reply.code(403).send({ error: 'Owner only' });
  });

  app.get('/api/mutes', async (request) =>
    db.mute.findMany({ where: { userEmail: request.userEmail }, orderBy: { createdAt: 'asc' }, select: { id: true, kind: true, value: true } }),
  );

  app.post<{ Body: { kind: 'word' | 'source'; value: string } }>(
    '/api/mutes',
    { schema: { body: { type: 'object', required: ['kind', 'value'], additionalProperties: false, properties: { kind: { enum: ['word', 'source'] }, value: { type: 'string', maxLength: 100 } } } } },
    async (request, reply) => {
      const { kind } = request.body;
      const value = kind === 'word' ? request.body.value.trim().toLowerCase() : request.body.value.trim();
      if (!value) return reply.code(422).send({ error: 'Enter a word to mute.' });
      if (kind === 'source' && !(/^\d+$/.test(value) && (await db.source.findUnique({ where: { id: Number(value) }, select: { id: true } }))))
        return reply.code(422).send({ error: 'No such source.' });
      const userEmail = request.userEmail;
      return sqliteWrite(db, tx => tx.mute.upsert({ where: { userEmail_kind_value: { userEmail, kind, value } }, update: {}, create: { userEmail, kind, value }, select: { id: true, kind: true, value: true } }));
    },
  );

  app.delete<{ Params: { id: number } }>(
    '/api/mutes/:id',
    { schema: { params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } } },
    async (request) => ({ removed: (await db.mute.deleteMany({ where: { id: request.params.id, userEmail: request.userEmail } })).count }),
  );

  // Everything in the list when it was loaded (`before`), so articles that arrived since stay unread. Muted ones are left alone.
  app.post<{ Body: { before: string; section?: string } }>(
    '/api/articles/read-all',
    { schema: { body: { type: 'object', required: ['before'], additionalProperties: false, properties: { before: { type: 'string', format: 'date-time' }, section: { type: 'string', maxLength: 40 } } } } },
    async (request) => {
      const userEmail = request.userEmail;
      const ids = (
        await db.article.findMany({
          where: { AND: [{ ...feedWhere(userEmail,'unread'), createdAt: { lte: new Date(request.body.before) }, ...(request.body.section ? { source: { section: request.body.section } } : {}) }, await muteFilter(db, userEmail)] },
          select: { id: true },
        })
      ).map((a) => a.id);
      if (!ids.length) return { marked: 0 };
      const readAt = new Date();
      // Keep the bulk action atomic, but use Prisma's interactive transaction,
      // which rolls back on a blocked SQLite COMMIT. Its array transaction can
      // leave the connection holding a pending write lock after P1008.
      // Read existing owner state inside the same transaction: another edit
      // cannot race the existence check. Bound each statement's parameter count.
      await db.$transaction(async tx => {
        for (let offset=0; offset<ids.length; offset+=200) {
          const batch=ids.slice(offset,offset+200);
          const existing=new Set((await tx.userArticleState.findMany({
            where:{userEmail,articleId:{in:batch}},select:{articleId:true},
          })).map(state=>state.articleId));
          if (existing.size) await tx.userArticleState.updateMany({
            where:{userEmail,articleId:{in:[...existing]}},data:{isRead:true,readAt},
          });
          const missing=batch.filter(id=>!existing.has(id));
          if (missing.length) await tx.userArticleState.createMany({
            data:missing.map(articleId=>({articleId,userEmail,isRead:true,readAt})),
          });
        }
      },{timeout:15_000});
      return { marked: ids.length };
    },
  );
};
