import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from '../test/temp-db.js';
import { installOwnerAuth } from '../owner-auth.js';
import { mediumRoutes } from './medium-routes.js';
import { readMediumPage, findMediumFreeVersion } from './medium.js';
import { createPublicSearch } from './public-search.js';

const temp = createTempDb();
const app = Fastify();
const owner = 'owner@example.test';
const headers = { 'x-forwarded-email': owner };
const url = 'https://medium.com/@example/article-012345abc678';
const words = Array.from({ length: 80 }, (_, i) => 'word' + i).join(' ');
const searched: string[] = [];
const search = createPublicSearch({ exaKey:'synthetic-exa', tavilyKey:'synthetic-tavily', transport: async (endpoint, init) => {
  searched.push(String(endpoint));
  const query = JSON.parse(String(init?.body)).query;
  assert.match(query,/this is a fictional public article.*abcdef123456/);
  assert.doesNotMatch(query,/private|sk=|https:/);
  if (endpoint === 'https://api.exa.ai/search') return new Response('rate limit', {status:429});
  return Response.json({results:[{title:'This is a fictional public article',
    url:'https://medium.com/@writer/this-is-a-fictional-public-article-abcdef123456',
    content:'Friend Link: https://medium.com/p/abcdef123456?sk=advertised',raw_content:'DO_NOT_IMPORT'}]});
}});

let fetched = 0;
installOwnerAuth(app, owner);
app.get('/healthz', async () => ({ ok: true }));
app.get('/api/stats', async () => ({ private: 123 }));
await app.register(mediumRoutes, { db: temp.db, read: input => readMediumPage(input, async () => {
  fetched++;
  return { html: `<html><head><title>Example</title></head><body><article><h1>Example</h1><p>${words}</p><pre><code>const example=1;</code></pre></article></body></html>` };
}), findFree: input => input.includes('abcdef123456')
  ? findMediumFreeVersion(input, async () => { throw new Error('blocked publisher'); }, search)
  : findMediumFreeVersion(input, async () => ({html: '<article><p>Non Members can read <a href="https://medium.com/p/012345abc678?sk=official">here for free</a></p></article>'})) });
after(async () => { await app.close(); await temp.cleanup(); });

test('anonymous and non-owner accounts cannot import or read stats; health has no private data', async () => {
  for (const h of [{}, { 'x-forwarded-email': 'other@example.test' }]) {
    const response = await app.inject({ method: 'POST', url: '/api/articles/medium/import', headers: h, payload: { url } });
    assert.equal(response.statusCode, Object.keys(h).length ? 403 : 401);
    const stats = await app.inject({ method: 'GET', url: '/api/stats', headers: h });
    assert.equal(stats.statusCode, response.statusCode);
  }
  assert.deepEqual((await app.inject('/healthz')).json(), { ok: true });
  assert.equal(fetched, 0);
});

test('owner opens a Medium URL, saves once, never stores the friend token', async () => {
  const request = { method: 'POST' as const, url: '/api/articles/medium/import', headers, payload: { url: url + '?sk=secret-token' } };
  const result = await app.inject(request);
  assert.equal(result.statusCode, 200, result.body);
  const { id } = result.json();
  assert.equal((await app.inject(request)).json().id, id);
  assert.equal(fetched, 1);
  const article = await temp.db.article.findUniqueOrThrow({ where: { id }, include: { content: true, source: true } });
  assert.equal(article.canonicalUrl, url);
  assert.equal(article.source.type, 'manual');
  assert.equal(article.status, 'extracted');
  assert.match(article.content?.cleanHtml ?? '', /const example=1/);
  assert.doesNotMatch(JSON.stringify(article), /secret-token/);
});

test('owner can save text already read, without fetching another website or injecting HTML', async () => {
  const r = await app.inject({ method: 'POST', url: '/api/articles/medium/import', headers,
    payload: { url: url + '?sk=private', title: 'My authorized copy', text: words + '\n\n<script>alert(1)</script>' } });
  assert.equal(r.statusCode, 200, r.body);
  const article = await temp.db.article.findUniqueOrThrow({ where: { id: r.json().id }, include: { content: true } });
  assert.equal(article.title, 'My authorized copy');
  assert.doesNotMatch(article.content?.cleanHtml ?? '', /<script>/);
  assert.equal(fetched, 1);
  const bad = await app.inject({ method: 'POST', url: '/api/articles/medium/import', headers, payload: { url: 'https://evil.test/p/012345abc678' } });
  assert.equal(bad.statusCode, 422);
  assert.equal(fetched, 1);
});

