import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { importMediumArticle, retryMediumArticles } from './feed-service.js';
import { MediumProblem, readMediumPage } from './medium.js';

export const mediumRoutes: FastifyPluginAsync<{ db: PrismaClient; read?: typeof readMediumPage }> = async (app, opts) => {
  app.addHook('preHandler', async (req, reply) => {
    if (!req.isAdmin) return reply.code(403).send({ error: 'Owner only' });
  });
  app.post<{ Body: { url: string; title?: string; text?: string } }>('/api/articles/medium/import', {
    bodyLimit: 550_000,
    schema: { body: { type: 'object', required: ['url'], additionalProperties: false, properties: {
      url: { type: 'string', maxLength: 4096 }, title: { type: 'string', maxLength: 500 },
      text: { type: 'string', maxLength: 500_000 },
    } } },
  }, async (request, reply) => {
    try {
      return await importMediumArticle(request.body, opts.db, opts.read);
    } catch (err) {
      if (err instanceof MediumProblem) return reply.code(422).send({ error: err.message });
      request.log.error('Medium import failed');
      return reply.code(500).send({ error: 'Could not save the article' });
    }
  });
  app.post('/api/articles/medium/retry', async () => retryMediumArticles(opts.db));
};
