import {test} from 'node:test';
import assert from 'node:assert/strict';
import { createTempDb } from '../test/temp-db.js';
import { decodeMedia, encodeMedia } from './article-media.js';
import {backfillStackPodcastEpisodes,isStackOverflowBlog,mergeStackPodcastMedia,parseStackPodcastFeed,stackPodcastMatch,StackPodcastCatalog,STACK_OVERFLOW_PODCAST_FEED,withStackPodcast} from './stackoverflow-podcasts.js';

const id='f1234567-1234-4321-9876-123456789abc';
const second='a1234567-1234-4321-9876-123456789abc';
const title='Fictional episode about resilient systems';
const mp3=`https://rss.art19.com/episodes/${id}.mp3?rss_browser=fixture`;
const page=`https://art19.com/shows/the-stack-overflow-podcast/episodes/${id}`;
const source='https://stackoverflow.blog/feed';
const article={title,url:'https://stackoverflow.blog/2026/12/29/fictional-episode/',publishedAt:'2026-12-29T05:40:00Z'};
const item=(name=title,uid=id,when='Tue, 29 Dec 2026 05:00:00 -0000',host='rss.art19.com')=>`<item><title>${name}</title><guid isPermaLink="false">opaque locator</guid><pubDate>${when}</pubDate><enclosure url="https://${host}/episodes/${uid}.mp3?rss_browser=fixture" type="audio/mpeg" length="1000"/></item>`;
const xml=(items=item(),name='The Stack Overflow Podcast',self='https://rss.art19.com/the-stack-overflow-podcast')=>`<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${name}</title><link>https://stackoverflow.blog</link><description>Fictional fixture</description><atom:link href="${self}" rel="self" type="application/rss+xml"/>${items}</channel></rss>`;

test('match the exact blog source and unique same-day episode from official RSS with no item link',async()=>{
  assert.equal(isStackOverflowBlog(source),true);
  for(const x of ['http://stackoverflow.blog/feed','https://stackoverflow.blog.evil.example/feed','https://stackoverflow.blog/feed?q=other','https://stackoverflow.blog/article'])assert.equal(isStackOverflowBlog(x),false);
  const feed=await parseStackPodcastFeed(xml());
  assert.deepEqual(stackPodcastMatch(article,feed).map(x=>x.url),[mp3,page]);
  assert.deepEqual(stackPodcastMatch({...article,title:'A different title'},feed),[]);
  assert.deepEqual(stackPodcastMatch({...article,url:'https://stackoverflow.blog/2026/12/28/fictional-episode/'},feed),[]);
  assert.deepEqual(stackPodcastMatch({...article,publishedAt:'2026-12-30T06:00:00Z'},feed),[]);
  assert.deepEqual(stackPodcastMatch({...article,url:'https://evil.example/2026/12/29/fictional-episode/'},feed),[]);
  assert.deepEqual(stackPodcastMatch({...article,mediaLinks:[{kind:'episode',url:`https://art19.com/shows/the-stack-overflow-podcast/episodes/${second}`,label:'ART19'}]},feed),[]);
  const ambiguous=await parseStackPodcastFeed(xml(item()+item(title,second)));
  assert.deepEqual(stackPodcastMatch(article,ambiguous),[]);
  const old=await parseStackPodcastFeed(xml(item()+item(title,second,'Tue, 22 Dec 2026 05:00:00 -0000')));
  assert.deepEqual(stackPodcastMatch(article,old).map(x=>x.url),[mp3,page]);
  await assert.rejects(parseStackPodcastFeed(xml(item(),'Wrong show')));
  await assert.rejects(parseStackPodcastFeed(xml(item(),'The Stack Overflow Podcast','https://evil.example/rss')));
  await assert.rejects(parseStackPodcastFeed(xml(item(title,id,undefined,'rss.art19.com.evil.example'))));
});

