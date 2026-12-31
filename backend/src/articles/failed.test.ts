import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {installOwnerAuth} from '../owner-auth.js';
import {failedArticleRoutes} from './failed.js';

test('articles that could not load are listed newest first, by section, and can be tried again', async () => {
  const fixture=createTempDb(),db=fixture.db,app=Fastify(),owner='owner@example.test',headers={'x-forwarded-email':owner};
  try{
    const pm=await db.source.create({data:{title:'Postmortems: Time',feedUrl:'https://example.test/a',section:'Postmortems'}});
    const blog=await db.source.create({data:{title:'Fictional blog',feedUrl:'https://example.test/b',section:'Personal blogs'}});
    const add=(sourceId:number,title:string,status:string,day:number)=>db.article.create({data:{sourceId,title,canonicalUrl:'https://example.test/'+title.replace(/\W/g,'-'),status,attempts:3,nextTryAt:new Date('2030-01-01'),publishedAt:new Date(2026,0,day)}});
    const leap=await add(pm.id,'A leap second outage','fetch_failed',2);
    await add(pm.id,'An older clock outage','extract_failed',1);
    await add(blog.id,'A blog that blocks us','fetch_failed',3);
    await add(pm.id,'A fine article','extracted',4);
    installOwnerAuth(app,owner);await app.register(failedArticleRoutes,{db});

    const all=(await app.inject({url:'/api/articles/failed',headers})).json();
    assert.equal(all.total,3);
    assert.deepEqual(all.items.map((a:{title:string})=>a.title),['A blog that blocks us','A leap second outage','An older clock outage']);
    assert.deepEqual(Object.keys(all.items[0]).sort(),['canonical_url','id','published_at','source_title','title']);
    const pms=(await app.inject({url:'/api/articles/failed?section=Postmortems',headers})).json();
    assert.equal(pms.total,2);

    assert.equal((await app.inject({method:'POST',url:`/api/articles/${leap.id}/retry`,headers})).statusCode,200);
    const again=await db.article.findUniqueOrThrow({where:{id:leap.id}});
    assert.deepEqual([again.status,again.attempts,again.nextTryAt],['pending',0,null],'queued for the next extraction run');
    assert.equal((await app.inject({method:'POST',url:`/api/articles/${leap.id}/retry`,headers})).statusCode,404,'only a failed article can be retried');
    assert.equal((await app.inject({method:'POST',url:'/api/articles/abc/retry',headers})).statusCode,404);
    assert.equal((await app.inject({url:'/api/articles/failed'})).statusCode,401);
  }finally{await app.close();await fixture.cleanup();}
});
