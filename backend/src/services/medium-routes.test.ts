import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from '../test/temp-db.js';
import { installOwnerAuth } from '../owner-auth.js';
import { mediumRoutes } from './medium-routes.js';
import { readMediumPage, findMediumFreeVersion } from './medium.js';

const temp = createTempDb();
const app = Fastify();
const owner = 'owner@example.test';
const headers = { 'x-forwarded-email': owner };
const url = 'https://medium.com/@example/article-012345abc678';
const words = Array.from({ length: 80 }, (_, i) => 'word' + i).join(' ');
let fetched = 0;
installOwnerAuth(app, owner);
app.get('/healthz', async () => ({ ok: true }));
app.get('/api/stats', async () => ({ private: 123 }));
await app.register(mediumRoutes, { db: temp.db, read: input => readMediumPage(input, async () => {
  fetched++;
  return { html: `<html><head><title>Example</title></head><body><article><h1>Example</h1><p>${words}</p><pre><code>const example=1;</code></pre></article></body></html>` };
}), findFree: input => findMediumFreeVersion(input, async () => ({html: '<article><p>Non Members can read <a href="https://medium.com/p/012345abc678?sk=official">here for free</a></p></article>'})) });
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
