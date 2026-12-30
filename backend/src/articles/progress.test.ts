import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { installOwnerAuth } from '../owner-auth.js';
import { createTempDb } from '../test/temp-db.js';
import { articleProgressRoutes, RESUME_LIMIT } from './progress.js';

const temp=createTempDb();
const owner='reader@example.test',other='other@example.test';
const source=await temp.db.source.create({data:{title:'Fictional source',feedUrl:'https://example.test/rss'}});
const make=async()=>temp.db.article.create({data:{sourceId:source.id,title:'Fictional article',canonicalUrl:`https://example.test/${crypto.randomUUID()}`,status:'extracted',content:{create:{plainText:'Fictional article only.',wordCount:100}}}});
const article=await make();
const app=Fastify();installOwnerAuth(app,owner);await app.register(articleProgressRoutes,{db:temp.db});
after(async()=>{await app.close();await temp.cleanup();});
const headers={'x-forwarded-email':owner};
const url=`/api/articles/${article.id}/progress`;
const get=()=>app.inject({url,headers});
const put=(scope:string,expectedRevision:number,fraction:number,anchor:number|null=null,contentHash:string|null=null)=>app.inject({method:'PUT',url,headers,payload:{scope,expectedRevision,fraction,anchor,contentHash}});

test('owner-only scope and no-store on read and write',async()=>{
  assert.equal((await app.inject({url})).statusCode,401);
  assert.equal((await app.inject({url,headers:{'x-forwarded-email':other}})).statusCode,403);
  const initial=await get();assert.equal(initial.statusCode,200);assert.equal(initial.headers['cache-control'],'no-store');
  assert.equal(initial.json().progress,null);assert.match(initial.json().scope,/^[a-f0-9]{64}$/);
  assert.equal((await put('a'.repeat(64),0,.4)).statusCode,403);
});

test('updates use CAS, preserve explicit restart and never change read/star/note state',async()=>{
  await temp.db.userArticleState.create({data:{articleId:article.id,userEmail:owner,isRead:true,isStarred:true,notes:'Keep this note'}});
  const scope=(await get()).json().scope;
  const first=await put(scope,0,.4,42,'a'.repeat(64));assert.equal(first.statusCode,200);assert.equal(first.json().progress.revision,1);assert.equal(first.json().progress.anchor,42);
  const retry=await put(scope,0,.4,42,'a'.repeat(64));assert.equal(retry.statusCode,200);assert.equal(retry.json().progress.revision,1);
  const stale=await put(scope,0,.9);assert.equal(stale.statusCode,409);assert.equal(stale.json().progress.fraction,.4);
  const restart=await put(scope,1,0);assert.equal(restart.statusCode,200);assert.equal(restart.json().progress.revision,2);
  assert.equal((await put(scope,1,.8)).statusCode,409);assert.equal((await get()).json().progress.fraction,0);
  const state=await temp.db.userArticleState.findUniqueOrThrow({where:{articleId_userEmail:{articleId:article.id,userEmail:owner}}});assert.equal(state.isRead,true);assert.equal(state.isStarred,true);assert.equal(state.notes,'Keep this note');
});

test('concurrent saves cannot both win; retries do not regress',async()=>{
  const scope=(await get()).json().scope;const current=(await get()).json().progress;
  const results=await Promise.all([put(scope,current.revision,.25),put(scope,current.revision,.65)]);
  assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,409]);
  const accepted=results.find(r=>r.statusCode===200)!.json().progress;
  assert.equal((await get()).json().progress.fraction,accepted.fraction);
});

test('resume list is bounded, owner-scoped, and excludes reset/completed rows',async()=>{
  for(let i=0;i<12;i++){
    const a=await make();await temp.db.articleProgress.create({data:{articleId:a.id,userEmail:owner,fraction:.3,revision:1,updatedAt:new Date(Date.now()+i)}});
  }
  const a=await make(),b=await make(),c=await make();
  await temp.db.articleProgress.createMany({data:[{articleId:a.id,userEmail:other,fraction:.5,updatedAt:new Date()},{articleId:b.id,userEmail:owner,fraction:0,updatedAt:new Date()},{articleId:c.id,userEmail:owner,fraction:.99,updatedAt:new Date()}]});
  const r=await app.inject({url:'/api/reading-progress',headers});assert.equal(r.statusCode,200);assert.equal(r.json().items.length,RESUME_LIMIT);
  assert.ok(r.json().items.every((x:{id:number;fraction:number})=>x.id!==a.id&&x.id!==b.id&&x.id!==c.id&&x.fraction>.03&&x.fraction<.97));
  assert.ok(!('plainText' in r.json().items[0]));
  assert.equal((await app.inject({url:'/api/reading-progress'})).statusCode,401);
});

test('malformed, mismatched anchors and unreadable ids do not write',async()=>{
  const scope=(await get()).json().scope;const rev=(await get()).json().progress.revision;
  assert.equal((await put(scope,rev,1.3)).statusCode,400);
  assert.equal((await put(scope,rev,.4,10,null)).statusCode,400);
  const result=await app.inject({method:'PUT',url:'/api/articles/9999999/progress',headers,payload:{scope,expectedRevision:0,fraction:.5,anchor:null,contentHash:null}});
  assert.equal(result.statusCode,404);
  assert.equal((await get()).json().progress.revision,rev);
});

test('two authorized synthetic owners cannot read or overwrite each other’s progress',async()=>{
  const testApp=Fastify();testApp.decorateRequest('userEmail','');testApp.decorateRequest('isAdmin',true);
  testApp.addHook('onRequest',async request=>{request.userEmail=String(request.headers['x-test-owner']??'');});
  await testApp.register(articleProgressRoutes,{db:temp.db});
  const two={'x-test-owner':other},one={'x-test-owner':owner};
  const a=await make(),path=`/api/articles/${a.id}/progress`;
  const scope1=(await testApp.inject({url:path,headers:one})).json().scope,scope2=(await testApp.inject({url:path,headers:two})).json().scope;
  await testApp.inject({method:'PUT',url:path,headers:one,payload:{scope:scope1,expectedRevision:0,fraction:.8,anchor:null,contentHash:null}});
  assert.equal((await testApp.inject({url:path,headers:two})).json().progress,null);
  assert.equal((await testApp.inject({method:'PUT',url:path,headers:two,payload:{scope:scope1,expectedRevision:1,fraction:.1,anchor:null,contentHash:null}})).statusCode,403);
  await testApp.inject({method:'PUT',url:path,headers:two,payload:{scope:scope2,expectedRevision:0,fraction:.1,anchor:null,contentHash:null}});
  assert.equal((await testApp.inject({url:path,headers:one})).json().progress.fraction,.8);
  assert.equal((await testApp.inject({url:path,headers:two})).json().progress.fraction,.1);
  await testApp.close();
});
