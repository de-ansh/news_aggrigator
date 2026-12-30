import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { MaintenanceQueue } from './maintenance.js';
import { readerDatabaseUrl } from './prisma.js';
import { createTempDb } from '../test/temp-db.js';
import { classifyUnclassifiedArticles } from '../articles/language.js';
import { FeedRefreshCoordinator } from '../services/feed-service.js';
import {setTimeout as sleep} from 'node:timers/promises';
import Fastify from 'fastify';
import {installOwnerAuth} from '../owner-auth.js';
import {sourceHealthRoutes} from '../sources/health.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {performance} from 'node:perf_hooks';

test('simultaneous cron/startup ticks coalesce, execute in order and recover after errors',async()=>{
 const queue=new MaintenanceQueue();
 const order:string[]=[];
 let open!:()=>void;
 const paused=new Promise<void>(resolve=>{open=resolve;});
 const feed=queue.schedule('feed',async()=>{order.push('feed start'); await paused;order.push('feed end');});
 const extract=queue.schedule('extract',async()=>{order.push('extract');throw new Error('synthetic error');});
 const language=queue.schedule('language',async()=>{order.push('language');});
 const rejected=assert.rejects(extract,/synthetic error/);
 assert.equal(await queue.schedule('feed',async()=>{assert.fail('duplicate fetch');}),false);
 assert.equal(await queue.schedule('extract',async()=>{assert.fail('duplicate extract');}),false);
 assert.equal(await queue.schedule('language',async()=>{assert.fail('duplicate language');}),false);
 assert.equal(queue.tryAcquire(),undefined);
 assert.deepEqual(order,['feed start']);
 open();assert.equal(await feed,true);await rejected;assert.equal(await language,true);
 assert.deepEqual(order,['feed start','feed end','extract','language']);
 assert.equal(await queue.schedule('feed',async()=>{}),true);
});

test('manual admission refuses other maintenance and unlock hands off to queued jobs',async()=>{
 const queue=new MaintenanceQueue();const order:string[]=[];
 const release=queue.tryAcquire();assert.ok(release);
 const pending=queue.schedule('extract',async()=>{order.push('extract');});
 assert.equal(queue.tryAcquire(),undefined);
 release();release();assert.equal(await pending,true);
 assert.deepEqual(order,['extract']);
 const after=queue.tryAcquire();assert.ok(after);after();
});

test('database URL preserves fixture location and options, forcing a single application connection',()=>{
 assert.equal(readerDatabaseUrl('file:/tmp/fixture.db?connection_limit=8&socket_timeout=5'),'file:/tmp/fixture.db?connection_limit=1&socket_timeout=5');
 assert.equal(readerDatabaseUrl('file:../data/reader.db'),'file:../data/reader.db?connection_limit=1');
});

test('actual SQLite scheduled writes, manual feed admission, owner requests and rollback remain consistent',async()=>{
 const {db:seed,url,cleanup}=createTempDb();
 const db=new PrismaClient({datasourceUrl:readerDatabaseUrl(url)});
 const queue=new MaintenanceQueue();
 const body='This fictional technical article describes a queue that serializes work. The application saves the reading position and keeps its committed state when a request is cancelled. The next request resumes the work safely and independently.';
 try{
  const source=await seed.source.create({data:{title:'Synthetic',feedUrl:'https://example.test/feed'}});
  const article=await seed.article.create({data:{sourceId:source.id,title:'A fictional queue',canonicalUrl:'https://example.test/article',status:'extracted',content:{create:{plainText:body,cleanHtml:'<p>Fictional prose.</p>'}}}});
  const state=await seed.userArticleState.create({data:{articleId:article.id,userEmail:'owner@example.test',isStarred:true,notes:'Preserve this synthetic note'}});
  const fixtureFeed=new FeedRefreshCoordinator(db,async()=>[],()=>new Date(),queue);
  let release!:()=>void;const barrier=new Promise<void>(resolve=>{release=resolve;});
  const feed=queue.schedule('feed',async()=>{await db.source.update({where:{id:source.id},data:{lastFetchOutcome:'success'}});await barrier;});
  const classify=queue.schedule('language',async()=>{assert.equal(await classifyUnclassifiedArticles(db),1);});
  const extraction=queue.schedule('extract',async()=>{await db.$transaction(async tx=>{await tx.articleContent.update({where:{articleId:article.id},data:{wordCount:39}});});});
  assert.equal((await fixtureFeed.enqueue(source.id)).kind,'busy');
  const ownerOps=Array.from({length:25},(_,i)=>i%2===0
    ?db.userArticleState.update({where:{id:state.id},data:{isRead:true}})
    :db.article.findUniqueOrThrow({where:{id:article.id}}));
  await Promise.all(ownerOps);
  release();await Promise.all([feed,classify,extraction]);
  await assert.rejects(db.$transaction(async tx=>{await tx.userArticleState.update({where:{id:state.id},data:{notes:'Do not commit'}});throw new Error('synthetic rollback');}),/synthetic rollback/);
  assert.equal((await db.userArticleState.findUniqueOrThrow({where:{id:state.id}})).notes,'Preserve this synthetic note');
  assert.equal((await db.userArticleState.findUniqueOrThrow({where:{id:state.id}})).isRead,true);
  assert.equal((await db.userArticleState.findUniqueOrThrow({where:{id:state.id}})).isStarred,true);
  assert.equal((await db.article.findUniqueOrThrow({where:{id:article.id}})).language,'eng');
  assert.equal((await db.articleContent.findUniqueOrThrow({where:{articleId:article.id}})).wordCount,39);
  assert.deepEqual(await db.$queryRawUnsafe('PRAGMA quick_check'),[{quick_check:'ok'}]);
  assert.deepEqual(await db.$queryRawUnsafe('PRAGMA journal_mode'),[{journal_mode:'delete'}]);
  assert.equal((await fixtureFeed.enqueue(source.id)).kind,'accepted');
  for(let i=0;i<100&&fixtureFeed.status().busy;i++) await sleep(10);
  assert.equal(fixtureFeed.status().busy,false);
 }finally{await db.$disconnect();await cleanup();}
});

