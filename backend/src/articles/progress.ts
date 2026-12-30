import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ArticleProgress, PrismaClient } from '@prisma/client';

export const RESUME_LIMIT=8;
const params={type:'object',required:['id'],properties:{id:{type:'integer',minimum:1,maximum:2147483647}}} as const;
type Position={fraction:number;anchor:number|null;contentHash:string|null};
type Save=Position&{scope:string;expectedRevision:number};
const show=(p:ArticleProgress|null)=>p&&({fraction:p.fraction,anchor:p.anchor,contentHash:p.contentHash,revision:p.revision,updatedAt:p.updatedAt.toISOString()});
const same=(p:ArticleProgress|null,v:Position)=>Boolean(p&&p.fraction===v.fraction&&p.anchor===v.anchor&&p.contentHash===v.contentHash);
// This is an identity check against stale browser journals, NOT authentication or a credential.
const scopeFor=(email:string)=>createHash('sha256').update('reader.article-progress.v1\0'+email).digest('hex');

/** Owner-scoped, revision-ordered progress. No timestamps supplied by clients, no article text in the journal. */
export async function articleProgressRoutes(app:FastifyInstance,{db}:{db:PrismaClient}){
  app.addHook('onRequest',async(request,reply)=>{
    reply.header('Cache-Control','no-store');
    if(!request.userEmail)return reply.code(401).send({error:'Not signed in'});
  });
  const own=(articleId:number,userEmail:string)=>({articleId_userEmail:{articleId,userEmail}});
  const readable=(id:number)=>db.article.findFirst({where:{id,content:{is:{wordCount:{gt:0}}}},select:{id:true}});
  app.get('/api/reading-progress',async request=>{
    const rows=await db.articleProgress.findMany({
      where:{userEmail:request.userEmail,fraction:{gt:.03,lt:.97},article:{content:{is:{wordCount:{gt:0}}}}},
      orderBy:[{updatedAt:'desc'},{id:'desc'}],take:RESUME_LIMIT,
      include:{article:{select:{id:true,title:true,source:{select:{title:true}}}}},
    });
    return {scope:scopeFor(request.userEmail),items:rows.map(row=>({id:row.article.id,title:row.article.title,source:row.article.source.title,...show(row)!}))};
  });
  app.get<{Params:{id:number}}>('/api/articles/:id/progress',{schema:{params}},async(request,reply)=>{
    if(!await readable(request.params.id))return reply.code(404).send({error:'Readable article not found'});
    const progress=await db.articleProgress.findUnique({where:own(request.params.id,request.userEmail)});
    return {scope:scopeFor(request.userEmail),progress:show(progress)};
  });
  app.put<{Params:{id:number};Body:Save}>('/api/articles/:id/progress',{
    bodyLimit:2048,schema:{params,body:{type:'object',required:['fraction','anchor','contentHash','scope','expectedRevision'],additionalProperties:false,properties:{
      fraction:{type:'number',minimum:0,maximum:1},anchor:{type:['integer','null'],minimum:0,maximum:4000000},
      contentHash:{type:['string','null'],pattern:'^[a-f0-9]{64}$'},scope:{type:'string',pattern:'^[a-f0-9]{64}$'},expectedRevision:{type:'integer',minimum:0,maximum:2147483646},
    }}},
  },async(request,reply)=>{
    const {id}=request.params,{scope,expectedRevision,fraction,anchor,contentHash}=request.body;
    const userEmail=request.userEmail;
    if(scope!==scopeFor(userEmail))return reply.code(403).send({error:'Reading session changed. Sign in again.'});
    if((anchor===null)!==(contentHash===null))return reply.code(400).send({error:'A text position needs its content fingerprint'});
    if(!Number.isFinite(fraction)||!await readable(id))return reply.code(404).send({error:'Readable article not found'});
    const where=own(id,userEmail);
    const position={fraction,anchor,contentHash};
    const data={...position,updatedAt:new Date()};
    try{
      // Unique create and guarded update return the exact row atomically; stale revisions cannot overwrite it.
      const saved=expectedRevision===0
        ? await db.articleProgress.create({data:{...data,articleId:id,userEmail,revision:1}})
        : await db.articleProgress.update({where:{...where,revision:expectedRevision},data:{...data,revision:{increment:1}}});
      return {scope,progress:show(saved)};
    }catch(error){
      if(!['P2002','P2025'].includes((error as {code?:string}).code??''))throw error;
      const current=await db.articleProgress.findUnique({where});
      // Idempotent repeat after a successful save whose network acknowledgement was lost.
      if(same(current,position))return {scope,progress:show(current)};
      return reply.code(409).send({scope,progress:show(current),error:'Reading position changed on another device'});
    }
  });
}
