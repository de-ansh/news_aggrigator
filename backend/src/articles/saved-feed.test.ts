import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {savedFeedRoutes} from './saved-feed.js';

test('bounded owner saved feed preserves text search, previews, null dates, and stable pages when items change',async()=>{
 const {db,cleanup}=createTempDb();const app=Fastify();
 app.decorateRequest('userEmail','');app.addHook('onRequest',async r=>{r.userEmail=String(r.headers['x-user']??'');});
 await app.register(savedFeedRoutes,{db});
 const call=(query='',user='owner@example.test')=>app.inject({url:'/api/articles/starred'+(query?'?'+query:''),headers:{'x-user':user}});
 try{
   const source=await db.source.create({data:{title:'Fictional engineering',feedUrl:'https://example.test/rss'}});
   const N=1000,date=new Date('2026-12-30T00:00:00Z');
   await db.article.createMany({data:Array.from({length:N+1},(_,i)=>({id:i+1,sourceId:source.id,title:'Fictional article '+(i+1),canonicalUrl:'https://example.test/a'+(i+1),language:i===1?'other':'eng',status:i===0?'pending':'extracted'}))});
   await db.articleContent.createMany({data:Array.from({length:N},(_,i)=>({articleId:i+1,plainText:i===99?'Searchable body phrase. More detail about systems.':'Fictional stored text. Another sentence. '.repeat(30),wordCount:200}))});
   await db.userArticleState.createMany({data:Array.from({length:N},(_,i)=>({articleId:i+1,userEmail:'owner@example.test',isStarred:true,isRead:i%2===0,starredAt:i<10?null:date,notes:'private note'}))});
   await db.userArticleState.create({data:{articleId:N+1,userEmail:'other@example.test',isStarred:true,starredAt:date,notes:'private other'}});
   const preview=await call('limit=3'),my=await call('limit=12'),first=await call();
   assert.equal(preview.statusCode,200);assert.equal(preview.headers['cache-control'],'no-store');assert.equal(preview.json().length,3);
   assert.equal(my.json().length,12);assert.equal(first.json().length,50);
   assert.deepEqual(preview.json().map((x:{id:number})=>x.id),[1000,999,998]);assert.equal(first.json()[0].is_starred,1);
   assert.ok(first.json()[0].excerpt.length<=240);
   assert.ok(!first.body.includes('private note'));assert.ok(!first.body.includes('private other'));
   assert.deepEqual((await call('limit=3','other@example.test')).json().map((x:{id:number})=>x.id),[1001]);
   assert.equal((await call('','')).statusCode,401);
   for(const query of ['limit=0','limit=51','limit=-1','limit=50.5','limit=1&limit=2','cursor=garbage','cursor=','q='+encodeURIComponent('x'.repeat(121)),'unknown=x'])assert.equal((await call(query)).statusCode,400,query);
   const body=(await call('q=Searchable%20body%20phrase')).json();assert.deepEqual(body.map((x:{id:number})=>x.id),[100]);
   assert.ok(body[0].excerpt.includes('Searchable body phrase.'));
   const next=first.headers['x-reader-saved-cursor'];assert.ok(typeof next==='string');
   // Unsaving the cursor article and adding a new top entry cannot skip the next old page.
   const boundary=first.json().at(-1).id;
   await db.userArticleState.update({where:{articleId_userEmail:{articleId:boundary,userEmail:'owner@example.test'}},data:{isStarred:false}});
   await db.userArticleState.create({data:{articleId:N+1,userEmail:'owner@example.test',isStarred:true,starredAt:new Date('2026-12-31T00:00:00Z')}});
   const second=await call('limit=50&cursor='+next);
   assert.equal(second.json()[0].id,950);assert.equal(second.json().length,50);
   const seen=new Set(first.json().map((x:{id:number})=>x.id));let page=second,bytes=first.body.length;
   for(let i=0;i<25;i++){
     for(const row of page.json()){assert.equal(seen.has(row.id),false);seen.add(row.id);}
     bytes+=page.body.length;
     const cursor=page.headers['x-reader-saved-cursor'];
     if(!cursor)break;
     page=await call('cursor='+cursor);
   }
   assert.equal(seen.size,N);assert.ok(seen.has(1)&&seen.has(2)); // previously saved non-English and pending articles remain
   assert.ok(!seen.has(N+1)); // new item appears only when refreshed from the first page
   assert.equal((await call()).json()[0].id,N+1);
   assert.ok(preview.body.length<bytes/100);
   console.log(`Synthetic 1,000 saved articles: preview ${preview.body.length} bytes; My reading ${my.body.length}; first page ${first.body.length}; whole list ${bytes} bytes.`);
 }finally{await app.close();await cleanup();}
});
