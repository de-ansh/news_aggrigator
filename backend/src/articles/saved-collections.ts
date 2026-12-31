import {textMatch} from '../lib/text-match.js';
import type { FastifyInstance } from 'fastify';
import { Prisma, type PrismaClient } from '@prisma/client';

const PAGE=30,MAX_COLLECTIONS=200,MAX_MEMBERSHIPS=30;
const id=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0&&n<=2147483647;
const params={type:'object',required:['articleId','collectionId'],properties:{articleId:{type:'integer',minimum:1,maximum:2147483647},collectionId:{type:'integer',minimum:1,maximum:2147483647}}} as const;

export async function savedArticleRoutes(app:FastifyInstance,{db}:{db:PrismaClient}){
  app.addHook('onRequest',async(req,reply)=>{
    reply.header('Cache-Control','no-store');
    if(!req.userEmail)return reply.code(401).send({error:'Not signed in'});
  });
  app.get('/api/saved-articles/collections',async req=>{
    const email=req.userEmail;
    const rows=await db.collection.findMany({
      where:{userEmail:email},orderBy:[{nameKey:'asc'},{id:'asc'}],take:MAX_COLLECTIONS+1,
      select:{id:true,name:true,_count:{select:{articles:{where:{state:{userEmail:email,isStarred:true}}},books:{where:{book:{userEmail:email}}}}}}
    });
    return {items:rows.slice(0,MAX_COLLECTIONS).map(c=>({id:c.id,name:c.name,articleCount:c._count.articles,bookCount:c._count.books})),hasMore:rows.length>MAX_COLLECTIONS};
  });

  app.post<{Body:unknown}>('/api/saved-articles/search',async(req,reply)=>{
    if(!req.body||typeof req.body!=='object'||Array.isArray(req.body))return reply.code(400).send({error:'Invalid saved article search'});
    const input=req.body as Record<string,unknown>;
    const {q='',read='all',collection='all',page=1}=input;
    if(Object.keys(input).some(k=>!['q','read','collection','page'].includes(k))||typeof q!=='string'||q.length>120||
      !['all','read','unread'].includes(read as string)||!id(page)||page>1000||
      (collection!=='all'&&collection!=='unfiled'&&!id(collection)))return reply.code(400).send({error:'Invalid saved article search'});
    const email=req.userEmail;
    if(id(collection)&&!await db.collection.findFirst({where:{id:collection,userEmail:email},select:{id:true}}))
      return reply.code(404).send({error:'Collection not found'});
    const where:Prisma.UserArticleStateWhereInput={userEmail:email,isStarred:true,
      ...(read==='all'?{}:{isRead:read==='read'}),
      ...(q.trim()?{OR:[{article:{title:textMatch({contains:q.trim()})}},{article:{source:{title:textMatch({contains:q.trim()})}}},{collections:{some:{collection:{userEmail:email,name:textMatch({contains:q.trim()})}}}}]}:{}),
      ...(collection==='unfiled'?{collections:{none:{collection:{userEmail:email}}}}:id(collection)?{collections:{some:{collection:{id:collection,userEmail:email}}}}:{})
    };
    const [rows,total]=await Promise.all([
      db.userArticleState.findMany({where,orderBy:[{starredAt:{sort:'desc',nulls:'last'}},{id:'desc'}],skip:(page-1)*PAGE,take:PAGE,
        select:{isRead:true,starredAt:true,article:{select:{id:true,title:true,source:{select:{title:true}},content:{select:{wordCount:true}}}},
          collections:{where:{collection:{userEmail:email}},take:MAX_MEMBERSHIPS,orderBy:{collectionId:'asc'},select:{collection:{select:{id:true,name:true}}}}}}),
      db.userArticleState.count({where})
    ]);
    return {items:rows.map(s=>({id:s.article.id,title:s.article.title.slice(0,500),source:s.article.source.title.slice(0,200),wordCount:s.article.content?.wordCount??null,
      isRead:s.isRead,savedAt:s.starredAt?.toISOString()??null,collections:s.collections.map(x=>x.collection)})),total,page,hasMore:page*PAGE<total&&page<1000};
  });

  async function change(articleId:number,collectionId:number,email:string,add:boolean){
    return db.$transaction(async tx=>{
      const [collection,state]=await Promise.all([
        tx.collection.findFirst({where:{id:collectionId,userEmail:email},select:{id:true}}),
        tx.userArticleState.findUnique({where:{articleId_userEmail:{articleId,userEmail:email}},select:{id:true,isStarred:true}})
      ]);
      if(!collection||!state||(add&&!state.isStarred))return 'missing' as const;
      const key={collectionId,stateId:state.id};
      if(!add){await tx.collectionArticle.deleteMany({where:key});return 'ok' as const;}
      if(await tx.collectionArticle.findUnique({where:{collectionId_stateId:key}}))return 'ok' as const;
      if(await tx.collectionArticle.count({where:{stateId:state.id}})>=MAX_MEMBERSHIPS)return 'limit' as const;
      await tx.collectionArticle.create({data:key});
      return 'ok' as const;
    });
  }
  for(const method of ['PUT','DELETE'] as const){
    app.route<{Params:{articleId:number;collectionId:number}}>({method,url:'/api/saved-articles/:articleId/collections/:collectionId',schema:{params},handler:async(req,reply)=>{
      try{
        const result=await change(req.params.articleId,req.params.collectionId,req.userEmail,method==='PUT');
        if(result==='missing')return reply.code(404).send({error:'Saved article or collection not found'});
        if(result==='limit')return reply.code(409).send({error:'An article can be in up to 30 collections'});
        return {success:true};
      }catch(e){
        if(e instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2003','P2025','P2034','P2028'].includes(e.code))
          return reply.code(409).send({error:'Collection changed. Refresh and try again.'});
        throw e;
      }
    }});
  }
}
