import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTempDb } from '../test/temp-db.js';

// The service uses the app's shared Prisma client, so point it at a throwaway database before loading it.
const temp = createTempDb();
process.env.READER_TEST_DB = temp.url;
const { extractPendingArticles: extract, feedItemHtml, readPage: read } = await import('./feed-service.js');
const extractPendingArticles = (limit:number,delay:number,log=false)=>extract(limit,delay,log,url=>read(url,globalThis.fetch));
const db = temp.db;

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const page = (body: string) => `<html><head><title>T</title></head><body><article><h1>Title</h1><p>${body}</p></article></body></html>`;
let replies: Record<string, () => Response> = {};
const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = (async (url: string) => {
    const reply = replies[String(url)];
    if (!reply) throw new TypeError('fetch failed');
    return reply();
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await temp.cleanup();
});

let sourceId = 0;
beforeEach(async () => {
  await db.article.deleteMany();
  await db.source.deleteMany();
  sourceId = (await db.source.create({ data: { feedUrl: 'https://feed.example/rss', title: 'Example' } })).id;
  replies = {};
});
const add = (url: string, feedHtml: string | null = null) =>
  db.article.create({ data: { sourceId, title: url, canonicalUrl: url, guid: url, publishedAt: new Date(), feedHtml } });
const get = (id: number) => db.article.findUniqueOrThrow({ where: { id }, include: { content: true } });

test('a readable page is extracted from the page', async () => {
  const a = await add('https://ok.example/1', `<p>${words(80)}</p>`);
  replies['https://ok.example/1'] = () => new Response(page(words(200)), { status: 200 });
  await extractPendingArticles(10, 0);
  const r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, false);
  assert.ok((r.content?.wordCount ?? 0) >= 200);
});

test('the page’s share image and author are kept, and fold-outs and definition lists keep their shape', async () => {
  const a = await add('https://ok.example/meta');
  const head = '<meta property="og:image" content="/cover.jpg"><meta name="author" content="Ada Lovelace">';
  const body = `<p>${words(200)}</p><details><summary>More</summary><p>Hidden part</p></details><dl><dt>Term</dt><dd>Meaning</dd></dl><p>Some <mark>marked</mark> and <small>small</small> text.</p>`;
  replies['https://ok.example/meta'] = () => new Response(`<html><head><title>T</title>${head}</head><body><article><h1>Title</h1>${body}</article></body></html>`, { status: 200 });
  await extractPendingArticles(10, 0);
  const r = await get(a.id);
  assert.equal(r.content?.leadImage, 'https://ok.example/cover.jpg');
  assert.equal(r.content?.author, 'Ada Lovelace');
  for (const tag of ['<details>', '<summary>', '<dl>', '<dt>', '<dd>', '<mark>', '<small>']) assert.ok(r.content?.cleanHtml?.includes(tag), tag);
});

test('a page streamed by React (content in a hidden segment swapped in by script) is read in full', async () => {
  const a = await add('https://ok.example/streamed');
  // Shape of serverless.com and vercel.com: a placeholder, then the finished content hidden until a script moves it in.
  const html = `<html><head><title>T</title></head><body><main><!--$?--><template id="B:0"></template><p>Loading…</p><!--/$--><p>After the slot.</p></main><footer><p>© 2026 Example, Inc.</p></footer>`
    + `<div hidden id="S:0"><article><h1>Title</h1><p>${words(120)}</p><p>${words(90)}</p></article></div><script>$RC("B:0","S:0")</script></body></html>`;
  replies['https://ok.example/streamed'] = () => new Response(html, { status: 200 });
  await extractPendingArticles(10, 0);
  const r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, false);
  assert.ok((r.content?.wordCount ?? 0) >= 200, String(r.content?.wordCount));
  assert.ok(!r.content?.plainText?.includes('Loading…'));
  assert.ok(r.content?.plainText?.includes('After the slot.'));
});

test('when Readability keeps only the site header, the page’s own article element is used', async () => {
  const a = await add('https://ok.example/divs');
  // As on gocardless.com, Readability discards the article and keeps only the promo banner and menu. Here the
  // article's text sits in wrappers whose class Readability treats as page furniture ("supplemental").
  const chunk = (i: number) => `<div class="supplemental css-${i}"><style>.css-${i}{margin:0}</style><span>${words(30)}</span></div>`;
  const html = `<html><head><title>T</title></head><body><div id="main-header"><div role="banner"><p>We are now part of a bigger European payments company, and together we will offer more ways to pay. Read the news and what it means for you.</p></div><nav><a href="/a">Products</a><a href="/b">Pricing</a></nav></div>`
    + `<main><article><h1>Title</h1>${Array.from({ length: 8 }, (_, i) => chunk(i)).join('')}<nav><a href="/share">Share</a></nav><button>Copy link</button></article></main></body></html>`;
  replies['https://ok.example/divs'] = () => new Response(html, { status: 200 });
  await extractPendingArticles(10, 0);
  const r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, false);
  assert.ok((r.content?.wordCount ?? 0) >= 200, String(r.content?.wordCount));
  assert.ok(!/margin:0|Copy link|Products/.test(r.content?.plainText ?? ''));
});

