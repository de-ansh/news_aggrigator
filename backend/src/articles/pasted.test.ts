import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from '../test/temp-db.js';
import { installOwnerAuth } from '../owner-auth.js';
import { pastedTextRoutes } from './pasted.js';

const temp = createTempDb();
const app = Fastify();
const owner = 'owner@example.test';
installOwnerAuth(app, owner);
await app.register(pastedTextRoutes, { db: temp.db });
after(async () => {
  await app.close();
  await temp.cleanup();
});

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const paste = (id: number, text: string, email = owner) => app.inject({ method: 'PUT', url: `/api/articles/${id}/text`, headers: { 'x-forwarded-email': email }, payload: { text } });

async function summaryOnly() {
  const source = await temp.db.source.create({ data: { type: 'article-list', feedUrl: `https://example.test/${Math.random()}.json`, title: 'List' } });
  return temp.db.article.create({
    data: { sourceId: source.id, guid: `g${Math.random()}`, title: 'Design A Rate Limiter', canonicalUrl: 'https://x.com/a/status/1', status: 'extracted', content: { create: { cleanHtml: '<p>One line.</p>', plainText: 'One line.', wordCount: 2, fromFeed: true } } },
  });
}

test('pasting an article’s full text: it replaces the summary, as the article itself', async () => {
  const a = await summaryOnly();
  const r = await paste(a.id, `${words(40)}\n\n<script>alert(1)</script> & ${words(20)}\nsecond line`);
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().wordCount > 50, true);
  const c = await temp.db.articleContent.findUniqueOrThrow({ where: { articleId: a.id } });
  assert.equal(c.fromFeed, false); // no longer "only a short summary"
  assert.equal((c.cleanHtml ?? '').split('<p>').length - 1, 2); // blank lines make paragraphs
  assert.match(c.cleanHtml ?? '', /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; word0/); // pasted as text, never as HTML
  assert.match(c.cleanHtml ?? '', /word19<br \/>second line/);
});

test('pasting: too little text, an unknown article, or anyone but the owner is refused', async () => {
  const a = await summaryOnly();
  assert.equal((await paste(a.id, words(10))).statusCode, 422);
  assert.equal((await paste(999_999, words(80))).statusCode, 404);
  assert.equal((await paste(a.id, words(80), 'someone@else.test')).statusCode, 403);
  assert.equal((await temp.db.articleContent.findUniqueOrThrow({ where: { articleId: a.id } })).fromFeed, true);
});

test('a formatted paste keeps the article’s headings, lists and code, and nothing unsafe', async () => {
  const a = await summaryOnly();
  const html = `<h2>Token bucket</h2><p onclick="steal()">${words(40)}</p><ul><li>refill rate</li><li>burst size</li></ul><pre><code>if (tokens &gt; 0) take();</code></pre><script>alert(1)</script><img src="javascript:alert(1)"><a href="https://example.com/x">link</a><p>${words(20)}</p>`;
  const r = await app.inject({ method: 'PUT', url: `/api/articles/${a.id}/text`, headers: { 'x-forwarded-email': owner }, payload: { text: 'plain fallback', html } });
  assert.equal(r.statusCode, 200);
  const c = (await temp.db.articleContent.findUniqueOrThrow({ where: { articleId: a.id } })).cleanHtml ?? '';
  for (const kept of ['<h2>Token bucket</h2>', '<li>refill rate</li>', '<pre><code>if (tokens &gt; 0) take();</code></pre>', 'href="https://example.com/x"']) assert.ok(c.includes(kept), kept);
  for (const gone of ['<script', 'onclick', 'javascript:', 'plain fallback']) assert.ok(!c.includes(gone), gone);
});

test('replacing the written article preserves existing episode metadata',async()=>{
  const a=await summaryOnly();
  const mediaLinks=JSON.stringify([{url:'https://cdn.example/episode.mp3',kind:'audio',label:'Episode audio'}]);
  await temp.db.articleContent.update({where:{articleId:a.id},data:{mediaLinks}});
  const result=await paste(a.id,words(80));
  assert.equal(result.statusCode,200);
  const saved=await temp.db.articleContent.findUniqueOrThrow({where:{articleId:a.id}});
  assert.equal(saved.mediaLinks,mediaLinks);
  assert.equal(saved.wordCount,80);
});

test('replacing text recalculates feed language without removing media or state',async()=>{
 const a=await summaryOnly();
 await temp.db.article.update({where:{id:a.id},data:{language:'other'}});
 await temp.db.userArticleState.create({data:{articleId:a.id,userEmail:owner,isStarred:true,notes:'keep'}});
 const english='This article explains how to design a reliable service for the reader. We show how the application works, and you can configure it using the tools in the guide. ';
 assert.equal((await paste(a.id,english.repeat(3))).statusCode,200);
 assert.equal((await temp.db.article.findUniqueOrThrow({where:{id:a.id}})).language,'eng');
 assert.equal((await temp.db.userArticleState.findFirstOrThrow({where:{articleId:a.id}})).notes,'keep');
});