test('preserve previous verified URL instead of duplicating changing public analytics query',async()=>{
  const feed=await parseStackPodcastFeed(xml());
  const previous={url:mp3.replace('fixture','old-public-query'),kind:'audio' as const,label:'Episode audio'};
  const previousOther={url:'https://cdn.example/another.mp3',kind:'audio' as const,label:'Another clip'};
  const links=withStackPodcast({...article,mediaLinks:[previous,previousOther]},feed);
  assert.deepEqual(links.map(m=>m.url),[previous.url,previousOther.url,page]);
  assert.deepEqual(mergeStackPodcastMedia(links,stackPodcastMatch(article,feed)),links);
});

test('fixed metadata endpoint, cache/conditional GET, bounded response and no media download',async()=>{
  let now=1_000_000,calls=0;
  const modified='Tue, 29 Dec 2026 05:00:01 GMT';
  const catalog=new StackPodcastCatalog((async(url,options)=>{
    calls++;
    assert.equal(url,STACK_OVERFLOW_PODCAST_FEED);
    assert.equal(options?.redirect,'error');assert.equal(options?.credentials,'omit');
    const headers=new Headers(options?.headers);
    if(calls===1)return new Response(xml(),{headers:{'content-type':'application/rss+xml','last-modified':modified}});
    assert.equal(headers.get('if-modified-since'),modified);
    return new Response(null,{status:304});
  })as typeof fetch,()=>now);
  assert.equal((await catalog.get()).length,1);
  assert.equal((await catalog.get()).length,1);assert.equal(calls,1);
  now+=31*60_000;
  assert.equal((await catalog.get()).length,1);assert.equal(calls,2);
  const huge=new StackPodcastCatalog((async()=>new Response('x',{headers:{'content-type':'application/rss+xml','content-length':'12000000'}}))as typeof fetch,()=>now);
  assert.deepEqual(await huge.get(),[]);
  const blocked=new StackPodcastCatalog((async()=>new Response(null,{status:302,headers:{location:'https://evil.example/anything'}}))as typeof fetch,()=>now);
  assert.deepEqual(await blocked.get(),[]);
});

test('backfill only matching source rows and retain text, saved state and already attached episode',async()=>{
  const temp=createTempDb();
  try{
    const db=temp.db;
    const s=await db.source.create({data:{feedUrl:source,title:'Stack Overflow'}});
    const other=await db.source.create({data:{feedUrl:'https://example.com/feed',title:'Other'}});
    const a=await db.article.create({data:{sourceId:s.id,title,guid:'the-article',canonicalUrl:article.url,publishedAt:new Date(article.publishedAt!),status:'extracted',feedHtml:'<audio src="https://cdn.example/other.mp3"></audio>',
      content:{create:{cleanHtml:'<p>Fictional text.</p>',plainText:'Fictional text.',wordCount:2}}}});
    const wrong=await db.article.create({data:{sourceId:other.id,title,guid:'other-article',canonicalUrl:article.url,publishedAt:new Date(article.publishedAt!),status:'extracted'}});
    const state=await db.userArticleState.create({data:{articleId:a.id,userEmail:'fixture@example.com',isStarred:true,isRead:true,notes:'Do not overwrite'}});
    const feed=await parseStackPodcastFeed(xml());
    assert.equal(await backfillStackPodcastEpisodes(db,s.id,feed),1);
    const row=await db.article.findUniqueOrThrow({where:{id:a.id},include:{content:true}});
    assert.deepEqual(decodeMedia(row.feedMediaLinks).map(m=>m.url),['https://cdn.example/other.mp3',mp3,page]);
    assert.equal(row.content?.plainText,'Fictional text.');
    assert.deepEqual(await db.userArticleState.findUnique({where:{id:state.id}}),state);
    assert.equal((await db.article.findUniqueOrThrow({where:{id:wrong.id}})).feedMediaLinks,null);
    assert.equal(await backfillStackPodcastEpisodes(db,s.id,feed),0);
    assert.equal(await db.article.count(),2);
    const changed=await parseStackPodcastFeed(xml(item().replace('rss_browser=fixture','rss_browser=other')));
    assert.equal(await backfillStackPodcastEpisodes(db,s.id,changed),0);
    assert.equal((await db.article.findUniqueOrThrow({where:{id:a.id}})).feedMediaLinks,encodeMedia(decodeMedia(row.feedMediaLinks)));
  }finally{await temp.cleanup();}
});