test('with no share image, the first picture in the article is the lead image', async () => {
  const a = await add('https://ok.example/body-img');
  replies['https://ok.example/body-img'] = () => new Response(page(`${words(200)}<img src="/in-body.png" alt="">`), { status: 200 });
  await extractPendingArticles(10, 0);
  assert.equal((await get(a.id)).content?.leadImage, 'https://ok.example/in-body.png');
});

test('a failure that may pass (503, timeout) is retried later, not failed for good', async () => {
  const a = await add('https://busy.example/1');
  replies['https://busy.example/1'] = () => new Response('busy', { status: 503 });
  await extractPendingArticles(10, 0);
  let r = await get(a.id);
  assert.equal(r.status, 'pending');
  assert.equal(r.attempts, 1);
  assert.ok(r.nextTryAt && r.nextTryAt.getTime() > Date.now() + 20 * 60_000);
  // Not picked again before its time.
  replies['https://busy.example/1'] = () => new Response(page(words(200)), { status: 200 });
  await extractPendingArticles(10, 0);
  assert.equal((await get(a.id)).status, 'pending');
  // Once its time has come, it is.
  await db.article.update({ where: { id: a.id }, data: { nextTryAt: new Date(Date.now() - 1000) } });
  await extractPendingArticles(10, 0);
  r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, false);
});

test('a blocked page falls back to the feed’s copy, marked as such', async () => {
  const a = await add('https://blocked.example/1', `<p>${words(60)}</p><script>alert(1)</script><img src="/pic.png">`);
  replies['https://blocked.example/1'] = () => new Response('Just a moment...', { status: 403 });
  await extractPendingArticles(10, 0);
  const r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, true);
  assert.ok(!r.content?.cleanHtml?.includes('<script'));
  assert.equal(r.content?.leadImage, 'https://blocked.example/pic.png');
});

test('a blocked page with no feed copy (or a tiny one) fails', async () => {
  const a = await add('https://blocked.example/2', '<p>Read more…</p>');
  replies['https://blocked.example/2'] = () => new Response('no', { status: 403 });
  await extractPendingArticles(10, 0);
  assert.equal((await get(a.id)).status, 'fetch_failed');
});

test('after the last retry, the feed copy is used', async () => {
  const a = await add('https://down.example/1', `<p>${words(60)}</p>`);
  await db.article.update({ where: { id: a.id }, data: { attempts: 3 } });
  await extractPendingArticles(10, 0); // network error, 4th try
  const r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, true);
});

test('a page too short to be the article uses the feed copy when it is longer', async () => {
  const a = await add('https://short.example/1', `<p>${words(120)}</p>`);
  replies['https://short.example/1'] = () => new Response(page(words(10)), { status: 200 });
  await extractPendingArticles(10, 0);
  const r = await get(a.id);
  assert.equal(r.status, 'extracted');
  assert.equal(r.content?.fromFeed, true);
});

test('the feed copy is the fullest text a feed item has', () => {
  assert.equal(feedItemHtml({ 'content:encoded': '<p>full</p>', content: '<p>short</p>', summary: 's' }), '<p>full</p>');
  assert.equal(feedItemHtml({ content: '<p>c</p>', contentSnippet: 'c' }), '<p>c</p>');
  assert.equal(feedItemHtml({ summary: 'just a summary' }), 'just a summary');
  assert.equal(feedItemHtml({}), null);
});

test('page media survives Readability and sanitization without changing article text or embedding a player', async () => {
  const a=await add('https://ok.example/podcast');
  replies['https://ok.example/podcast']=()=>new Response(page(words(60)) .replace('</article>','<audio src="/audio.mp3" controls></audio><iframe src="https://open.spotify.com/embed/episode/ABC"></iframe></article>'));
  await extractPendingArticles(10,0);
  const r=await get(a.id);
  assert.equal(r.status,'extracted');
  assert.ok(r.content?.plainText?.includes('word59'));
  assert.doesNotMatch(r.content?.cleanHtml??'',/<audio|<iframe/);
  const { articleMedia }=await import('./article-media.js');
  assert.deepEqual(articleMedia(r).map(m=>m.url),['https://ok.example/audio.mp3','https://open.spotify.com/episode/ABC']);
});

