import {textMatch} from '../lib/text-match.js';
import type { FastifyPluginAsync } from 'fastify';
import type { Prisma, PrismaClient } from '@prisma/client';
import { automaticFeedWhere, feedWhere } from './feed-filter.js';

export const MAX_MUTE_RULES = 100;
const DURATIONS = ['day', 'week', 'forever'] as const;
type Duration = typeof DURATIONS[number];
type Kind = 'word' | 'source' | 'section';
const DAY = 86_400_000;
const fields = { id: true, kind: true, value: true, paused: true, expiresAt: true } as const;
const params = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1, maximum: 2147483647 } } };
const duration = { type: 'string', enum: DURATIONS };
const expiration = (period: Duration, now: Date) => period === 'forever' ? null : new Date(now.getTime() + DAY * (period === 'day' ? 1 : 7));

/** Owner-scoped, time-bounded rules hide only automatic feed entries. Never delete, mark,
 * or restrict direct/explicit saved content. Manual imports are always accessible. */
export async function muteFilter(db: PrismaClient, userEmail: string, now = new Date()): Promise<Prisma.ArticleWhereInput> {
  const mutes = await db.mute.findMany({
    where: { userEmail, paused: false, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    select: { kind: true, value: true },
  });
  const hidden: Prisma.ArticleWhereInput[] = [];
  const sources = mutes.filter(m => m.kind === 'source').map(m => Number(m.value)).filter(n => Number.isInteger(n) && n > 0 && n <= 2147483647);
  if (sources.length) hidden.push({ sourceId: { in: sources } });
  const sections = mutes.filter(m => m.kind === 'section' && m.value.trim()).map(m => m.value);
  if (sections.length) hidden.push({ source: { section: { in: sections } } });
  // SQLite LIKE is ASCII case-insensitive. Never accept new wildcard patterns: title
  // matching must be a plain phrase, not an accidental wildcard matching every article.
  // Keep legacy rules' existing behavior until the owner removes them.
  for (const m of mutes) if (m.kind === 'word' && m.value.trim()) hidden.push({ title: textMatch({contains:m.value}) });
  return hidden.length ? { OR: [{ source: { type: 'manual' } }, { NOT: { OR: hidden } }] } : {};
}

/** Apply mutes before taking a page/count, never as a post-pagination client filter. */
export async function automaticMuteWhere(db: PrismaClient, userEmail: string, now = new Date()): Promise<Prisma.ArticleWhereInput> {
  return { AND: [automaticFeedWhere(), await muteFilter(db, userEmail, now)] };
}

/** Manage automatic feed visibility without deleting articles or changing subscriptions. */
export const muteRoutes: FastifyPluginAsync<{ db: PrismaClient; now?: () => Date }> = async (app, { db, now = () => new Date() }) => {
  app.addHook('preHandler', async (request, reply) => {
    if (!request.isAdmin) return reply.code(403).send({ error: 'Owner only' });
    reply.header('Cache-Control', 'no-store');
  });

  app.get('/api/mutes', async (request) =>
    db.mute.findMany({ where: { userEmail: request.userEmail }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: fields }),
  );

  app.post<{ Body: { kind: Kind; value: string; duration?: Duration } }>(
    '/api/mutes',
    { schema: { body: { type: 'object', required: ['kind', 'value'], additionalProperties: false, properties: { kind: { enum: ['word', 'source', 'section'] }, value: { type: 'string', maxLength: 100 }, duration } } } },
    async (request, reply) => {
      const { kind, duration: period } = request.body;
      let value = request.body.value.trim();
      if (!value) return reply.code(422).send({ error: 'Enter a title phrase, source, or topic section.' });
      if (kind === 'word') {
        value = value.toLowerCase();
        if (/[%_\x00-\x1f\x7f]/.test(value)) return reply.code(422).send({ error: 'Enter a plain title phrase without wildcard or control characters.' });
      } else if (kind === 'source') {
        const id = Number(value);
        if (!/^\d+$/.test(value) || !Number.isInteger(id) || id < 1 || id > 2147483647 || !(await db.source.findFirst({ where: { id, type: { not: 'manual' } }, select: { id: true } })))
          return reply.code(422).send({ error: 'Choose an existing feed source.' });
        value = String(id);
      } else if (!(await db.source.findFirst({ where: { section: value, type: { not: 'manual' } }, select: { id: true } }))) {
        return reply.code(422).send({ error: 'Choose an existing topic section.' });
      }

      const userEmail = request.userEmail;
      const expiresAt = expiration(period ?? 'forever', now());
      // Count+create is a predicate/row invariant, not only a uniqueness check.
      // PostgreSQL's default Read Committed isolation permits two concurrent
      // transactions to see the same count. Serializable preserves SQLite's
      // original invariant; retry only a known serialization/duplicate race.
      const write = () => db.$transaction(async tx => {
        const key = { userEmail_kind_value: { userEmail, kind, value } };
        const existing = await tx.mute.findUnique({ where: key, select: fields });
        if (existing) return period === undefined ? existing : tx.mute.update({ where: key, data: { paused: false, expiresAt }, select: fields });
        if (await tx.mute.count({ where: { userEmail } }) >= MAX_MUTE_RULES) return null;
        return tx.mute.create({ data: { userEmail, kind, value, expiresAt }, select: fields });
      }, { isolationLevel: 'Serializable' });
      let result: Awaited<ReturnType<typeof write>> = null;
      for (let attempt=0;attempt<3;attempt++) {
        try { result=await write(); break; }
        catch(error) {
          const code=String((error as {code?:unknown}|null)?.code??'');
          if(code!=='P2034'&&code!=='P2002')throw error;
          if(attempt===2)return reply.code(409).send({error:'Filters changed concurrently. Please retry.'});
          await new Promise(resolve=>setTimeout(resolve,25*(attempt+1)));
        }
      }
      if (!result) return reply.code(409).send({ error: `You have ${MAX_MUTE_RULES} filters. Remove one before adding another.` });
      return result;
    },
  );

  app.patch<{ Params: { id: number }; Body: { paused?: boolean; duration?: Duration } }>(
    '/api/mutes/:id',
    { schema: { params, body: { type: 'object', additionalProperties: false, minProperties: 1, properties: { paused: { type: 'boolean' }, duration } } } },
    async (request, reply) => {
      const { id } = request.params;
      const { paused, duration: period } = request.body;
      const where = { id, userEmail: request.userEmail };
      const at = now();
      const result = await db.$transaction(async tx => {
        const current = await tx.mute.findFirst({ where, select: fields });
        if (!current) return { missing: true } as const;
        if (period === undefined && paused === false && current.expiresAt && current.expiresAt <= at) return { expired: true } as const;
        const data: Prisma.MuteUpdateManyMutationInput = period === undefined ? { paused } : { expiresAt: expiration(period, at), paused: paused ?? false };
        await tx.mute.updateMany({ where, data });
        return { rule: await tx.mute.findFirstOrThrow({ where, select: fields }) } as const;
      });
      if ('missing' in result) return reply.code(404).send({ error: 'Filter not found.' });
      if ('expired' in result) return reply.code(422).send({ error: 'This filter expired. Choose a new duration to reactivate it.' });
      return result.rule;
    },
  );

  app.delete<{ Params: { id: number } }>(
    '/api/mutes/:id',
    { schema: { params } },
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
          where: { AND: [{ ...feedWhere(userEmail,'unread'), createdAt: { lte: new Date(request.body.before) }, ...(request.body.section ? { source: { section: request.body.section } } : {}) }, await muteFilter(db, userEmail, now())] },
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
