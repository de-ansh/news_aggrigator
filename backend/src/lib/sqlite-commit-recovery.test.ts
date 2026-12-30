import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {classifyUnclassifiedArticles} from '../articles/language.js';
import {muteRoutes} from '../articles/mutes.js';
import {installOwnerAuth} from '../owner-auth.js';
import {sqliteWrite} from './sqlite-write.js';
import type {Prisma} from '@prisma/client';

const run=promisify(execFile);
const english='This fictional engineering article describes how a service processes a request. The database keeps a verified record of the request and the user can resume their reading from the previous position. We can safely repeat a task when the system fails.';

async function heldExternalReader(url:string) {
  // Keep a genuine rollback-journal SHARED lock beyond Prisma's 5s busy
  // timeout. All fixtures are invented. The child reads a count, no row data.
  const child=spawn('python3',['-u','-c',`
import pathlib,sqlite3,sys,time
c=sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True,timeout=1)
c.execute('BEGIN')
c.execute('select count(*) from articles').fetchone()
print('ready',flush=True)
time.sleep(8)
c.rollback()
c.close()
`,url.slice(5)],{stdio:['ignore','pipe','pipe']});
  const exited=once(child,'exit');
  const ready=await Promise.race([once(child.stdout,'data').then(([buf])=>buf.toString()),exited.then(()=> '')]);
  assert.equal(ready.trim(),'ready');
  return {
    wait:async()=>{const [code]=await exited;assert.equal(code,0);},
    close:async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();await exited;},
  };
}

async function externalProbe(url:string) {
  const {stdout}=await run('python3',['-c',`
import json,pathlib,sqlite3,sys
try:
  c=sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True,timeout=.5)
  mode=c.execute('PRAGMA journal_mode').fetchone()[0]
  count=c.execute("SELECT count(*) FROM articles WHERE language='eng'").fetchone()[0]
  c.close()
  print(json.dumps({'mode':mode,'eng':count,'locked':False}))
except sqlite3.OperationalError as e:
  if str(e)!='database is locked':raise
  print(json.dumps({'locked':True}))
`,url.slice(5)],{timeout:5000});
  return JSON.parse(stdout) as {locked:boolean;mode?:string;eng?:number};
}

async function verifyExternalOnlineBackup(url:string) {
  const dir=await mkdtemp(join(tmpdir(),'reader-commit-check-'));
  try{
   await run('python3',['-c',`
import pathlib,sqlite3,sys
source=sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True,timeout=1)
dest=sqlite3.connect(sys.argv[2])
source.backup(dest,pages=32,sleep=.01)
assert dest.execute('PRAGMA quick_check').fetchall()==[('ok',)]
assert dest.execute('PRAGMA foreign_key_check').fetchall()==[]
source.close();dest.close()
`,url.slice(5),join(dir,'verified.db')],{timeout:15000});
  }finally{await rm(dir,{recursive:true,force:true})}
}

test('red control: a failed Prisma array COMMIT may retain uncommitted rows and PENDING lock until disconnect',async()=>{
 const {db,url,cleanup}=createTempDb();
 let hold:Awaited<ReturnType<typeof heldExternalReader>>|undefined;
 try{
  const source=await db.source.create({data:{title:'Fictional',feedUrl:'fixture:array'}});
  await db.article.createMany({data:Array.from({length:50},(_,i)=>({sourceId:source.id,title:'Fictional',canonicalUrl:'https://example.test/'+i,guid:'array-'+i}))});
  hold=await heldExternalReader(url);
  await assert.rejects(db.$transaction(Array.from({length:50},(_,i)=>db.article.updateMany({where:{guid:'array-'+i},data:{language:'eng'}}))),
    (e:unknown)=>(e as {code:string}).code==='P1008');
  await hold.wait();
  const outside=await externalProbe(url);
  if(outside.locked){
   // Reproduces the existing engine flaw. These values are not committed.
   assert.equal(await db.article.count({where:{language:'eng'}}),50);
   console.log('Red control reproduced: pending lock and uncommitted same-client rows after reader released');
  }else{
   // A future engine may correctly roll back this failure; never require it
   // to keep the bug. The safe-path regressions below are mandatory either way.
   assert.equal(outside.eng,0);
   assert.equal(await db.article.count({where:{language:'eng'}}),0);
  }
  await db.$disconnect();
  assert.deepEqual(await externalProbe(url),{mode:'delete',eng:0,locked:false});
  await verifyExternalOnlineBackup(url);
 }finally{await hold?.close();await cleanup();}
});