test('episode-only page is not treated as failed extraction even without a transcript', async () => {
  const a=await add('https://ok.example/episode');
  replies['https://ok.example/episode']=()=>new Response('<audio src="https://cdn.example/episode.mp3"></audio>');
  await extractPendingArticles(10,0);
  const r=await get(a.id);
  assert.equal(r.status,'extracted');
  assert.equal(r.content?.wordCount,0);
  assert.match(r.content?.mediaLinks??'',/cdn\.example\/episode\.mp3/);
});

test('blocked episode keeps its enclosure and does not need a minimum number of words',async()=>{
  const a=await add('https://blocked.example/episode','<p>Listen now.</p>');
  await db.article.update({where:{id:a.id},data:{feedMediaLinks:JSON.stringify([{url:'https://cdn.example/stream',kind:'audio',label:'Episode audio'}])}});
  replies['https://blocked.example/episode']=()=>new Response('blocked',{status:403});
  await extractPendingArticles(10,0);
  const r=await get(a.id);
  assert.equal(r.status,'extracted');
  assert.equal(r.content?.fromFeed,true);
  const { articleMedia }=await import('./article-media.js');
  assert.equal(articleMedia(r)[0]?.url,'https://cdn.example/stream');
});

test('direct audio/extensionless enclosure is never requested by the extractor',async()=>{
  const { readPage }=await import('./feed-service.js');
  const oldFetch=globalThis.fetch;
  globalThis.fetch=(async()=>{assert.fail('Audio must never be fetched')}) as typeof fetch;
  try{
    const direct=await readPage('https://cdn.example/episode.mp3',globalThis.fetch);
    assert.equal(direct.wordCount,0);assert.match(direct.mediaLinks??'',/episode\.mp3/);
    await assert.rejects(readPage('https://cdn.example/private.mp3?token=secret',globalThis.fetch));
    const a=await add('https://cdn.example/extensionless');
    await db.article.update({where:{id:a.id},data:{feedMediaLinks:JSON.stringify([{url:a.canonicalUrl,kind:'audio',label:'Episode audio'}])}});
    const result=await extractPendingArticles(10,0);
    assert.equal(result.success,1);assert.equal((await get(a.id)).status,'extracted');
  }finally{globalThis.fetch=oldFetch;}
});

test('refresh backfills duplicate feed metadata, revives failed episodes and preserves existing text and state',async()=>{
  const { fetchAllFeeds, rssEntry }=await import('./feed-service.js');
  const old=await add('https://publisher.example/old','<p>Earlier notes.</p>');
  await db.article.update({where:{id:old.id},data:{status:'extracted'}});
  await db.articleContent.create({data:{articleId:old.id,cleanHtml:'<p>Original full article.</p>',plainText:'Original full article.',wordCount:3}});
  await db.userArticleState.create({data:{articleId:old.id,userEmail:'owner@example.com',isRead:true,isStarred:true,notes:'Keep this'}});
  const failed=await add('https://publisher.example/failed');
  await db.article.update({where:{id:failed.id},data:{status:'fetch_failed'}});
  const entries=[
    rssEntry({link:old.canonicalUrl,title:'Old',enclosure:{url:'https://cdn.example/old.mp3',type:'audio/mpeg'}},'https://publisher.example/rss')!,
    rssEntry({link:failed.canonicalUrl,title:'Failed',enclosure:{url:'https://cdn.example/failed.mp3',type:'audio/mpeg'}},'https://publisher.example/rss')!,
    rssEntry({guid:'new-audio',title:'Audio only',enclosure:{url:'https://cdn.example/new',type:'audio/mpeg'}},'https://publisher.example/rss')!,
  ];
  const run=await fetchAllFeeds(false,async()=>entries);
  assert.equal(run.added,1);assert.equal(run.failed,0,JSON.stringify(run.errors));
  assert.equal((await get(old.id)).content?.plainText,'Original full article.');
  assert.match((await get(old.id)).feedMediaLinks??'',/old\.mp3/);
  const state=await db.userArticleState.findFirstOrThrow({where:{articleId:old.id}});
  assert.equal(state.notes,'Keep this');assert.equal(state.isStarred,true);assert.equal(state.isRead,true);
  assert.equal((await get(failed.id)).status,'extracted');
  const newest=await db.article.findUniqueOrThrow({where:{guid:'new-audio'},include:{content:true}});
  assert.equal(newest.status,'extracted');assert.equal(newest.content?.wordCount,0);
  assert.equal((await fetchAllFeeds(false,async()=>entries)).added,0);
  assert.equal(await db.article.count(),3);
});

