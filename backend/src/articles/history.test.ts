import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {installOwnerAuth} from '../owner-auth.js';
import {readingHistoryRoutes} from './history.js';

test('private marked-read history has stable pagination, searches title/source/section, and retains unknown dates',async()=>{
 const {db,cleanup}=createTempDb(),app=Fastify();
 installOwnerAuth(app,'owner@example.test');await app.register(readingHistoryRoutes,{db});
 const headers={'x-forwarded-email':'owner@example.test'};
 const search=(payload:object={})=>app.inject({method:'POST',url:'/api/reading-history/search',headers,payload});
 try{
  const source=await db.source.create({data:{title:'Fixture engineering',section:'AI systems',feedUrl:'https://fixture.example/rss'}});
  const mk=(n:number)=>db.article.create({data:{sourceId:source.id,title:'Article '+n,canonicalUrl:'https://fixture.example/'+n,language:n===1?'other':'eng',content:{create:{plainText:'Private fixture text',wordCount:3}}}});
  const articles=await Promise.all(Array.from({length:7},(_,i)=>mk(i+1)));
  const at=new Date('2026-12-30T06:00:00.000Z'),earlier=new Date('2026-12-29T06:00:00.000Z');
  for(let i=0;i<6;i++)await db.userArticleState.create({data:{userEmail:'owner@example.test',articleId:articles[i].id,isRead:i<5,readAt:i<3?at:i===3?earlier:null,isStarred:i===0,notes:'Never expose this'}});
  await db.userArticleState.create({data:{userEmail:'another@example.test',articleId:articles[6].id,isRead:true,readAt:at}});
  assert.equal((await app.inject({method:'POST',url:'/api/reading-history/search',payload:{}})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:'/api/reading-history/search',headers:{'x-forwarded-email':'another@example.test'},payload:{}})).statusCode,403);
  const p1=await search({limit:2});assert.equal(p1.statusCode,200);assert.equal(p1.headers['cache-control'],'no-store');assert.ok(!p1.body.includes('Never expose this'));assert.ok(!p1.body.includes('Private fixture text'));
  const ids=p1.json().items.map((x:{id:number})=>x.id);const next=p1.json().next;assert.equal(ids.length,2);
  // Delete the cursor's read marker, not an article, while browsing. Keyset still passes to older rows.
  await db.userArticleState.updateMany({where:{id:next.stateId,userEmail:'owner@example.test'},data:{isRead:false,readAt:null}});
  const p2=(await search({limit:2,cursor:next})).json();const p3=(await search({limit:2,cursor:p2.next})).json();
  assert.equal(new Set([...ids,...p2.items.map((x:{id:number})=>x.id),...p3.items.map((x:{id:number})=>x.id)]).size,5);
  assert.equal(p3.items[0].markedReadAt,null);assert.equal(p3.next,null);
  const saved=(await search({q:'AI systems',savedOnly:true})).json();assert.deepEqual(saved.items.map((x:{id:number})=>x.id),[articles[0].id]);
  assert.equal((await search({q:'Article 7'})).json().items.length,0);
  assert.equal((await search({cursor:{readAt:'no date',stateId:1}})).statusCode,400);
  assert.equal((await search({limit:31})).statusCode,400);
  assert.equal((await search({q:'x'.repeat(121)})).statusCode,400);
  assert.equal((await search({userEmail:'another@example.test'})).statusCode,400);
 }finally{await app.close();await cleanup();}
});
test('mark unread compares read timestamp, preserves saved notes/highlights/progress, and never touches another owner',async()=>{
 const {db,cleanup}=createTempDb(),app=Fastify();
 installOwnerAuth(app,'owner@example.test');await app.register(readingHistoryRoutes,{db});
 const headers={'x-forwarded-email':'owner@example.test'};
 try{
  const s=await db.source.create({data:{title:'Fixture',feedUrl:'https://fixture.example/rss'}});
  const a=await db.article.create({data:{sourceId:s.id,title:'Fixture',canonicalUrl:'https://fixture.example/a'}});
  const at=new Date('2026-12-30T06:00:00.000Z');
  await db.userArticleState.create({data:{articleId:a.id,userEmail:'owner@example.test',isRead:true,readAt:at,isStarred:true,starredAt:at,notes:'Keep notes'}});
  await db.userArticleState.create({data:{articleId:a.id,userEmail:'other@example.test',isRead:true,readAt:at,isStarred:true}});
  await db.articleProgress.create({data:{articleId:a.id,userEmail:'owner@example.test',fraction:.95,revision:4,updatedAt:at}});
  await db.articleMark.create({data:{articleId:a.id,userEmail:'owner@example.test',position:'0-10',excerpt:'Keep quote'}});
  const post=(expectedReadAt:string|null)=>app.inject({method:'POST',url:`/api/articles/${a.id}/unread`,headers,payload:{expectedReadAt}});
  const stale=await post('2026-12-29T06:00:00.000Z');assert.equal(stale.statusCode,409);
  assert.equal((await post(at.toISOString())).statusCode,200);
  assert.equal((await post(at.toISOString())).statusCode,200);
  const state=await db.userArticleState.findUniqueOrThrow({where:{articleId_userEmail:{articleId:a.id,userEmail:'owner@example.test'}}});
  assert.equal(state.isRead,false);assert.equal(state.readAt,null);assert.equal(state.notes,'Keep notes');assert.equal(state.isStarred,true);assert.equal(state.starredAt?.toISOString(),at.toISOString());
  const p=await db.articleProgress.findFirstOrThrow();assert.equal(p.revision,4);assert.equal(p.fraction,.95);
  assert.equal((await db.articleMark.findFirstOrThrow()).excerpt,'Keep quote');
  assert.equal((await db.userArticleState.findUniqueOrThrow({where:{articleId_userEmail:{articleId:a.id,userEmail:'other@example.test'}}})).isRead,true);
  await db.userArticleState.update({where:{articleId_userEmail:{articleId:a.id,userEmail:'owner@example.test'}},data:{isRead:true,readAt:null}});
  assert.equal((await post(null)).statusCode,200);
  assert.equal((await app.inject({method:'POST',url:'/api/articles/0/unread',headers,payload:{expectedReadAt:null}})).statusCode,400);
 }finally{await app.close();await cleanup();}
});