test('standalone language classification fails cleanly on held reader, then resumes only null rows and can back up',async()=>{
 const {db,url,cleanup}=createTempDb();
 let hold:Awaited<ReturnType<typeof heldExternalReader>>|undefined;
 try{
  const source=await db.source.create({data:{title:'Fictional',feedUrl:'fixture:language'}});
  const own=await db.source.create({data:{title:'Manual',feedUrl:'manual:fixture',type:'manual'}});
  const create=(id:string,title:string,body:string,sourceId=source.id,language:string|null=null)=>db.article.create({data:{sourceId,title,canonicalUrl:'https://example.test/'+id,guid:id,status:'extracted',language,content:{create:{plainText:body,cleanHtml:'<p>fictional</p>'}}}});
  const eng=await create('eng','A fictional technical article',english);
  const other=await create('other','مقال عن البرمجة','مقدمة حول بناء البرامج الحديثة وتطوير البرامج بشكل آمن');
  const und=await create('und','LLM SQL API','const result = await fetch(url)');
  const fixed=await create('fixed','Already classified',english,source.id,'other');
  const manual=await create('manual','Private manual fixture',english,own.id);
  hold=await heldExternalReader(url);
  await assert.rejects(classifyUnclassifiedArticles(db),(e:unknown)=>{
    const err=e as {code:string;meta?:{code?:string}};return err.code==='P2010' && String(err.meta?.code)==='5';
  });
  await hold.wait();
  assert.deepEqual(await externalProbe(url),{mode:'delete',eng:0,locked:false});
  assert.equal((await db.article.findUniqueOrThrow({where:{id:eng.id}})).language,null);
  assert.equal(await classifyUnclassifiedArticles(db),3);
  const row=async(id:number)=>(await db.article.findUniqueOrThrow({where:{id}})).language;
  assert.equal(await row(eng.id),'eng');
  assert.equal(await row(other.id),'other');
  assert.equal(await row(und.id),'und');
  assert.equal(await row(fixed.id),'other');
  assert.equal(await row(manual.id),null);
  assert.deepEqual(await externalProbe(url),{mode:'delete',eng:1,locked:false});
  await verifyExternalOnlineBackup(url);
 }finally{await hold?.close();await cleanup()}
});

