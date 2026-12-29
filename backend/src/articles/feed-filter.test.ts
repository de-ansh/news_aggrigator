import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTempDb} from '../test/temp-db.js';
import {feedWhere} from './feed-filter.js';
import {muteFilter} from './mutes.js';

test('filtering precedes pagination and ignores all other account states', async()=>{
 const {db,cleanup}=createTempDb();
 try {
  const owner='reader@example.test',other='other@example.test';
  const source=await db.source.create({data:{title:'Fictional source',feedUrl:'https://example.test/rss'}});
  const recent=Array.from({length:55},(_,i)=>({sourceId:source.id,title:'Read '+i,canonicalUrl:'https://example.test/read/'+i,publishedAt:new Date(2000000+i),status:'extracted'}));
  await db.article.createMany({data:recent});
  const reads=await db.article.findMany();
  await db.userArticleState.createMany({data:reads.map(a=>({articleId:a.id,userEmail:owner,isRead:true}))});
  const a=await db.article.create({data:{sourceId:source.id,title:'Hidden in older pages',canonicalUrl:'https://example.test/a',publishedAt:new Date(10),status:'extracted'}});
  const b=await db.article.create({data:{sourceId:source.id,title:'Saved item',canonicalUrl:'https://example.test/b',publishedAt:new Date(20),status:'extracted',content:{create:{plainText:'Fictional searchable body'}}}});
  await db.userArticleState.createMany({data:[{articleId:a.id,userEmail:other,isRead:true,isStarred:true},{articleId:b.id,userEmail:owner,isRead:false,isStarred:true}]});
  const unread=await db.article.findMany({where:feedWhere(owner,'unread'),take:50,orderBy:[{publishedAt:'desc'},{id:'desc'}]});
  assert.deepEqual(unread.map(x=>x.id),[b.id,a.id]);
  const saved=await db.article.findMany({where:feedWhere(owner,'saved')});
  assert.deepEqual(saved.map(x=>x.id),[b.id]);
  assert.equal((await db.article.findMany({where:feedWhere(owner,'saved','searchable')})).length,1);
  assert.equal((await db.article.findMany({where:feedWhere(owner,'saved','older')})).length,0);
  assert.deepEqual((await db.article.findMany({where:feedWhere(other,'saved')})).map(x=>x.id),[a.id]);
  await db.mute.create({data:{userEmail:owner,kind:'word',value:'older'}});
  const filtered=await db.article.findMany({where:{AND:[feedWhere(owner,'unread'),await muteFilter(db,owner)]}});
  assert.deepEqual(filtered.map(x=>x.id),[b.id]);
  assert.deepEqual((await db.article.findMany({where:feedWhere(owner,'unread','older')})).map(x=>x.id),[a.id]);
  assert.equal((await db.article.findMany({where:{AND:[feedWhere(other,'all'),await muteFilter(db,other)]}})).some(x=>x.id===a.id),true);
 }finally{await cleanup();}
});
