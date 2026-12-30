import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {savedArticleRoutes} from './saved-collections.js';
import {collectionRoutes} from '../books/collections.js';
import {vaultRoutes} from '../vault.js';

test('private saved article collections, multiple membership, search, pagination, and preserved reader state',async()=>{
  const {db,cleanup}=createTempDb();const app=Fastify();
  app.decorateRequest('userEmail','');app.addHook('onRequest',async req=>{req.userEmail=String(req.headers['x-user']??'');});
  await app.register(savedArticleRoutes,{db});await app.register(collectionRoutes,{db});await app.register(vaultRoutes,{db});
  const a='a@example.test',b='b@example.test';
  const call=(user:string,method:'GET'|'POST'|'PATCH'|'PUT'|'DELETE',url:string,payload?:object)=>app.inject({method,url,headers:{'x-user':user},...(payload?{payload}:{})});
  const search=(user:string,filter:object={})=>call(user,'POST','/api/saved-articles/search',filter);
  const change=(user:string,article:number,collection:number,add=true)=>call(user,add?'PUT':'DELETE',`/api/saved-articles/${article}/collections/${collection}`);
  try{
    const source=await db.source.create({data:{title:'Systems publisher',feedUrl:'https://example.test/feed'}});
    const ar=await db.article.create({data:{sourceId:source.id,title:'Distributed architecture',language:'other',canonicalUrl:'https://example.test/private-url',content:{create:{plainText:'Private body',wordCount:100}}}});
    const unsaved=await db.article.create({data:{sourceId:source.id,title:'Not saved',canonicalUrl:'https://example.test/unsaved'}});
    const savedAt=new Date('2026-12-30T00:00:00Z');
    const state=await db.userArticleState.create({data:{articleId:ar.id,userEmail:a,isStarred:true,isRead:true,starredAt:savedAt,readAt:savedAt,notes:'Owner note'}});
    const other=await db.userArticleState.create({data:{articleId:ar.id,userEmail:b,isStarred:true,notes:'Other owner private'}});
    await db.userArticleState.create({data:{articleId:unsaved.id,userEmail:a,isStarred:false}});
    const book=await db.book.create({data:{userEmail:a,title:'Private book',driveFileId:'fictional-drive',mimeType:'application/pdf'}});
    const c=(await call(a,'POST','/api/collections',{name:'Systems'})).json();
    const d=(await call(a,'POST','/api/collections',{name:'Read again'})).json();
    const x=(await call(b,'POST','/api/collections',{name:'Other hidden collection'})).json();
    await call(a,'PUT',`/api/collections/${c.id}/books/${book.id}`);
    assert.equal((await change(a,ar.id,c.id)).statusCode,200);
    assert.equal((await change(a,ar.id,c.id)).statusCode,200);
    assert.equal((await change(a,ar.id,d.id)).statusCode,200);
    assert.equal((await change(b,ar.id,x.id)).statusCode,200);
    assert.equal(await db.collectionArticle.count(),3);
    const list=await call(a,'GET','/api/saved-articles/collections');
    assert.equal(list.headers['cache-control'],'no-store');
    assert.deepEqual(list.json().items,[{id:d.id,name:'Read again',articleCount:1,bookCount:0},{id:c.id,name:'Systems',articleCount:1,bookCount:1}]);
    const row=await search(a,{q:'Systems',read:'read',collection:c.id,page:1});
    assert.equal(row.statusCode,200);assert.equal(row.headers['cache-control'],'no-store');
    assert.deepEqual(row.json().items,[{id:ar.id,title:'Distributed architecture',source:'Systems publisher',wordCount:100,isRead:true,savedAt:savedAt.toISOString(),collections:[{id:c.id,name:'Systems'},{id:d.id,name:'Read again'}]}]);
    for(const value of ['Other owner private','Owner note','Private body','private-url','Other hidden collection','a@example.test','b@example.test'])assert.ok(!row.body.includes(value));
    assert.equal((await search(a,{collection:'unfiled'})).json().total,0);
    assert.equal((await search(a,{read:'unread'})).json().total,0);
    assert.equal((await search(a,{q:'Read again'})).json().total,1);
    const vault=await call(a,'POST','/api/vault/search',{kind:'articles',q:'Read again'});assert.equal(vault.json().items.length,1);assert.deepEqual(vault.json().items[0].tags.sort(),['Read again','Systems']);
    assert.equal((await call(b,'POST','/api/vault/search',{kind:'articles',q:'Read again'})).json().items.length,0);
    // Same article is saved by two readers. Neither can mutate the other's membership.
    for(const write of [change(a,ar.id,x.id),change(b,ar.id,c.id),change(b,ar.id,c.id,false),change(a,unsaved.id,c.id)])assert.equal((await write).statusCode,404);
    assert.equal((await search(a,{collection:x.id})).statusCode,404);
    assert.equal((await search('',{})).statusCode,401);
    assert.equal((await call('','GET','/api/saved-articles/collections')).statusCode,401);
    assert.equal((await change('',ar.id,c.id)).statusCode,401);
    for(const filter of [{q:'x'.repeat(121)},{read:'wrong'},{collection:0},{page:0},{page:1001},{extra:true}])assert.equal((await search(a,filter)).statusCode,400);
    // Unsaving hides the membership without destroying it; re-saving restores organization.
    await db.userArticleState.update({where:{id:state.id},data:{isStarred:false}});
    assert.equal((await search(a,{})).json().total,0);
    assert.equal((await call(a,'GET','/api/saved-articles/collections')).json().items[0].articleCount,0);
    await db.userArticleState.update({where:{id:state.id},data:{isStarred:true}});
    assert.equal((await search(a,{collection:c.id})).json().total,1);
    await change(a,ar.id,d.id,false);await change(a,ar.id,d.id,false);
    assert.equal((await search(a,{collection:d.id})).json().total,0);
    assert.equal((await call(a,'PATCH',`/api/collections/${c.id}`,{name:'Renamed'})).statusCode,200);
    assert.equal((await search(a,{q:'Renamed'})).json().total,1);
    assert.equal((await call(a,'DELETE',`/api/collections/${c.id}`)).statusCode,200);
    assert.equal((await search(a,{collection:'unfiled'})).json().total,1);
    assert.deepEqual(await db.userArticleState.findUnique({where:{id:state.id}}),state);
    assert.ok(await db.book.findUnique({where:{id:book.id}}));assert.ok(await db.userArticleState.findUnique({where:{id:other.id}}));
    // 34 additional saved articles, stable tie-breaking and page bounds.
    for(let i=0;i<34;i++){const item=await db.article.create({data:{sourceId:source.id,title:'Fixture '+i,canonicalUrl:'https://example.test/a'+i}});
      await db.userArticleState.create({data:{articleId:item.id,userEmail:a,isStarred:true,starredAt:savedAt}});}
    const first=(await search(a,{})).json(),second=(await search(a,{page:2})).json();
    assert.equal(first.total,35);assert.equal(first.items.length,30);assert.equal(first.hasMore,true);assert.equal(second.items.length,5);assert.equal(second.hasMore,false);
    assert.equal(new Set([...first.items,...second.items].map(i=>i.id)).size,35);
    // Membership cap prevents unbounded relation loading; repeated add at the cap stays idempotent.
    const many=await Promise.all(Array.from({length:31},(_,i)=>db.collection.create({data:{name:'C'+i,nameKey:'c'+i,userEmail:a}})));
    for(const c of many.slice(0,30))assert.equal((await change(a,ar.id,c.id)).statusCode,200);
    assert.equal((await change(a,ar.id,many[0].id)).statusCode,200);
    assert.equal((await change(a,ar.id,many[30].id)).statusCode,409);
  }finally{await app.close();await cleanup();}
});