test('owner API and online backup remain available during a synthetic feed refresh; queued jobs are not starved',async()=>{
 const {db, url, cleanup}=createTempDb();
 const queue=new MaintenanceQueue();
 const app=Fastify();
 const scratch=await mkdtemp(join(tmpdir(),'reader-lock-backup-'));
 const owner={'x-forwarded-email':'owner@example.test'};
 const slots:string[]=[];
 try {
  for(let i=0;i<8;i++)await db.source.create({data:{title:'Fictional feed '+i,feedUrl:'https://example.test/feed-'+i}});
  let first!:()=>void;const begin=new Promise<void>(resolve=>{first=resolve;});
  const coordinator=new FeedRefreshCoordinator(db,async(source)=>{
    first();
    await sleep(20);
    return Array.from({length:20},(_,i)=>({guid:'fixture-'+source.id+'-'+i,title:'Fictional engineering story '+i,publishedAt:new Date(0).toISOString(),url:'https://example.test/article/'+source.id+'/'+i}));
  },()=>new Date(),queue);
  installOwnerAuth(app,'owner@example.test');await app.register(sourceHealthRoutes,{db,refresh:coordinator});
  const feed=queue.schedule('feed',async()=>{const result=await coordinator.all();assert.equal(result.failed,0);assert.equal(result.added,160);slots.push('feed');});
  await begin;
  const extract=queue.schedule('extract',async()=>{assert.equal(await db.article.count(),160);slots.push('extract');});
  const language=queue.schedule('language',async()=>{slots.push('language');});
  const backup=promisify(execFile)('python3',['-c',`
import pathlib,sqlite3,sys
src=pathlib.Path(sys.argv[1])
with sqlite3.connect(src.as_uri()+'?mode=ro',uri=True,timeout=2) as source, sqlite3.connect(sys.argv[2]) as target:
 source.backup(target,pages=16,sleep=.02)
 assert target.execute('PRAGMA quick_check').fetchall()==[('ok',)]
 assert target.execute('PRAGMA foreign_key_check').fetchall()==[]
`,url.slice(5),join(scratch,'backup.db')],{timeout:15000});
  const latencies:number[]=[];
  for(let i=0;i<25;i++){
   const start=performance.now(); const result=await app.inject({url:'/api/sources',headers:owner});
   assert.equal(result.statusCode,200); assert.equal(result.headers['cache-control'],'no-store'); latencies.push(performance.now()-start);
   await sleep(5);
  }
  assert.ok(Math.max(...latencies)<2000,'owner reads must complete well inside the connection wait budget');
  assert.equal((await app.inject({url:'/api/sources'})).statusCode,401);
  assert.equal((await app.inject({url:'/api/sources',headers:{'x-forwarded-email':'other@example.test'}})).statusCode,403);
  await Promise.all([feed,extract,language,backup]);
  assert.deepEqual(slots,['feed','extract','language']);
  assert.deepEqual(await db.$queryRawUnsafe('PRAGMA quick_check'),[{quick_check:'ok'}]);
  assert.equal(await db.article.count(),160);
  console.log('Synthetic 160-article refresh: 25 owner requests (max ms)',Math.round(Math.max(...latencies)));
 } finally {await app.close();await cleanup();await rm(scratch,{recursive:true,force:true})}
});
