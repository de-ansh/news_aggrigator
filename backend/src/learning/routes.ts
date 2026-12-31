import {createHash} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import type {LearningProgress,PrismaClient} from '@prisma/client';
import {sqliteWrite} from '../lib/sqlite-write.js';
import {PATHS,findStep} from './catalog.js';

export const LEARNING_STATUSES=['not_started','in_progress','completed'] as const;
type Status=typeof LEARNING_STATUSES[number];
type Save={scope:string;expectedRevision:number;status:Status;notes:string};
const scopeFor=(email:string)=>createHash('sha256').update('reader.learning.v1\0'+email).digest('hex');
const show=(row:LearningProgress|null)=>row?{status:row.status,notes:row.notes,revision:row.revision,updatedAt:row.updatedAt.toISOString()}:{status:'not_started' as const,notes:'',revision:0,updatedAt:null};
const params={type:'object',required:['pathId','stepId'],additionalProperties:false,properties:{pathId:{type:'string',minLength:1,maxLength:64,pattern:'^[a-z0-9-]+$'},stepId:{type:'string',minLength:1,maxLength:64,pattern:'^[a-z0-9-]+$'}}} as const;

/** Curated learning catalog and private progress; client can never choose an account or an arbitrary URL. */
export async function learningRoutes(app:FastifyInstance,{db}:{db:PrismaClient}){
  app.addHook('onRequest',async(request,reply)=>{
    reply.header('Cache-Control','no-store');
    if(!request.userEmail)return reply.code(401).send({error:'Not signed in'});
    if(!request.isAdmin)return reply.code(403).send({error:'Owner only'});
  });
  app.get('/api/learning-paths',async request=>{
    const userEmail=request.userEmail;
    const rows=await db.learningProgress.findMany({where:{userEmail,pathId:{in:PATHS.map(p=>p.id)}}});
    const progress=new Map(rows.map(row=>[row.pathId+'/'+row.stepId,row]));
    return {scope:scopeFor(userEmail),paths:PATHS.map(path=>({...path,steps:path.steps.map(step=>({...step,progress:show(progress.get(path.id+'/'+step.id)??null)}))}))};
  });
  app.put<{Params:{pathId:string;stepId:string};Body:Save}>('/api/learning-paths/:pathId/:stepId',{
    bodyLimit:18000,
    preValidation:async(request,reply)=>{
      const b=request.body;
      if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).sort().join(',')!=='expectedRevision,notes,scope,status'||
        typeof b.scope!=='string'||typeof b.notes!=='string'||typeof b.status!=='string'||!Number.isSafeInteger(b.expectedRevision))
        return reply.code(400).send({error:'Invalid learning progress.'});
    },
    schema:{params,body:{type:'object',required:['scope','expectedRevision','status','notes'],additionalProperties:false,properties:{
      scope:{type:'string',pattern:'^[a-f0-9]{64}$'},expectedRevision:{type:'integer',minimum:0,maximum:2147483646},
      status:{type:'string',enum:[...LEARNING_STATUSES]},notes:{type:'string',maxLength:4000},
    }}}
  },async(request,reply)=>{
    const {pathId,stepId}=request.params,{scope,expectedRevision,status,notes}=request.body,userEmail=request.userEmail;
    if(scope!==scopeFor(userEmail))return reply.code(403).send({error:'Reading session changed. Sign in again.'});
    if(!findStep(pathId,stepId))return reply.code(404).send({error:'Learning step not found'});
    if(notes.includes('\0'))return reply.code(400).send({error:'Notes contain an unsupported character.'});
    const where={userEmail_pathId_stepId:{userEmail,pathId,stepId}};
    const data={status,notes,updatedAt:new Date()};
    try{
      const saved=await sqliteWrite(db,tx=>expectedRevision===0
        ?tx.learningProgress.create({data:{userEmail,pathId,stepId,...data,revision:1}})
        :tx.learningProgress.update({where:{...where,revision:expectedRevision},data:{...data,revision:{increment:1}}}));
      return {scope,progress:show(saved)};
    }catch(error){
      if(!['P2002','P2025'].includes(String((error as {code?:unknown}|null)?.code??'')))throw error;
      const current=await db.learningProgress.findUnique({where});
      if(current&&current.status===status&&current.notes===notes)return {scope,progress:show(current)};
      return reply.code(409).send({scope,progress:show(current),error:'This step changed on another device.'});
    }
  });
}
