import { sqliteWrite } from '../lib/sqlite-write.js';
import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { FeedProblem, findFeed, opmlFor, sourcesInOpml } from './find-feed.js';

/** Add a site by its address, and move subscriptions in and out as OPML. Owner only. */
export const sourceToolRoutes: FastifyPluginAsync<{ db: PrismaClient; get?: Parameters<typeof findFeed>[1] }> = async (app, { db, get }) => {
  app.addHook('preHandler', async (request, reply) => {
    if (!request.isAdmin) return reply.code(403).send({ error: 'Owner only' });
  });
  app.setErrorHandler((err, _request, reply) => (err instanceof FeedProblem ? reply.code(422).send({ error: err.message }) : reply.send(err)));

  app.post<{ Body: { address: string } }>(
    '/api/sources/find',
    { schema: { body: { type: 'object', required: ['address'], additionalProperties: false, properties: { address: { type: 'string', minLength: 1, maxLength: 2048 } } } } },
    async (request) => findFeed(request.body.address, get),
  );

  app.get('/api/sources/opml', async (_request, reply) => {
    const sources = await db.source.findMany({ where: { type: 'rss' }, orderBy: [{ section: 'asc' }, { title: 'asc' }], select: { title: true, feedUrl: true, section: true } });
    return reply
      .header('Content-Type', 'text/x-opml; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="clean-reader-subscriptions.opml"')
      .send(opmlFor(sources));
  });

  app.post<{ Body: { opml: string } }>(
    '/api/sources/opml',
    { bodyLimit: 2_200_000, schema: { body: { type: 'object', required: ['opml'], additionalProperties: false, properties: { opml: { type: 'string', maxLength: 2_000_000 } } } } },
    async (request) => {
      const found = sourcesInOpml(request.body.opml);
      const known = new Set((await db.source.findMany({ where: { feedUrl: { in: found.map((f) => f.feed_url) } }, select: { feedUrl: true } })).map((s) => s.feedUrl));
      const fresh = found.filter((f) => !known.has(f.feed_url));
      if (fresh.length) await sqliteWrite(db, tx => tx.source.createMany({ data: fresh.map((f) => ({ type: 'rss', feedUrl: f.feed_url, title: f.title, section: f.section })) }));
      return { added: fresh.length, skipped: found.length - fresh.length };
    },
  );
};