test('retry selects only genuine failed Medium links', async () => {
  const source = await temp.db.source.create({ data: { title: 'Feed', feedUrl: 'https://test.example/feed' } });
  const good = await temp.db.article.create({ data: { sourceId: source.id, title: 'Medium', canonicalUrl: 'https://medium.com/p/abcdef123456', status: 'fetch_failed', attempts: 4 } });
  const publication = await temp.db.article.create({data:{sourceId:source.id,title:'Publication',canonicalUrl:'https://levelup.gitconnected.com/story-abcdef123457',status:'fetch_failed'}});
  const bad = await temp.db.article.create({ data: { sourceId: source.id, title: 'Fake', canonicalUrl: 'https://medium.com.evil.test/p/abcdef123456', status: 'fetch_failed' } });
  const r = await app.inject({ method: 'POST', url: '/api/articles/medium/retry', headers });
  assert.deepEqual(r.json(), { queued: 2 });
  assert.equal((await temp.db.article.findUniqueOrThrow({where:{id:publication.id}})).status,'pending');
  assert.equal((await temp.db.article.findUniqueOrThrow({ where: { id: good.id } })).status, 'pending');
  assert.equal((await temp.db.article.findUniqueOrThrow({ where: { id: bad.id } })).status, 'fetch_failed');
});


test('formatted authorized capture is server-sanitized, preserves semantic blocks, and makes no publisher fetch', async () => {
  const r = await app.inject({ method: 'POST', url: '/api/articles/medium/import', headers, payload: { url: 'https://medium.com/p/012345abc678', title: 'Structured example', author: 'Fictional author',
    html: '<h2>Setup</h2><p>' + words + '</p><pre><code>const n = 1;</code></pre><ul><li>Item</li></ul><figure><img src="https://images.example/pic.png?token=secret" onerror="alert(1)"><figcaption>Caption</figcaption></figure><table><tbody><tr><td colspan="2">Value</td></tr></tbody></table><blockquote>Quote</blockquote><script>HIDDEN_SCRIPT</script><div hidden>HIDDEN_TEXT</div><iframe src="https://evil.test"></iframe><a href="javascript:alert(1)">Link</a>' } });
  assert.equal(r.statusCode, 200, r.body);
  const article = await temp.db.article.findUniqueOrThrow({ where: { id: r.json().id }, include: { content: true } });
  const html = article.content?.cleanHtml ?? '';
  for (const expected of ['<h2>Setup</h2>','<pre><code>const n = 1;</code></pre>','<li>Item</li>','<figcaption>Caption</figcaption>','<td colspan="2">Value</td>','<blockquote>Quote</blockquote>']) assert.ok(html.includes(expected), expected);
  assert.doesNotMatch(html, /HIDDEN_SCRIPT|HIDDEN_TEXT|onerror|<iframe|javascript:|token=secret/);
  assert.equal(article.content?.author, 'Fictional author');
  assert.equal(fetched, 1);
});

test('free-version action only returns explicit publisher access links and a token-free search, requires owner', async () => {
  const body = { url: 'https://medium.com/p/012345abc678' };
  const denied = await app.inject({ method: 'POST', url: '/api/articles/medium/free-version', payload:body, headers:{'x-forwarded-email':'other@example.test'} });
  assert.equal(denied.statusCode,403);
  const r = await app.inject({ method: 'POST', url: '/api/articles/medium/free-version', headers, payload:body });
  assert.equal(r.statusCode,200,r.body);
  assert.equal(r.json().friendLink,'https://medium.com/p/012345abc678?sk=official');
  assert.equal(r.json().status,'found');
  assert.doesNotMatch(r.json().searchUrl,/official|sk=/);
});

