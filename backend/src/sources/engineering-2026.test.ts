import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createTempDb} from '../test/temp-db.js';
import Fastify from 'fastify';
import {installOwnerAuth} from '../owner-auth.js';
import {sectionRoutes} from './sections.js';
import {ENGINEERING_SECTION,ENGINEERING_FEED_LIMIT,boundedEngineeringFeed} from './engineering-2026.js';
import {articleFeedRoutes} from '../articles/feed-routes.js';

test('verified engineering publishers are grouped idempotently while source IDs and owner state are preserved',async()=>{
  const fixture=createTempDb(),db=fixture.db,app=Fastify();
  const section='Engineering Blogs · 2026',owner='owner@example.test',headers={'x-forwarded-email':owner};
  const legacy=await db.source.create({data:{title:'My Grab blog',feedUrl:'http://engineering.grab.com/feed.xml',section:'Company engineering'}});
  const existing=await db.source.create({data:{title:'My Spotify blog',feedUrl:'https://engineering.atspotify.com/feed/',section:'Company engineering'}});
  const unrelated=await db.source.create({data:{title:'Other source',feedUrl:'https://example.test/rss',section:'Personal blogs'}});
  const article=await db.article.create({data:{sourceId:legacy.id,title:'Test article',canonicalUrl:'https://example.test/article',status:'extracted',language:'eng'}});
  await db.userArticleState.create({data:{articleId:article.id,userEmail:owner,isStarred:true,isRead:true}});
  const backend=fileURLToPath(new URL('../../',import.meta.url));
  try{
    for(let i=0;i<2;i++)execFileSync(backend+'/node_modules/.bin/prisma',['db','execute','--url',fixture.url,'--file',backend+'/prisma/manual/2027-01-17-engineering-2026.sql'],{cwd:backend,stdio:'pipe'});
    const sources=await db.source.findMany({where:{section}});
    assert.equal(sources.length,29);
    assert.equal(sources.find(s=>s.feedUrl==='https://engineering.grab.com/feed.xml')?.id,legacy.id);
    assert.equal(sources.find(s=>s.id===existing.id)?.title,'My Spotify blog');
    assert.equal((await db.source.findUniqueOrThrow({where:{id:unrelated.id}})).section,'Personal blogs');
    assert.equal(await db.article.count(),1);
    assert.equal(await db.userArticleState.count({where:{articleId:article.id,isStarred:true,isRead:true,userEmail:owner}}),1);
    installOwnerAuth(app,owner);await app.register(sectionRoutes,{db});await app.register(articleFeedRoutes,{db});
    const anonymous=await app.inject('/api/sections');assert.equal(anonymous.statusCode,401);
    const response=await app.inject({url:'/api/sections',headers});assert.deepEqual(response.json().find((s:{name:string})=>s.name===section),{name:section,sources:29});
    const list=await app.inject({url:'/api/articles?section='+encodeURIComponent(section),headers});assert.equal(list.statusCode,200);assert.deepEqual(list.json().map((a:{id:number})=>a.id),[article.id]);
  }finally{await app.close();await fixture.cleanup();}
});

test('large publisher archives are bounded to the newest 30 in this section only',()=>{
  const rows=Array.from({length:1492},(_,i)=>({id:i,publishedAt:new Date(1700000000000+i*86400000).toISOString()}));
  const limited=boundedEngineeringFeed(ENGINEERING_SECTION,rows);
  assert.equal(limited.length,ENGINEERING_FEED_LIMIT);assert.equal(limited[0].id,1491);assert.equal(limited.at(-1)?.id,1462);
  assert.equal(rows[0].id,0);assert.equal(boundedEngineeringFeed('Other',rows),rows);
});
