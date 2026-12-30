import { sqliteWrite } from '../lib/sqlite-write.js';
import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';

/** Sections: topic headings that sources are filed under. Anyone can list them; only the owner files sources. */
export const sectionRoutes: FastifyPluginAsync<{ db: PrismaClient }> = async (app, { db }) => {
  app.get('/api/sections', async () =>
    (await db.source.groupBy({ by: ['section'], where: { section: { not: '' } }, _count: { _all: true }, orderBy: { section: 'asc' } })).map((g) => ({
      name: g.section,
      sources: g._count._all,
    })),
  );

  app.patch<{ Params: { id: number }; Body: { section: string } }>(
    '/api/sources/:id/section',
    {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
        body: { type: 'object', required: ['section'], additionalProperties: false, properties: { section: { type: 'string', maxLength: 40 } } },
      },
    },
    async (request, reply) => {
      if (!request.isAdmin) return reply.code(403).send({ error: 'Owner only' });
      const { count } = await sqliteWrite(db, tx => tx.source.updateMany({ where: { id: request.params.id }, data: { section: request.body.section.trim() } }));
      if (!count) return reply.code(404).send({ error: 'No such source.' });
      return { section: request.body.section.trim() };
    },
  );
};