test('extraction classifies actual prose and keeps non-English articles stored outside the English feed',async()=>{
  const a=await add('https://ok.example/english');
  const b=await add('https://ok.example/french');
  const english='This article explains how to build a reliable service with Python. The developers can configure their applications with the tools they already have. We show how the system works and why it improves the experience for the reader. ';
  const french='Dans cet article nous allons construire une application en Python avec les meilleurs outils pour développer rapidement des services robustes. Voici comment utiliser les bibliothèques et les nouvelles fonctionnalités pour améliorer les résultats. ';
  replies[a.canonicalUrl]=()=>new Response(page(english.repeat(3)),{status:200});
  replies[b.canonicalUrl]=()=>new Response(page(french.repeat(3)),{status:200});
  await extractPendingArticles(10,0);
  assert.equal((await get(a.id)).language,'eng');
  const hidden=await get(b.id);
  assert.equal(hidden.status,'extracted');assert.equal(hidden.language,'other');assert.ok(hidden.content?.plainText?.includes('bibliothèques'));
  const { automaticFeedWhere }=await import('../articles/feed-filter.js');
  assert.deepEqual((await db.article.findMany({where:automaticFeedWhere()})).map(x=>x.id),[a.id]);
});

test('ready article-list entries receive language classification before becoming visible', async()=>{
  const {fetchAllFeeds}=await import('./feed-service.js');
  const date=new Date().toISOString();
  const result=await fetchAllFeeds(false, async()=>[
    {guid:'eng-ready',title:'How to build a reliable application with Python',url:'https://example.test/eng-ready',publishedAt:date,ready:true,feedHtml:'<p>This article shows how to build a reliable service. We use several tools and explain how you can configure and test your application.</p>'},
    {guid:'arabic-ready',title:'كيف نكتب تطبيقات حديثة',url:'https://example.test/arabic-ready',publishedAt:date,ready:true,feedHtml:'<p>في هذا المقال نتعرف على كيفية تطوير التطبيقات الآمنة والموثوقة مع استخدام الأدوات الحديثة.</p>'}
  ]);
  assert.equal(result.added,2);
  const all=(await db.article.findMany({orderBy:{guid:'asc'}})).map(a=>[a.guid,a.language]);
  assert.deepEqual(all,[['arabic-ready','other'],['eng-ready','eng']]);
});

test('default article and RSS request paths refuse local address literals without network access',async()=>{
  const {readPage,feedEntries}=await import('./feed-service.js');
  for(const url of ['http://127.0.0.1:4000/healthz','http://2130706433/healthz','http://169.254.169.254/latest/meta-data']){
    await assert.rejects(readPage(url),/Unsafe publisher address/);
    await assert.rejects(feedEntries({id:sourceId,feedUrl:url,type:'rss'}),/Unsafe publisher address/);
    await assert.rejects(feedEntries({id:sourceId,feedUrl:url,type:'article-list'}),/Unsafe publisher address/);
    await assert.rejects(feedEntries({id:sourceId,feedUrl:url,type:'markdown-list'}),/Unsafe publisher address/);
  }
});

test('undated articles are read before a backlog of dated ones', async () => {
  for (const [guid, publishedAt] of [['dated-old', new Date(1000)], ['dated-new', new Date()], ['undated', null]] as const) {
    const url = 'https://example.test/' + guid;
    replies[url] = () => new Response(page(words(400)), { headers: { 'content-type': 'text/html' } });
    await db.article.create({ data: { sourceId, title: guid, canonicalUrl: url, guid, publishedAt } });
  }
  await extractPendingArticles(1, 0);
  assert.equal((await db.article.findUniqueOrThrow({ where: { guid: 'undated' } })).status, 'extracted');
  await extractPendingArticles(1, 0);
  assert.equal((await db.article.findUniqueOrThrow({ where: { guid: 'dated-new' } })).status, 'extracted');
  assert.equal((await db.article.findUniqueOrThrow({ where: { guid: 'dated-old' } })).status, 'pending');
});

test('a temporary transaction failure defers one article and continues the remaining extraction batch',async()=>{
  const bad=await add('https://ok.example/slow'),good=await add('https://ok.example/good');
  replies[bad.canonicalUrl]=()=>new Response(page(words(200)),{status:200});
  replies[good.canonicalUrl]=()=>new Response(page(words(200)),{status:200});
  const {persistExtraction}=await import('../articles/extraction-write.js');
  const result=await extract(10,0,false,url=>read(url,globalThis.fetch),async(db,id,data,lang)=>{
    if(id===bad.id)throw Object.assign(new Error('expired transaction'),{code:'P2028'});
    return persistExtraction(db,id,data,lang);
  });
  assert.equal(result.deferred,1);assert.equal(result.success,1);assert.equal(result.failed,0);
  const a=await get(bad.id);assert.equal(a.status,'pending');assert.equal(a.attempts,0);assert.ok(a.nextTryAt&&a.nextTryAt.getTime()>Date.now());
  assert.equal((await get(good.id)).status,'extracted');
});
