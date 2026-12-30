import {createHash} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import type {PrismaClient,ListenQueue} from '@prisma/client';

export const MAX_LISTEN_QUEUE=100;
type Save={scope:string;expectedRevision:number;ids:number[]};
const scopeFor=(email:string)=>createHash('sha256').update('reader.listen-queue.v1\0'+email).digest('hex');
function validIds(ids:unknown):ids is number[]{
  return Array.isArray(ids)&&ids.length<=MAX_LISTEN_QUEUE&&new Set(ids).size===ids.length&&ids.every(id=>Number.isSafeInteger(id)&&id>0&&id<=2147483647);
}
function storedIds(row:ListenQueue|null):number[]{
  if(!row)return [];
  const ids:unknown=JSON.parse(row.articleIds);
  if(!validIds(ids))throw Error('Invalid stored listening queue');
  return ids;
}
async function resolveIds(db:PrismaClient,ids:number[]){
  if(!ids.length)return [];
  const rows=await db.article.findMany({where:{id:{in:ids}},select:{id:true,title:true,source:{select:{title:true}}}});
  const byId=new Map(rows.map(row=>[row.id,{id:row.id,title:row.title.slice(0,500),source:row.source.title.slice(0,200)}]));
  return ids.flatMap(id=>{const row=byId.get(id);return row?[row]:[];});
}
const equal=(a:number[],b:number[])=>a.length===b.length&&a.every((id,i)=>id===b[i]);

/** Authenticated private list. Only IDs are stored and sent in mutations, not client-supplied titles or notes. */
export async function listenQueueRoutes(app:FastifyInstance,{db}:{db:PrismaClient}){
  app.addHook('onRequest',async(req,reply)=>{reply.header('Cache-Control','no-store');if(!req.userEmail)return reply.code(401).send({error:'Not signed in'});});
  const snapshot=async(email:string,row:ListenQueue|null)=>{
    const ids=storedIds(row),items=await resolveIds(db,ids);
    return {scope:scopeFor(email),revision:row?.revision??0,items,unavailable:ids.length-items.length};
  };
  app.get('/api/listen-queue',async req=>snapshot(req.userEmail,await db.listenQueue.findUnique({where:{userEmail:req.userEmail}})));
  app.put<{Body:Save}>('/api/listen-queue',{
    bodyLimit:4096,
    preValidation:async(req,reply)=>{const value=req.body;if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['scope','expectedRevision','ids'].includes(k))||!validIds(value.ids))return reply.code(400).send({error:'Invalid listening queue'});},
    schema:{body:{type:'object',required:['scope','expectedRevision','ids'],additionalProperties:false,properties:{
      scope:{type:'string',pattern:'^[a-f0-9]{64}$'},expectedRevision:{type:'integer',minimum:0,maximum:2147483646},ids:{type:'array',maxItems:MAX_LISTEN_QUEUE,uniqueItems:true,items:{type:'integer',minimum:1,maximum:2147483647}}
    }}}
  },async(req,reply)=>{
    const email=req.userEmail,{scope,expectedRevision,ids}=req.body;
    if(scope!==scopeFor(email))return reply.code(403).send({error:'Listening session changed. Sign in again.'});
    // A previously queued article might have been deleted. Store only extant references and report unavailable items.
    const items=await resolveIds(db,ids),present=items.map(x=>x.id),unavailable=ids.length-present.length;
    const data={articleIds:JSON.stringify(present),updatedAt:new Date()};
    try{
      const row=expectedRevision===0
        ?await db.listenQueue.create({data:{userEmail:email,revision:1,...data}})
        :await db.listenQueue.update({where:{userEmail:email,revision:expectedRevision},data:{...data,revision:{increment:1}}});
      return {scope,revision:row.revision,items,unavailable};
    }catch(error){
      if(!['P2002','P2025'].includes((error as {code?:string}).code??''))throw error;
      const current=await db.listenQueue.findUnique({where:{userEmail:email}});
      if(current&&equal(storedIds(current),present))return {scope,revision:current.revision,items,unavailable};
      return reply.code(409).send({...await snapshot(email,current),error:'Listening queue changed on another device.'});
    }
  });
}
