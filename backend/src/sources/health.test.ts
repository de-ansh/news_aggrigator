import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {installOwnerAuth} from '../owner-auth.js';
import {sourceHealthRoutes} from './health.js';
import {FeedRefreshCoordinator,feedEntries,feedFailure} from '../services/feed-service.js';
const owner={'x-forwarded-email':'owner@example.test'};
const until=async(check:()=>boolean)=>{for(let n=0;n<200;n++){if(check())return;await new Promise(r=>setTimeout(r,10));}throw Error('Refresh did not finish');};
test('owner-only health is read-only; refresh targets one source, records outcomes, preserves data and rejects overlap',async()=>{
 const {db,cleanup}=createTempDb(),app=Fastify();
 let now=Date.parse('2026-12-30T00:00:00Z');
 const previous=new Date(now-3600000);
 const a=await db.source.create({data:{title:'A',feedUrl:'https://a.example/rss',lastFetchedAt:previous}});
 const b=await db.source.create({data:{title:'B',feedUrl:'https://b.example/rss'}});
 const manual=await db.source.create({data:{title:'Imports',feedUrl:'manual:fixture',type:'manual'}});
 const called:number[]=[];let finish:()=>void=()=>{};let slow=true,fail=false;
 const read:typeof feedEntries=async source=>{
  called.push(source.id);
  if(slow)await new Promise<void>(r=>{finish=r});
  if(fail)throw Error('Secret https://example.test/?token=NEVER_STORE');
  return [{guid:'entry-'+source.id,title:'A fictional engineering post',url:'https://publisher.example/article',publishedAt:new Date(now).toISOString()}];
 };
 const refresh=new FeedRefreshCoordinator(db,read,()=>new Date(now));
 installOwnerAuth(app,'owner@example.test');await app.register(sourceHealthRoutes,{db,refresh,now:()=>now});
 const post=(id:number,payload:object={})=>app.inject({method:'POST',url:`/api/sources/${id}/refresh`,headers:owner,payload});
 const list=async()=>{const r=await app.inject({url:'/api/sources',headers:owner});assert.equal(r.headers['cache-control'],'no-store');return r.json() as Array<{id:number;lastFetchOutcome:string;lastFetchedAt:string;refreshing:boolean;refreshBusy:boolean;lastFetchFailure:string;lastAddedCount:number}>;};
 try{
  assert.equal((await app.inject({url:'/api/sources'})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:`/api/sources/${a.id}/refresh`,headers:{'x-forwarded-email':'other@example.test'},payload:{}})).statusCode,403);
  assert.equal((await list()).find(x=>x.id===a.id)?.lastFetchedAt,previous.toISOString());
  const historical=await app.inject({url:'/api/sources/check',headers:owner});assert.equal(historical.statusCode,200);assert.equal(historical.json().mode,'last-recorded');assert.equal(called.length,0);
  assert.equal((await post(manual.id)).statusCode,400);assert.equal((await post(999999)).statusCode,404);assert.equal((await post(0)).statusCode,400);
  assert.equal((await post(a.id,{url:'http://127.0.0.1/'})).statusCode,400);assert.equal(called.length,0);
  assert.equal((await post(a.id)).statusCode,202);await until(()=>called.length===1);
  assert.equal((await list()).find(x=>x.id===a.id)?.refreshing,true);
  assert.equal((await post(b.id)).statusCode,409);
  const skipped=await refresh.all();assert.equal(skipped.added,0);assert.deepEqual([...called],[a.id]);
  finish();await until(()=>!refresh.status().busy);
  const done=(await list()).find(x=>x.id===a.id)!;
  assert.equal(done.lastFetchOutcome,'success');assert.equal(done.lastAddedCount,1);assert.equal(done.lastFetchedAt,new Date(now).toISOString());
  assert.equal((await post(a.id)).statusCode,429);assert.equal(await db.article.count(),1);
  const article=await db.article.findFirstOrThrow();
  await db.userArticleState.create({data:{articleId:article.id,userEmail:'owner@example.test',isRead:true,isStarred:true,notes:'Keep this'}});
  now+=61000;slow=false;fail=true;assert.equal((await post(a.id)).statusCode,202);await until(()=>!refresh.status().busy);
  const failed=(await list()).find(x=>x.id===a.id)!;
  assert.equal(failed.lastFetchOutcome,'failure');assert.equal(failed.lastFetchedAt,done.lastFetchedAt);assert.equal(failed.lastFetchFailure,'Could not read or save this feed.');
  const check=await app.inject({url:'/api/sources/check',headers:owner});assert.equal(check.json().failed,1);assert.ok(!check.body.includes('NEVER_STORE'));
  assert.equal((await db.userArticleState.findFirstOrThrow()).notes,'Keep this');
  now+=61000;fail=false;assert.equal((await post(a.id)).statusCode,202);await until(()=>!refresh.status().busy);
  assert.equal((await list()).find(x=>x.id===a.id)?.lastAddedCount,0);assert.equal((await list()).find(x=>x.id===a.id)?.lastFetchFailure,null);assert.equal(await db.article.count(),1);
  const full=await refresh.all();assert.equal(full.added,1);assert.equal(full.failed,0);assert.equal(await db.article.count(),2);assert.ok(!called.includes(manual.id));
 }finally{finish();await until(()=>!refresh.status().busy);await app.close();await cleanup();}
});
test('legacy unsafe stored publisher address is blocked by the real safe fetch path',async()=>{
 const {db,cleanup}=createTempDb();
 try{
  const s=await db.source.create({data:{title:'Legacy address',feedUrl:'http://127.0.0.1:4000/healthz'}});
  const refresh=new FeedRefreshCoordinator(db);
  assert.equal((await refresh.enqueue(s.id)).kind,'accepted');await until(()=>!refresh.status().busy);
  const result=await db.source.findUniqueOrThrow({where:{id:s.id}});
  assert.equal(result.lastFetchOutcome,'failure');assert.match(result.lastFetchFailure??'',/blocked by safety checks/);assert.equal(result.lastFetchedAt,null);assert.equal(await db.article.count(),0);
  assert.equal(feedFailure(Error('Feed: HTTP 429')),'Publisher rate limited the request (HTTP 429).');
  assert.equal(feedFailure(Error('Feed: HTTP 403 https://example.test/?token=secret')),'Could not read or save this feed.');
 }finally{await cleanup();}
});
