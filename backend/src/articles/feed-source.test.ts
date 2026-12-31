import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {installOwnerAuth} from '../owner-auth.js';
import {articleFeedRoutes} from './feed-routes.js';

test('a section can be narrowed to one of its sources, and only one of its own', async () => {
  const fixture=createTempDb(),db=fixture.db,app=Fastify(),owner='owner@example.test';
  try{
    const config=await db.source.create({data:{title:'Postmortems: Config errors',feedUrl:'https://example.test/a',section:'Postmortems'}});
    const power=await db.source.create({data:{title:'Postmortems: Hardware and power',feedUrl:'https://example.test/b',section:'Postmortems'}});
    const other=await db.source.create({data:{title:'Fictional blog',feedUrl:'https://example.test/c',section:'Personal blogs'}});
    for(const [sourceId,title] of [[config.id,'A bad config push'],[power.id,'A power cut'],[other.id,'A blog post']] as const)
      await db.article.create({data:{sourceId,title,canonicalUrl:'https://example.test/'+title.replace(/\W/g,'-'),status:'extracted',language:'eng',publishedAt:new Date('2026-01-01')}});
    installOwnerAuth(app,owner);await app.register(articleFeedRoutes,{db});
    const titles=async(q:string)=>(await app.inject({url:'/api/articles?'+q,headers:{'x-forwarded-email':owner}})).json().map((a:{title:string})=>a.title).sort();
    assert.deepEqual(await titles('section=Postmortems'),['A bad config push','A power cut']);
    assert.deepEqual(await titles(`section=Postmortems&source=${power.id}`),['A power cut']);
    assert.deepEqual(await titles(`section=Postmortems&source=${other.id}`),[],'a source outside the section shows nothing');
    assert.deepEqual(await titles('section=Postmortems&source=abc'),['A bad config push','A power cut'],'a malformed source is ignored');
  }finally{await app.close();await fixture.cleanup();}
});
