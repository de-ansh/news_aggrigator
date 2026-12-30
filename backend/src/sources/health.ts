import type {FastifyPluginAsync} from 'fastify';
import type {PrismaClient} from '@prisma/client';
import {FeedRefreshCoordinator, SOURCE_RETRY_MS} from '../services/feed-service.js';

/** Read-only health inspection and an explicit, one-source POST. No request-controlled URLs. */
export const sourceHealthRoutes:FastifyPluginAsync<{db:PrismaClient;refresh:FeedRefreshCoordinator;now?:()=>number}>=async(app,{db,refresh,now=Date.now})=>{
  app.addHook('preHandler',async(request,reply)=>{if(!request.isAdmin)return reply.code(403).send({error:'Owner only'});reply.header('Cache-Control','no-store');});
  const rows=async()=>{
    const sources=await db.source.findMany({orderBy:{createdAt:'desc'}});
    const {busy,activeId}=refresh.status();
    return sources.map(s=>({...s,refreshing:activeId===s.id,refreshBusy:busy,
      retryAfterMs:s.lastAttemptAt?Math.max(0,SOURCE_RETRY_MS-Math.max(0,now()-s.lastAttemptAt.getTime())):0}));
  };
  app.get('/api/sources',async()=>rows());
  // Formerly this GET fetched every publisher and wrote articles. Inspection now never mutates.
  app.get('/api/sources/check',async()=>{
    const sources=await rows();
    const failures=sources.filter(s=>s.lastFetchOutcome==='failure');
    return {mode:'last-recorded',checked:sources.filter(s=>s.lastAttemptAt||s.lastFetchedAt).length,failed:failures.length,
      errors:failures.map(s=>({source:s.title,error:s.lastFetchFailure??'Could not read or save this feed.'})),refreshing:refresh.status().busy};
  });
  app.post<{Params:{id:number}}>('/api/sources/:id/refresh',{
    preValidation:async(request,reply)=>{if(request.body!==undefined&&(typeof request.body!=='object'||request.body===null||Array.isArray(request.body)||Object.keys(request.body).length!==0))return reply.code(400).send({error:'Only the saved source ID is accepted.'});},
    schema:{params:{type:'object',required:['id'],additionalProperties:false,properties:{id:{type:'integer',minimum:1,maximum:2147483647}}},
      body:{type:'object',additionalProperties:false}}
  },async(request,reply)=>{
    const result=await refresh.enqueue(request.params.id);
    switch(result.kind){
      case 'accepted': return reply.code(202).send({accepted:true});
      case 'missing': return reply.code(404).send({error:'Source not found.'});
      case 'manual': return reply.code(400).send({error:'Manually imported articles have no feed to refresh.'});
      case 'busy': return reply.code(409).send({error:'Another feed check is running. Try again when it finishes.'});
      case 'cooldown': return reply.header('Retry-After',String(Math.ceil(result.retryAfterMs/1000))).code(429).send({error:'This feed was checked recently. Wait a minute before retrying.'});
    }
  });
};
