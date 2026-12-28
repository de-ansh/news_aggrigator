import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { importMediumArticle, importCapturedPublicArticle, retryMediumArticles } from './feed-service.js';
import { MediumProblem, readMediumPage, findMediumFreeVersion } from './medium.js';

export const mediumRoutes: FastifyPluginAsync<{ db: PrismaClient; read?: typeof readMediumPage; findFree?: typeof findMediumFreeVersion }> = async (app, opts) => {
  app.addHook('preHandler', async (req, reply) => {
    if (!req.isAdmin) return reply.code(403).send({ error: 'Owner only' });
  });
  app.post<{ Body: { url: string; title?: string; text?: string; html?: string; author?: string } }>('/api/articles/medium/import', {
    bodyLimit: 550_000,
    schema: { body: { type: 'object', required: ['url'], additionalProperties: false, properties: {
      url: { type: 'string', maxLength: 4096 }, title: { type: 'string', maxLength: 500 },
      text: { type: 'string', maxLength: 500_000 }, html: { type: 'string', maxLength: 400_000 }, author: { type: 'string', maxLength: 200 },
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
  app.post<{ Body: { url: string } }>('/api/articles/medium/free-version', {
    schema: { body: { type: 'object', required: ['url'], additionalProperties: false, properties: { url: { type: 'string', maxLength: 4096 } } } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    try { return await (opts.findFree ?? findMediumFreeVersion)(request.body.url); }
    catch (err) { if (err instanceof MediumProblem) return reply.code(422).send({ error: err.message }); throw err; }
  });
  app.post<{ Body:{ url:string; title:string; html:string; author?:string; authorized:true } }>('/api/articles/capture', {
    bodyLimit: 550_000,
    schema:{body:{type:'object',required:['url','title','html','authorized'],additionalProperties:false,properties:{
      url:{type:'string',maxLength:4096},title:{type:'string',maxLength:500},html:{type:'string',minLength:1,maxLength:400000},
      author:{type:'string',maxLength:200},authorized:{type:'boolean',const:true},
    }}},
  }, async (request,reply) => {
    try { return await importCapturedPublicArticle(request.body,opts.db); }
    catch(err){ if(err instanceof MediumProblem)return reply.code(422).send({error:err.message});request.log.error('Article capture failed');return reply.code(500).send({error:'Could not save the article'}); }
  });
  app.post('/api/articles/medium/retry', async () => retryMediumArticles(opts.db));
};
