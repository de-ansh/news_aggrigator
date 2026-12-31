import {textMatch} from '../lib/text-match.js';
import { sqliteWrite } from '../lib/sqlite-write.js';
import type {FastifyInstance} from 'fastify';
import type {Prisma,PrismaClient} from '@prisma/client';
const MAX_PAGE=30;
type Cursor={readAt:string|null;stateId:number};
type Search={q?:string;savedOnly?:boolean;limit?:number;cursor?:Cursor|null};
const idSchema={type:'integer',minimum:1,maximum:2147483647} as const;
const isDate=(s:unknown):s is string=>typeof s==='string'&&s.length===24&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
const dateOrNull=(s:unknown):s is string|null=>s===null||isDate(s);
const validId=(n:unknown):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>0&&n<=2147483647;
const isObject=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const onlyKeys=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
const validCursor=(c:unknown):c is Cursor=>isObject(c)&&onlyKeys(c,['readAt','stateId'])&&validId(c.stateId)&&dateOrNull(c.readAt);
function validSearch(b:unknown):b is Search{
 return isObject(b)&&onlyKeys(b,['q','savedOnly','limit','cursor'])&&(b.q===undefined||typeof b.q==='string'&&b.q.length<=120)
   &&(b.savedOnly===undefined||typeof b.savedOnly==='boolean')&&(b.limit===undefined||typeof b.limit==='number'&&Number.isInteger(b.limit)&&b.limit>=1&&b.limit<=MAX_PAGE)
   &&(b.cursor===undefined||b.cursor===null||validCursor(b.cursor));
}

/** Private history of articles currently marked read (including bulk marking, not claimed reading sessions). */
export async function readingHistoryRoutes(app:FastifyInstance,{db}:{db:PrismaClient}){
 app.addHook('onRequest',async(req,reply)=>{reply.header('Cache-Control','no-store');if(!req.userEmail)return reply.code(401).send({error:'Not signed in'});});
 // POST keeps private search text out of URLs and read-only service-worker caches.
 app.post<{Body:Search}>('/api/reading-history/search',{bodyLimit:2048,
   preValidation:async(req,reply)=>{if(!validSearch(req.body))return reply.code(400).send({error:'Invalid reading history search.'});},
   schema:{body:{type:'object',additionalProperties:false,properties:{
     q:{type:'string',maxLength:120},savedOnly:{type:'boolean'},limit:{type:'integer',minimum:1,maximum:MAX_PAGE},
     cursor:{type:['object','null'],additionalProperties:false,required:['readAt','stateId'],properties:{readAt:{type:['string','null'],maxLength:24},stateId:idSchema}}
   }}}
 },async req=>{
   const {q='',savedOnly=false,limit=MAX_PAGE,cursor}=req.body;
   const where:Prisma.UserArticleStateWhereInput={userEmail:req.userEmail,isRead:true,...(savedOnly?{isStarred:true}:{})};
   const clauses:Prisma.UserArticleStateWhereInput[]=[];
   if(q.trim()){
     const match=textMatch({contains:q.trim()});
     clauses.push({article:{OR:[{title:match},{source:{title:match}},{source:{section:match}}]}});
   }
   // Stable keyset pagination does not depend on the continued existence of the cursor row.
   // Legacy read rows without timestamps are kept, after all dated entries.
   if(cursor){
     const at=cursor.readAt?new Date(cursor.readAt):null;
     clauses.push(at?{OR:[{readAt:{lt:at}},{readAt:at,id:{lt:cursor.stateId}},{readAt:null}]}:{readAt:null,id:{lt:cursor.stateId}});
   }
   if(clauses.length)where.AND=clauses;
   const rows=await db.userArticleState.findMany({where,orderBy:[{readAt:{sort:'desc',nulls:'last'}},{id:'desc'}],take:limit+1,
     select:{id:true,readAt:true,isStarred:true,article:{select:{id:true,title:true,source:{select:{title:true}},content:{select:{wordCount:true}}}}}});
   const page=rows.slice(0,limit),hasMore=rows.length>limit,last=page.at(-1);
   return {items:page.map(r=>({id:r.article.id,title:r.article.title.slice(0,500),source:r.article.source.title.slice(0,200),
     markedReadAt:r.readAt?.toISOString()??null,saved:r.isStarred,wordCount:r.article.content?.wordCount??null})),
     next:hasMore&&last?{readAt:last.readAt?.toISOString()??null,stateId:last.id}:null};
 });
 // Clear only the user's read marker. A stale request does not overwrite a later mark-read on another device.
 app.post<{Params:{id:number};Body:{expectedReadAt:string|null}}>('/api/articles/:id/unread',{bodyLimit:512,
   preValidation:async(req,reply)=>{if(!isObject(req.body)||!onlyKeys(req.body,['expectedReadAt'])||!dateOrNull(req.body.expectedReadAt))return reply.code(400).send({error:'Invalid read-state change.'});},
   schema:{params:{type:'object',required:['id'],additionalProperties:false,properties:{id:idSchema}},body:{type:'object',required:['expectedReadAt'],additionalProperties:false,properties:{expectedReadAt:{type:['string','null'],maxLength:24}}}
 }},async(req,reply)=>{
   const articleId=req.params.id,userEmail=req.userEmail,expected=req.body.expectedReadAt===null?null:new Date(req.body.expectedReadAt);
   const changed=await sqliteWrite(db, tx => tx.userArticleState.updateMany({where:{articleId,userEmail,isRead:true,readAt:expected},data:{isRead:false,readAt:null}}));
   if(changed.count)return {success:true};
   const current=await db.userArticleState.findUnique({where:{articleId_userEmail:{articleId,userEmail}},select:{isRead:true}});
   if(!current?.isRead)return {success:true}; // already unread or removed
   return reply.code(409).send({error:'This article was marked read again on another device. Refresh history first.'});
 });
}
