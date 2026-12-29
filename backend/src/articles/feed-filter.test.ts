import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTempDb} from '../test/temp-db.js';
import {automaticFeedWhere,feedWhere} from './feed-filter.js';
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


test('short feed teasers are hidden without regressing English, manual, episode, saved or pagination filters',async()=>{
 const {db,cleanup}=createTempDb();
 try{
  const owner='reader@example.test',other='other@example.test';
  const feed=await db.source.create({data:{title:'Fictional feed',feedUrl:'https://fixture.test/rss',section:'Tech'}});
  const manual=await db.source.create({data:{type:'manual',title:'Explicit imports',feedUrl:'manual:test'}});
  const episode=JSON.stringify([{kind:'audio',url:'https://publisher.example.com/episode.mp3',label:'Episode audio'}]);
  const make=(title:string,fromFeed:boolean,wordCount:number|null,opts:{language?:string|null;sourceId?:number;feedMediaLinks?:string;mediaLinks?:string;status?:string;publishedAt?:Date}={})=>db.article.create({data:{sourceId:opts.sourceId??feed.id,title,canonicalUrl:'https://fixture.test/'+encodeURIComponent(title),status:opts.status??'extracted',language:opts.language===undefined?'eng':opts.language,publishedAt:opts.publishedAt??new Date(100),feedMediaLinks:opts.feedMediaLinks,content:{create:{plainText:'Fixture '+title,fromFeed,wordCount,mediaLinks:opts.mediaLinks}}}});
  const teaser=await make('Short teaser',true,299,{publishedAt:new Date(1000)});
  const long=await make('Full feed copy',true,300,{publishedAt:new Date(500)});
  const short=await make('Short extracted page',false,20,{publishedAt:new Date(400)});
  const missing=await make('Unknown feed word count',true,null);
  const saved=await make('Saved teaser',true,40);
  const rawMedia=await make('Episode from RSS',true,0,{feedMediaLinks:episode,publishedAt:new Date(300)});
  const pageMedia=await make('Episode from extracted page',true,5,{mediaLinks:episode,publishedAt:new Date(200)});
  const emptyMedia=await make('Empty episode metadata',true,1,{feedMediaLinks:'[]',mediaLinks:'[]'});
  const imported=await make('Explicit private import',true,5,{sourceId:manual.id,language:'other',publishedAt:new Date(10)});
  const foreign=await make('French article',false,500,{language:'other'});
  const foreignEpisode=await make('Foreign episode',true,0,{language:'other',feedMediaLinks:episode});
  const unknownLanguage=await make('Unknown language',false,500,{language:null});
  const pending=await make('Pending English',false,500,{status:'pending'});
  await db.userArticleState.createMany({data:[{articleId:saved.id,userEmail:owner,isStarred:true},{articleId:foreignEpisode.id,userEmail:owner,isStarred:true},{articleId:teaser.id,userEmail:other,isStarred:true}]});
  const expected=[long.id,short.id,rawMedia.id,pageMedia.id,imported.id];
  const ids=async(where:ReturnType<typeof feedWhere>)=>(await db.article.findMany({where,orderBy:[{publishedAt:'desc'},{id:'desc'}]})).map(x=>x.id);
  assert.deepEqual(await ids(feedWhere(owner,'all')),expected);assert.deepEqual(await ids(feedWhere(owner,'unread')),expected);
  assert.deepEqual((await ids(feedWhere(owner,'saved'))).sort(),[saved.id,foreignEpisode.id].sort());
  assert.deepEqual(await ids(feedWhere(other,'saved')),[teaser.id]);
  assert.equal(await db.article.count({where:feedWhere(owner,'all','Short teaser')}),0);assert.equal(await db.article.count({where:feedWhere(owner,'saved','Saved teaser')}),1);
  assert.deepEqual((await db.article.findMany({where:automaticFeedWhere(),take:1,orderBy:{publishedAt:'desc'}})).map(x=>x.id),[long.id]);
  const grouped=await db.source.findUniqueOrThrow({where:{id:feed.id},include:{articles:{where:automaticFeedWhere()},_count:{select:{articles:{where:automaticFeedWhere()}}}}});
  assert.equal(grouped._count.articles,4);assert.equal(grouped.articles.length,4);
  assert.equal(await db.article.count({where:{id:{in:[teaser.id,missing.id,emptyMedia.id,foreign.id,foreignEpisode.id,unknownLanguage.id,pending.id]}}}),7);
 }finally{await cleanup();}
});
