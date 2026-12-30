import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {installOwnerAuth} from '../owner-auth.js';
import {listenQueueRoutes} from './listen-queue.js';
test('private queue: owner-only, ordered canonical items, revision conflicts, bounded input and no stale account writes',async()=>{
 const {db,cleanup}=createTempDb(),app=Fastify();
 installOwnerAuth(app,'owner@example.test');await app.register(listenQueueRoutes,{db});
 const headers={'x-forwarded-email':'owner@example.test'};
 const get=()=>app.inject({url:'/api/listen-queue',headers});
 const put=(payload:object)=>app.inject({method:'PUT',url:'/api/listen-queue',headers,payload});
 try{
  const s=await db.source.create({data:{title:'Fictional source',feedUrl:'https://fixture.example/rss'}});
  const a=await db.article.create({data:{sourceId:s.id,title:'Article A',canonicalUrl:'https://fixture.example/a'}});
  const b=await db.article.create({data:{sourceId:s.id,title:'Article B',canonicalUrl:'https://fixture.example/b'}});
  await db.listenQueue.create({data:{userEmail:'other@example.test',articleIds:JSON.stringify([b.id])}});
  assert.equal((await app.inject({url:'/api/listen-queue'})).statusCode,401);
  assert.equal((await app.inject({url:'/api/listen-queue',headers:{'x-forwarded-email':'other@example.test'}})).statusCode,403);
  const initial=await get();assert.equal(initial.headers['cache-control'],'no-store');const {scope,revision,items}=initial.json();assert.equal(revision,0);assert.deepEqual(items,[]);
  assert.equal((await put({scope:'0'.repeat(64),expectedRevision:0,ids:[a.id]})).statusCode,403);
  assert.equal((await put({scope,expectedRevision:0,ids:[a.id,a.id]})).statusCode,400);
  assert.equal((await put({scope,expectedRevision:0,ids:Array.from({length:101},(_,i)=>i+1)})).statusCode,400);
  assert.equal((await put({scope,expectedRevision:0,ids:[a.id],userEmail:'other@example.test'})).statusCode,400);
  const first=await put({scope,expectedRevision:0,ids:[b.id,a.id]});assert.equal(first.statusCode,200);assert.equal(first.json().revision,1);
  assert.deepEqual(first.json().items.map((x:{id:number})=>x.id),[b.id,a.id]);
  assert.deepEqual(first.json().items[0],{id:b.id,title:'Article B',source:'Fictional source'});
  assert.equal((await put({scope,expectedRevision:0,ids:[b.id,a.id]})).json().revision,1,'idempotent retry');
  const conflict=await put({scope,expectedRevision:0,ids:[a.id]});assert.equal(conflict.statusCode,409);assert.deepEqual(conflict.json().items.map((x:{id:number})=>x.id),[b.id,a.id]);
  const reorder=await put({scope,expectedRevision:1,ids:[a.id,b.id]});assert.equal(reorder.json().revision,2);
  await db.article.delete({where:{id:a.id}});
  const unavailable=(await get()).json();assert.equal(unavailable.unavailable,1);assert.deepEqual(unavailable.items.map((x:{id:number})=>x.id),[b.id]);
  const clear=await put({scope,expectedRevision:2,ids:[]});assert.equal(clear.json().revision,3);assert.deepEqual(clear.json().items,[]);
  assert.equal((await db.listenQueue.findUniqueOrThrow({where:{userEmail:'other@example.test'}})).articleIds,JSON.stringify([b.id]));
 }finally{await app.close();await cleanup();}
});