test('the import and finder accept a supported publication URL', async () => {
  const body = { url:'https://levelup.gitconnected.com/story-012345abc678' };
  const r = await app.inject({method:'POST',url:'/api/articles/medium/free-version',headers,payload:body});
  assert.equal(r.statusCode,200,r.body);
  assert.equal(r.json().friendLink,'https://medium.com/p/012345abc678?sk=official');
  const imported = await app.inject({method:'POST',url:'/api/articles/medium/import',headers,payload:{...body,title:'Publication capture',text:words}});
  assert.equal(imported.statusCode,200,imported.body);
  const saved = await temp.db.article.findUniqueOrThrow({where:{id:imported.json().id}});
  assert.equal(saved.canonicalUrl,body.url);
});

test('authorized cross-post capture saves the full formatted copy with token-free source and never fetches the URL', async () => {
  const before=fetched;
  const payload={url:'https://author.example.com/full-article?private_token=secret#end',title:'Independent author article',author:'Fictional Author',authorized:true,
    html:'<h2>Introduction</h2><p>'+words+'</p><pre><code>const x = 41 + 1;</code></pre><figure><img src="https://images.example.com/public.png"><figcaption>Diagram</figcaption></figure><p>END OF ARTICLE fixture.</p>'};
  const request={method:'POST' as const,url:'/api/articles/capture',headers,payload};
  for(const h of [{},{'x-forwarded-email':'other@example.test'}]){
    const r=await app.inject({...request,headers:h});
    assert.equal(r.statusCode,Object.keys(h).length?403:401);
  }
  assert.equal((await app.inject({...request,payload:{...payload,authorized:false}})).statusCode,400);
  for(const bad of ['https://127.0.0.1/article','https://foo.local/article','https://freedium.example.com/article','https://user:pass@author.example.com/article','http://author.example.com/article']){
    assert.equal((await app.inject({...request,payload:{...payload,url:bad}})).statusCode,422);
  }
  const r=await app.inject(request);
  assert.equal(r.statusCode,200,r.body);
  assert.equal((await app.inject({...request,payload:{...payload,url:'https://author.example.com/full-article?other=ignored'}})).json().id,r.json().id);
  const saved=await temp.db.article.findUniqueOrThrow({where:{id:r.json().id},include:{content:true,source:true}});
  assert.equal(saved.canonicalUrl,'https://author.example.com/full-article');
  assert.equal(saved.source.title,'Saved public articles');
  assert.equal(saved.content?.author,'Fictional Author');
  assert.equal(saved.content?.fromFeed,false);
  assert.match(saved.content?.cleanHtml??'',/const x = 41 \+ 1/);
  assert.match(saved.content?.cleanHtml??'',/public.png/);
  assert.match(saved.content?.plainText??'',/END OF ARTICLE fixture/);
  assert.doesNotMatch(JSON.stringify(saved),/private_token|secret/);
  assert.equal(fetched,before);
});


test('owner finder falls back at the real API endpoint with no-store, no private data, and no article import', async () => {
  const payload = {url:'https://medium.com/@writer/this-is-a-fictional-public-article-abcdef123456?source=private-tracking#private-anchor'};
  const request = {method:'POST' as const,url:'/api/articles/medium/free-version',payload};
  for (const h of [{},{'x-forwarded-email':'other@example.test'}]) {
    const denied = await app.inject({...request,headers:h});
    assert.equal(denied.statusCode,Object.keys(h).length ? 403 : 401);
  }
  assert.equal(searched.length,0);
  const count = await temp.db.article.count();
  const r = await app.inject({...request,headers});
  assert.equal(r.statusCode,200,r.body);
  assert.equal(r.headers['cache-control'],'no-store');
  assert.deepEqual(searched,['https://api.exa.ai/search','https://api.tavily.com/search']);
  assert.equal(r.json().friendLink,'https://medium.com/p/abcdef123456?sk=advertised');
  assert.equal(r.json().status,'indexed');
  assert.doesNotMatch(r.body,/DO_NOT_IMPORT|private-tracking|private-anchor|rate limit/);
  assert.equal(await temp.db.article.count(),count);
});
