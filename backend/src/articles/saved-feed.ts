import {textMatch} from '../lib/text-match.js';
import type {FastifyInstance} from 'fastify';
import type {Prisma,PrismaClient} from '@prisma/client';
import {excerpts} from './excerpt.js';
const MAX=50;
type Boundary={at:string|null;id:number};
const encode=(boundary:Boundary)=>Buffer.from(JSON.stringify(boundary)).toString('base64url');
const decode=(value:string):Boundary|null=>{
  if(value.length>120||!/^[a-zA-Z0-9_-]+$/.test(value))return null;
  try{
    const b=JSON.parse(Buffer.from(value,'base64url').toString('utf8')) as Boundary;
    if(!b||Object.keys(b).sort().join(',')!=='at,id'||!Number.isInteger(b.id)||b.id<1||b.id>2147483647)return null;
    if(b.at!==null&&(typeof b.at!=='string'||b.at.length!==24||!Number.isFinite(Date.parse(b.at))||new Date(b.at).toISOString()!==b.at))return null;
    return encode(b)===value?b:null;
  }catch{return null;}
};
/** Page using the owner-state index. Keep the existing array response contract for older clients.
 * The cursor remains valid if another device unsaves its boundary row. */
export async function savedFeedRoutes(app:FastifyInstance,{db}:{db:PrismaClient}){
  app.get<{Querystring:{q?:string;limit?:string;cursor?:string}}>('/api/articles/starred',async(req,reply)=>{
    reply.header('Cache-Control','no-store');
    if(!req.userEmail)return reply.code(401).send({error:'Not signed in'});
    const {q='',limit=String(MAX),cursor}=req.query;
    if(Object.keys(req.query).some(k=>!['q','limit','cursor'].includes(k))||typeof q!=='string'||q.length>120||typeof limit!=='string'||!(/^[1-9]\d?$/.test(limit)&&Number(limit)<=MAX)||cursor!==undefined&&typeof cursor!=='string')
      return reply.code(400).send({error:'Invalid saved article page'});
    const boundary=cursor===undefined?null:decode(cursor);
    if(cursor!==undefined&&!boundary)return reply.code(400).send({error:'Invalid saved article cursor'});
    const clauses:Prisma.UserArticleStateWhereInput[]=[];
    if(q.trim()){const match=textMatch({contains:q.trim()});clauses.push({article:{OR:[{title:match},{content:{plainText:match}}]}});}
    if(boundary){
      const at=boundary.at?new Date(boundary.at):null;
      clauses.push(at?{OR:[{starredAt:{lt:at}},{starredAt:at,id:{lt:boundary.id}},{starredAt:null}]}:{starredAt:null,id:{lt:boundary.id}});
    }
    const size=Number(limit);
    const rows=await db.userArticleState.findMany({
      where:{userEmail:req.userEmail,isStarred:true,AND:clauses},orderBy:[{starredAt:{sort:'desc',nulls:'last'}},{id:'desc'}],take:size+1,
      select:{id:true,isRead:true,starredAt:true,article:{select:{id:true,sourceId:true,guid:true,title:true,canonicalUrl:true,publishedAt:true,status:true,createdAt:true,feedMediaLinks:true,source:{select:{title:true}},content:{select:{leadImage:true,author:true,wordCount:true,mediaLinks:true}}}}}
    });
    const page=rows.slice(0,size),last=page.at(-1);
    if(rows.length>size&&last)reply.header('X-Reader-Saved-Cursor',encode({at:last.starredAt?.toISOString()??null,id:last.id}));
    const said=await excerpts(db,page.map(s=>s.article.id));
    return page.map(s=>{const a=s.article;return {excerpt:said.get(a.id)??null,id:a.id,source_id:a.sourceId,guid:a.guid,title:a.title,canonical_url:a.canonicalUrl,published_at:a.publishedAt?.toISOString()??null,status:a.status,created_at:a.createdAt.toISOString(),source_title:a.source.title,lead_image:a.content?.leadImage??null,author:a.content?.author??null,word_count:a.content?.wordCount??null,has_media:Boolean(a.feedMediaLinks||a.content?.mediaLinks),is_read:s.isRead?1:0,is_starred:1};});
  });
}
