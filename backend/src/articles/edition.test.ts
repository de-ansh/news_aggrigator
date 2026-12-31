import {test, after, before} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {installOwnerAuth} from '../owner-auth.js';
import {curateEdition,editionRoutes,EDITION_WINDOW,PER_LANE,PER_SOURCE} from './edition.js';
import {DAY,type InboxArticle} from './inbox.js';
const now=Date.now();
const make=(id:number,title:string,sourceId=id,extra:Partial<InboxArticle>={}):InboxArticle=>({id,title,sourceId,source:`Synthetic ${sourceId}`,url:`https://example.org/${id}`,published:new Date(now-1000).toISOString(),read:false,saved:false,full:true,words:600,...extra});

test('technical relevance, four lanes, source diversity and a maximum of twelve picks',()=>{
  const rows:InboxArticle[]=[];
  for(let i=0;i<20;i++)rows.push(make(i+1,`Agent architecture MCP tool calling variant ${i}`,1));
  for(let i=0;i<6;i++){
    rows.push(make(101+i,`LLM evaluation guardrails scenario ${i}`,101+i));
    rows.push(make(201+i,`Vector search embeddings rescoring experiment ${i}`,201+i));
    rows.push(make(301+i,`Database query optimization design ${i}`,301+i));
    rows.push(make(401+i,`Kubernetes incident observability scenario ${i}`,401+i));
  }
  rows.push(make(500,'The best things to do this weekend'),make(501,'AI and the future of entertainment'),make(502,'Training for a marathon'),make(503,'A travel agent recommends Italy'));
  const out=curateEdition(rows,now);
  assert.equal(out.count,4*PER_LANE);assert.equal(out.sections.length,4);
  assert.ok(out.sections.every(s=>s.stories.length<=PER_LANE));
  const picks=out.sections.flatMap(s=>s.stories);
  assert.ok(picks.filter(p=>p.source==='Synthetic 1').length<=PER_SOURCE);
  assert.equal(new Set(picks.map(p=>p.id)).size,picks.length);
  assert.ok(!picks.some(p=>p.id>=500));
  assert.ok(picks.every(p=>p.reasons.length&&!(('url')in p)));
  assert.deepEqual(curateEdition(rows,now),out);
});
test('de-duplicates links and close titles conservatively, never adds read, future or stale articles',()=>{
  const title='How to build resilient distributed systems at global scale';
  const out=curateEdition([
    make(1,title,1,{url:'https://example.org/shared?utm_source=one'}),make(2,title,2,{url:'https://example.org/shared'}),make(3,title,3),
    make(4,'Kubernetes incident recovery',4,{read:true}),make(5,'Agent workflows',5,{published:new Date(now+1_000).toISOString()}),make(6,'Database replication',6,{published:new Date(now-3*DAY).toISOString()}),make(7,'Vector search retrieval at production scale 2026'),make(8,'Vector search retrieval at production scale 2027'),
  ],now);
  const ids=out.sections.flatMap(s=>s.stories.map(a=>a.id));
  assert.equal(ids.filter(id=>[1,2,3].includes(id)).length,1);
  assert.ok(ids.includes(7)&&ids.includes(8));assert.ok(!ids.some(id=>[4,5,6].includes(id)));
});
const {db,cleanup}=createTempDb();const app=Fastify();const owner='reader@example.test';const headers={'x-forwarded-email':owner};let eligible:number,otherState:number;
before(async()=>{
  installOwnerAuth(app,owner);await app.register(editionRoutes,{db});await app.ready();
  const s=await db.source.create({data:{title:'Synthetic research',feedUrl:'https://example.test/rss'}});
  const m=await db.source.create({data:{title:'Muted source',feedUrl:'https://muted.test/rss'}});
  const manual=await db.source.create({data:{title:'Saved links',feedUrl:'manual:links',type:'manual'}});
  const mk=(title:string,opts:Record<string,unknown>={})=>db.article.create({data:{sourceId:s.id,title,canonicalUrl:`https://example.test/${encodeURIComponent(title)}?private=hidden`,publishedAt:new Date(now-1000),status:'extracted',language:'eng',...opts}});
  eligible=(await mk('LLM agent evaluation with tool calling')).id;
  await db.userArticleState.create({data:{articleId:eligible,userEmail:owner,isStarred:true}});
  otherState=(await mk('Distributed systems replication and consistency')).id;
  await db.userArticleState.create({data:{articleId:otherState,userEmail:'other@example.test',isRead:true,isStarred:true}});
  const read=await mk('Vector search reread');await db.userArticleState.create({data:{articleId:read.id,userEmail:owner,isRead:true}});
  await mk('AI agent foreign',{language:'other'});await mk('AI agent uncertain',{language:'und'});await mk('AI agent unclassified',{language:null});
  await mk('AI agent pending',{status:'pending'});await mk('AI agent manually imported',{sourceId:manual.id});
  await mk('Kubernetes muted word kryptonite');await mk('Kubernetes muted blog',{sourceId:m.id});
  await db.mute.createMany({data:[{userEmail:owner,kind:'word',value:'kryptonite'},{userEmail:owner,kind:'source',value:String(m.id)},{userEmail:'other@example.test',kind:'word',value:'replication'}]});
  await mk('AI agent outdated',{publishedAt:new Date(now-5*DAY)});await mk('AI agent future',{publishedAt:new Date(now+DAY)});
  await db.article.createMany({data:Array.from({length:EDITION_WINDOW+5},(_,i)=>({sourceId:s.id,title:`Unrelated ${i}`,canonicalUrl:`https://example.test/${i}`,publishedAt:new Date(now-10000-i),status:'extracted',language:'eng'}))});
});
after(async()=>{await app.close();await cleanup()});
test('owner-only endpoint, language and mute filters before bounded selection; no raw URL or other owner state',async()=>{
  assert.equal((await app.inject('/api/reading-edition')).statusCode,401);
  assert.equal((await app.inject({url:'/api/reading-edition',headers:{'x-forwarded-email':'other@example.test'}})).statusCode,403);
  const beforeCount=await db.article.count();
  const r=await app.inject({url:'/api/reading-edition',headers});assert.equal(r.statusCode,200);assert.equal(r.headers['cache-control'],'no-store');
  const e=r.json();const ids=e.sections.flatMap((s:{stories:{id:number}[]})=>s.stories.map(a=>a.id));
  assert.deepEqual(ids,[eligible,otherState]);
  assert.deepEqual(e.sections.flatMap((s:{stories:{saved:boolean}[]})=>s.stories).map((a:{saved:boolean})=>a.saved),[true,false]);assert.equal(e.candidates,EDITION_WINDOW);assert.equal(e.limited,true);
  assert.ok(!r.body.includes('private=hidden'));assert.ok(!r.body.includes('other@example.test'));assert.ok(!r.body.includes('kryptonite'));
  assert.equal(await db.article.count(),beforeCount); // selection is read-only
});