test('atomic owner read-all rolls back failed COMMIT, releases lock, and preserves concurrent owner edits on retry',async()=>{
 const {db,url,cleanup}=createTempDb();
 const app=Fastify();
 const owner='owner@example.test';
 const other='other@example.test';
 const headers={'x-forwarded-email':owner};
 let hold:Awaited<ReturnType<typeof heldExternalReader>>|undefined;
 try{
  installOwnerAuth(app,owner);await app.register(muteRoutes,{db});
  const source=await db.source.create({data:{title:'Fictional source',feedUrl:'fixture:read-all'}});
  const a=await db.article.create({data:{sourceId:source.id,title:'One fictional article',canonicalUrl:'https://example.test/a',status:'extracted',language:'eng'}});
  const b=await db.article.create({data:{sourceId:source.id,title:'Two fictional article',canonicalUrl:'https://example.test/b',status:'extracted',language:'eng'}});
  const own=await db.userArticleState.create({data:{articleId:a.id,userEmail:owner,isStarred:true,notes:'Preserve fictional note'}});
  const another=await db.userArticleState.create({data:{articleId:b.id,userEmail:other,isRead:false,notes:'Other fictional account'}});
  const post=()=>app.inject({method:'POST',url:'/api/articles/read-all',headers,payload:{before:new Date().toISOString()}});
  hold=await heldExternalReader(url);
  const failed=await post();assert.equal(failed.statusCode,500);
  await hold.wait();
  assert.deepEqual(await externalProbe(url),{mode:'delete',eng:2,locked:false});
  assert.equal((await db.userArticleState.findUniqueOrThrow({where:{id:own.id}})).isRead,false);
  assert.equal(await db.userArticleState.count({where:{articleId:b.id,userEmail:owner}}),0);
  const [retry]=await Promise.all([post(),db.userArticleState.update({where:{id:own.id},data:{notes:'Concurrent fictional edit'}})]);
  assert.equal(retry.statusCode,200);assert.deepEqual(retry.json(),{marked:2});
  const updated=await db.userArticleState.findUniqueOrThrow({where:{id:own.id}});
  assert.equal(updated.isRead,true);assert.equal(updated.isStarred,true);assert.equal(updated.notes,'Concurrent fictional edit');
  assert.equal((await db.userArticleState.findUniqueOrThrow({where:{articleId_userEmail:{articleId:b.id,userEmail:owner}}})).isRead,true);
  const unchanged=await db.userArticleState.findUniqueOrThrow({where:{id:another.id}});
  assert.equal(unchanged.isRead,false);assert.equal(unchanged.notes,'Other fictional account');
  assert.equal((await app.inject({method:'POST',url:'/api/articles/read-all',headers:{'x-forwarded-email':other},payload:{before:new Date().toISOString()}})).statusCode,403);
  await verifyExternalOnlineBackup(url);
 }finally{await hold?.close();await app.close();await cleanup()}
});


const unsafeOperations: Array<[string, (tx:Prisma.TransactionClient,articleId:number,sourceId:number)=>Promise<unknown>, number, number]> = [
 ['updateMany',(tx,id)=>tx.article.updateMany({where:{id},data:{language:'eng'}}),1,1],
 ['createMany',(tx,_id,sourceId)=>tx.article.createMany({data:[{sourceId,title:'Fictional new',canonicalUrl:'https://example.test/new'}]}),2,0],
 ['upsert',(tx,id,sourceId)=>tx.article.upsert({where:{id},create:{sourceId,title:'Fictional',canonicalUrl:'https://example.test/upsert'},update:{language:'eng'}}),1,1],
 ['nested create',(tx,_id,sourceId)=>tx.article.create({data:{sourceId,title:'Fictional nested',canonicalUrl:'https://example.test/nested',content:{create:{plainText:'Fictional prose'}}}}),2,0],
];

test('all proven unsafe implicit mutation classes release lock with scoped interactive write helper',async t=>{
 // Independent fixture DBs allow a bounded parallel held-reader rehearsal.
 await Promise.all(unsafeOperations.map(([name,action,count,eng])=>t.test(name,async()=>{
  const {db,url,cleanup}=createTempDb();
  let hold:Awaited<ReturnType<typeof heldExternalReader>>|undefined;
  try{
   const source=await db.source.create({data:{title:'Fictional',feedUrl:'fixture:'+name}});
   const article=await db.article.create({data:{sourceId:source.id,title:'Fictional',canonicalUrl:'https://example.test/original'}});
   hold=await heldExternalReader(url);
   await assert.rejects(sqliteWrite(db,tx=>action(tx,article.id,source.id)),(e:unknown)=>(e as {code:string}).code==='P1008');
   await hold.wait();
   assert.deepEqual(await externalProbe(url),{mode:'delete',eng:0,locked:false});
   assert.equal(await db.article.count(),1);
   assert.equal(await db.articleContent.count(),0);
   assert.equal((await db.article.findUniqueOrThrow({where:{id:article.id}})).language,null);
   await sqliteWrite(db,tx=>action(tx,article.id,source.id));
   assert.equal(await db.article.count(),count);
   assert.deepEqual(await externalProbe(url),{mode:'delete',eng,locked:false});
   assert.equal(await db.articleContent.count(),name==='nested create'?1:0);
   await verifyExternalOnlineBackup(url);
  }finally{await hold?.close();await cleanup()}
 })));
});
