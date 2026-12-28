import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from './test/temp-db.js';
import { installOwnerAuth } from './owner-auth.js';
import { vaultRoutes } from './vault.js';

test('vault searches and reviews only the authenticated reader, with bounded pagination and no-store',async()=>{
  const {db,cleanup}=createTempDb();const app=Fastify();installOwnerAuth(app,'alice@example.test');
  await app.register(vaultRoutes,{db});
  try {
    const source=await db.source.create({data:{title:'Systems',feedUrl:'https://example.test/rss'}});
    const a=await db.article.create({data:{sourceId:source.id,title:'Distributed systems',canonicalUrl:'https://example.test/article?secret=never-export'}});
    const b=await db.book.create({data:{userEmail:'alice@example.test',driveFileId:'private-drive-id',title:'Database internals',author:'A. Writer',mimeType:'application/pdf'}});
    const secret=await db.book.create({data:{userEmail:'bob@example.test',driveFileId:'bob-secret',title:'Bob secret',mimeType:'application/pdf'}});
    await db.collection.create({data:{name:'Engineering',nameKey:'engineering',userEmail:'alice@example.test',books:{create:{bookId:b.id}}}});
    await db.articleMark.createMany({data:[{articleId:a.id,userEmail:'alice@example.test',position:'0-5',excerpt:'Consensus quote',note:'Read Raft'},{articleId:a.id,userEmail:'bob@example.test',position:'0-5',excerpt:'Bob secret'}]});
    await db.bookMark.createMany({data:[{bookId:b.id,kind:'highlight',position:'2',excerpt:'Consensus book'},{bookId:secret.id,kind:'highlight',position:'2',excerpt:'Bob secret'}]});
    await db.userArticleState.createMany({data:[{articleId:a.id,userEmail:'alice@example.test',isStarred:true,notes:'Interesting systems'},{articleId:a.id,userEmail:'bob@example.test',isStarred:true,notes:'Bob secret'}]});
    const headers={'x-forwarded-email':'alice@example.test'};
    const call=(payload:unknown)=>app.inject({method:'POST',url:'/api/vault/search',headers,payload:payload as never});
    const highlights=await call({kind:'highlights',q:'Consensus'});
    assert.equal(highlights.statusCode,200);assert.equal(highlights.headers['cache-control'],'no-store');
    assert.equal(highlights.json().items.length,2);assert.ok(!highlights.body.includes('Bob secret'));
    assert.ok(!highlights.body.includes('private-drive-id'));assert.ok(!highlights.body.includes('never-export'));
    assert.equal((await call({kind:'notes'})).json().items.length,2);
    assert.deepEqual((await call({kind:'books',q:'Engineering'})).json().items[0].tags,['Engineering']);
    assert.equal((await call({kind:'articles'})).json().items.length,1);
    assert.equal((await call({kind:'books',q:'Bob'})).json().items.length,0);
    const review=await app.inject({url:'/api/vault/review',headers});assert.equal(review.json().items.length,2);
    assert.equal(review.body,(await app.inject({url:'/api/vault/review',headers})).body);
    assert.equal(review.headers['cache-control'],'no-store');
    assert.equal((await app.inject({url:'/api/vault/review'})).statusCode,401);
    assert.equal((await app.inject({url:'/api/vault/review',headers:{'x-forwarded-email':'bob@example.test'}})).statusCode,403);
    assert.equal((await call({kind:'books',q:'x'.repeat(121)})).statusCode,400);
    assert.equal((await call({kind:'books',page:'0'})).statusCode,400);
    await db.book.createMany({data:Array.from({length:35},(_,i)=>({userEmail:'alice@example.test',driveFileId:'test-'+i,title:'Page '+i,mimeType:'application/pdf'}))});
    const first=(await call({kind:'books'})).json(),second=(await call({kind:'books',page:'2'})).json();
    assert.equal(first.items.length,30);assert.equal(first.hasMore,true);assert.equal(second.items.length,6);assert.equal(second.hasMore,false);
    assert.equal(new Set([...first.items,...second.items].map(x=>x.id)).size,36);
  }finally{await app.close();await cleanup();}
});
