import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {installOwnerAuth} from '../owner-auth.js';
import {learningRoutes} from './routes.js';
import {PATHS} from './catalog.js';
const owner='owner@example.test',other='other@example.test';
const head=(email:string)=>({'x-forwarded-email':email});
const step='/api/learning-paths/karpathy-ai-engineering/micrograd';
test('catalog presents seven original resources in the intended order, without executable tasks',()=>{
 const p=PATHS[0];assert.equal(p.steps.length,7);
 assert.deepEqual(p.steps.map(s=>s.id),['micrograd','zero-to-hero','minbpe','nanogpt','llmc','nanochat','autoresearch']);
 for(const s of p.steps){assert.ok(s.goal&&s.exercise);assert.ok(s.resources.every(r=>{const u=new URL(r.url);return u.protocol==='https:'&&['github.com','www.youtube.com'].includes(u.hostname)&&!u.username&&!u.password}));}
});
test('additive migration preserves existing saved state and is idempotent',async()=>{
 const f=createTempDb(),db=f.db;
 try{
  const source=await db.source.create({data:{title:'Existing',feedUrl:'https://example.test/feed'}});
  const article=await db.article.create({data:{sourceId:source.id,title:'Preserve',canonicalUrl:'https://example.test/article'}});
  await db.userArticleState.create({data:{articleId:article.id,userEmail:owner,isStarred:true,notes:'Existing synthetic note'}});
  // Rehearse old schema: only drop the newly introduced empty table from a disposable fixture.
  await db.$executeRawUnsafe('DROP TABLE learning_progress');
  const b=fileURLToPath(new URL('../..',import.meta.url));
  const dir=f.url.startsWith('postgresql:')?'postgres':'manual';
  for(let i=0;i<2;i++)execFileSync(b+'/node_modules/.bin/prisma',['db','execute','--url',f.url,'--file',b+'/prisma/'+dir+'/2027-01-18-learning-progress.sql'],{cwd:b,stdio:'pipe'});
  assert.equal(await db.learningProgress.count(),0);assert.equal(await db.userArticleState.count({where:{articleId:article.id,isStarred:true,notes:'Existing synthetic note'}}),1);
  if(dir==='postgres'){
   await db.$executeRawUnsafe('DROP TABLE learning_progress');
   await db.$executeRawUnsafe('CREATE TABLE learning_progress (wrong integer)');
   assert.throws(()=>execFileSync(b+'/node_modules/.bin/prisma',['db','execute','--url',f.url,'--file',b+'/prisma/postgres/2027-01-18-learning-progress.sql'],{cwd:b,stdio:'pipe'}));
   assert.equal(await db.userArticleState.count({where:{articleId:article.id,isStarred:true,notes:'Existing synthetic note'}}),1);
  }
 }finally{await f.cleanup()}
});
test('private learning progress and notes are revision-safe, owner-isolated, idempotent and no-store',async()=>{
 const f=createTempDb(),db=f.db,app=Fastify(),otherApp=Fastify();
 installOwnerAuth(app,owner);installOwnerAuth(otherApp,other);
 await app.register(learningRoutes,{db});await otherApp.register(learningRoutes,{db});
 try{
  assert.equal((await app.inject('/api/learning-paths')).statusCode,401);
  assert.equal((await app.inject({url:'/api/learning-paths',headers:head(other)})).statusCode,403);
  const initial=await app.inject({url:'/api/learning-paths',headers:head(owner)});assert.equal(initial.statusCode,200);assert.equal(initial.headers['cache-control'],'no-store');
  const data=initial.json(),scope=data.scope;assert.equal(data.paths[0].steps[0].progress.revision,0);
  const payload={scope,expectedRevision:0,status:'in_progress',notes:'Synthetic private note'};
  const put=(body:object,url=step)=>app.inject({url,method:'PUT',headers:head(owner),payload:body});
  assert.equal((await put({...payload,userEmail:other})).statusCode,400);
  assert.equal((await put({...payload,notes:'x\0y'})).statusCode,400);
  assert.equal((await put(payload,'/api/learning-paths/karpathy-ai-engineering/unknown')).statusCode,404);
  assert.equal((await put({...payload,scope:'a'.repeat(64)})).statusCode,403);
  const created=await put(payload);assert.equal(created.statusCode,200);assert.equal(created.json().progress.revision,1);assert.equal(created.headers['cache-control'],'no-store');
  const repeated=await put(payload);assert.equal(repeated.statusCode,200);assert.equal(repeated.json().progress.revision,1);
  const otherData=(await otherApp.inject({url:'/api/learning-paths',headers:head(other)})).json();assert.equal(otherData.paths[0].steps[0].progress.notes,'');assert.notEqual(otherData.scope,scope);
  const forbidden=await otherApp.inject({url:step,method:'PUT',headers:head(other),payload:{...payload,expectedRevision:1}});assert.equal(forbidden.statusCode,403);
  const [a,b]=await Promise.all([put({...payload,expectedRevision:1,status:'completed',notes:'Device A'}),put({...payload,expectedRevision:1,status:'in_progress',notes:'Device B'})]);
  assert.deepEqual([a.statusCode,b.statusCode].sort(),[200,409]);const accepted=[a,b].find(x=>x.statusCode===200)!.json().progress,conflict=[a,b].find(x=>x.statusCode===409)!.json().progress;
  assert.equal(accepted.revision,2);assert.deepEqual(conflict,accepted);
  const refreshed=(await app.inject({url:'/api/learning-paths',headers:head(owner)})).json();assert.deepEqual(refreshed.paths[0].steps[0].progress,accepted);
  assert.equal(await db.learningProgress.count(),1);
 }finally{await app.close();await otherApp.close();await f.cleanup()}
});
