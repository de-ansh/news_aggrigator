import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTempDb} from '../test/temp-db.js';
import {feedWhere} from './feed-filter.js';
import {muteFilter} from './mutes.js';

test('filtering precedes pagination and ignores all other account states', async()=>{
 const {db,cleanup}=createTempDb();
 try {
  const owner='reader@example.test',other='other@example.test';
  const source=await db.source.create({data:{title:'Fictional source',feedUrl:'https://example.test/rss',section:'AI'}});
  const recent=Array.from({length:55},(_,i)=>({sourceId:source.id,title:'Read '+i,canonicalUrl:'https://example.test/read/'+i,publishedAt:new Date(2000000+i),status:'extracted',language:'eng'}));
  await db.article.createMany({data:recent});
  const reads=await db.article.findMany();
  await db.userArticleState.createMany({data:reads.map(a=>({articleId:a.id,userEmail:owner,isRead:true}))});
  const a=await db.article.create({data:{sourceId:source.id,title:'Hidden in older pages',canonicalUrl:'https://example.test/a',publishedAt:new Date(10),status:'extracted',language:'eng'}});
  const b=await db.article.create({data:{sourceId:source.id,title:'Saved item',canonicalUrl:'https://example.test/b',publishedAt:new Date(20),status:'extracted',language:'eng',content:{create:{plainText:'Fictional searchable body'}}}});
  await db.userArticleState.createMany({data:[{articleId:a.id,userEmail:other,isRead:true,isStarred:true},{articleId:b.id,userEmail:owner,isRead:false,isStarred:true}]});
  const unread=await db.article.findMany({where:feedWhere(owner,'unread'),take:50,orderBy:[{publishedAt:'desc'},{id:'desc'}]});
  assert.deepEqual(unread.map(x=>x.id),[b.id,a.id]);
  const saved=await db.article.findMany({where:feedWhere(owner,'saved')});
  assert.deepEqual(saved.map(x=>x.id),[b.id]);
  assert.equal((await db.article.findMany({where:feedWhere(owner,'saved','searchable')})).length,1);
  assert.equal((await db.article.findMany({where:feedWhere(owner,'saved','older')})).length,0);
  assert.deepEqual((await db.article.findMany({where:feedWhere(other,'saved')})).map(x=>x.id),[a.id]);
  await db.mute.create({data:{userEmail:owner,kind:'word',value:'older'}});
  const otherSource=await db.source.create({data:{title:'Another fictional source',feedUrl:'https://example.test/other',section:'Cloud'}});
  const otherArticle=await db.article.create({data:{sourceId:otherSource.id,title:'Cloud-only unread',canonicalUrl:'https://example.test/cloud',status:'extracted',language:'eng'}});
  const filtered=await db.article.findMany({where:{AND:[{...feedWhere(owner,'unread'),source:{section:'AI'}},await muteFilter(db,owner)]}});
  assert.deepEqual((await db.article.findMany({where:{AND:[{...feedWhere(owner,'unread'),source:{section:'Cloud'}},await muteFilter(db,owner)]}})).map(x=>x.id),[otherArticle.id]);
  assert.deepEqual(filtered.map(x=>x.id),[b.id]);
  assert.deepEqual((await db.article.findMany({where:feedWhere(owner,'unread','older')})).map(x=>x.id),[a.id]);
  assert.equal((await db.article.findMany({where:{AND:[feedWhere(other,'all'),await muteFilter(db,other)]}})).some(x=>x.id===a.id),true);
 }finally{await cleanup();}
});

test('only classified English automatic articles count toward pages and source counts; saved/manual stay accessible',async()=>{
 const {db,cleanup}=createTempDb();
 try {
  const owner='reader@example.test';
  const s=await db.source.create({data:{title:'Mixed feed',feedUrl:'https://mixed.test/rss',section:'Engineering'}});
  const manual=await db.source.create({data:{type:'manual',title:'My imports',feedUrl:'manual:test',section:'Engineering'}});
  const mk=(title:string,language:string|null,sourceId=s.id,publishedAt=new Date(20))=>db.article.create({data:{sourceId,title,language,status:'extracted',canonicalUrl:'https://fixture.test/'+encodeURIComponent(title),publishedAt}});
  const english=await mk('English article','eng');
  const foreign=await mk('كيف نكتب برامج آمنة','other',s.id,new Date(100));
  const unknown=await mk('XYZ','und',s.id,new Date(110));
  const pending=await mk('Unclassified',null,s.id,new Date(120));
  const imported=await mk('Article importé','other',manual.id,new Date(10));
  await db.userArticleState.create({data:{articleId:foreign.id,userEmail:owner,isStarred:true}});
  const where=feedWhere(owner,'all');
  const first=await db.article.findMany({where,take:1,orderBy:{publishedAt:'desc'}});
  assert.deepEqual(first.map(a=>a.id),[english.id]);
  const next=await db.article.findMany({where,take:1,skip:1,orderBy:{publishedAt:'desc'}});
  assert.deepEqual(next.map(a=>a.id),[imported.id]);
  assert.equal(await db.article.count({where:{...where,sourceId:s.id}}),1);
  const grouped=await db.source.findUniqueOrThrow({where:{id:s.id},include:{articles:{where,take:10},_count:{select:{articles:{where}}}}});
  assert.equal(grouped._count.articles,1);assert.deepEqual(grouped.articles.map(a=>a.id),[english.id]);
  assert.equal(await db.article.count({where:feedWhere(owner,'all','Unclassified')}),0);
  assert.deepEqual((await db.article.findMany({where:feedWhere(owner,'saved')})).map(a=>a.id),[foreign.id]);
  assert.equal(await db.article.count({where:{id:{in:[foreign.id,unknown.id,pending.id]}}}),3);
 }finally{await cleanup();}
});
