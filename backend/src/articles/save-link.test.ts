import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from '../test/temp-db.js';
import { installOwnerAuth } from '../owner-auth.js';
import { saveLinkRoutes } from './save-link.js';

const temp = createTempDb();
const app = Fastify();
const owner = 'owner@example.test';
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const reads: string[] = [];
let page: (url: string) => Promise<{ title?: string; cleanHtml: string; plainText: string; leadImage: string | null; author: string | null; wordCount: number }>;
installOwnerAuth(app, owner);
await app.register(saveLinkRoutes, { db: temp.db, read: (url: string) => (reads.push(url), page(url)) });
after(async () => {
  await app.close();
  await temp.cleanup();
});
beforeEach(async () => {
  await temp.db.article.deleteMany();
  reads.length = 0;
  page = async () => ({ title: 'How queues work', cleanHtml: `<p>${words(80)}</p>`, plainText: words(80), leadImage: null, author: 'Ada', wordCount: 80 });
});
const save = (payload: object, email = owner) => app.inject({ method: 'POST', url: '/api/articles/save', headers: { 'x-forwarded-email': email }, payload });

test('saving a link reads the page once, and saving it again opens the same article', async () => {
  const r = await save({ url: 'https://blog.example.com/queues?utm_source=x&id=7#part-2' });
  assert.equal(r.statusCode, 200);
  const a = await temp.db.article.findUniqueOrThrow({ where: { id: r.json().id }, include: { content: true, source: true } });
  assert.deepEqual([a.title, a.canonicalUrl, a.status, a.source.title, a.content?.author, a.content?.fromFeed], ['How queues work', 'https://blog.example.com/queues?id=7', 'extracted', 'Saved links', 'Ada', false]);
  const again = await save({ url: 'https://blog.example.com/queues?id=7&utm_medium=share' });
  assert.equal(again.json().id, a.id);
  assert.deepEqual(reads, ['https://blog.example.com/queues?utm_source=x&id=7']);
});

test('a page that can’t be read: say so, then save the text pasted for it', async () => {
  page = async () => { throw new Error('HTTP 403'); };
  const r = await save({ url: 'https://x.com/someone/status/1' });
  assert.equal(r.statusCode, 422);
  assert.equal(r.json().canPaste, true);
  assert.equal(await temp.db.article.count(), 0);
  const pasted = await save({ url: 'https://x.com/someone/status/1', title: 'Rate limiters', text: `${words(30)}\n\n${words(30)}` });
  assert.equal(pasted.statusCode, 200);
  const a = await temp.db.article.findUniqueOrThrow({ where: { id: pasted.json().id }, include: { content: true } });
  assert.equal(a.title, 'Rate limiters');
  assert.equal((a.content?.cleanHtml ?? '').split('<p>').length - 1, 2);
  assert.equal(reads.length, 1); // pasting doesn't fetch again
});

test('saving a link refuses private addresses, other schemes, a paste without a title, and anyone but the owner', async () => {
  for (const url of ['http://localhost:3000/a', 'http://127.0.0.1/a', 'https://10.0.0.5/a', 'https://router.lan/a', 'https://example.com:8080/a', 'http://2130706433/a', 'https://[::ffff:127.0.0.1]/a', 'ftp://example.com/a', 'https://user:pw@example.com/a', 'not a url'])
    assert.equal((await save({ url })).statusCode, 422, url);
  assert.equal((await save({ url: 'https://example.com/a', text: words(80) })).statusCode, 422);
  assert.equal((await save({ url: 'https://example.com/a' }, 'other@example.test')).statusCode, 403);
  assert.equal(reads.length, 0);
});

test('a curated link opens the existing full publisher article instead of duplicating it',async()=>{
  const source=await temp.db.source.upsert({where:{feedUrl:'https://blog.example.com/rss'},update:{},create:{title:'Engineering blog',feedUrl:'https://blog.example.com/rss'}});
  const original=await temp.db.article.create({data:{sourceId:source.id,title:'Rate limiters',canonicalUrl:'https://blog.example.com/rate-limits',status:'extracted',language:'eng',content:{create:{plainText:words(80),wordCount:80,fromFeed:false}}}});
  await temp.db.userArticleState.create({data:{articleId:original.id,userEmail:owner,isStarred:true,isRead:true}});
  const result=await save({url:original.canonicalUrl+'?utm_source=yearend'});
  assert.equal(result.statusCode,200);assert.equal(result.json().id,original.id);assert.equal(reads.length,0);
  assert.equal(await temp.db.article.count(),1);assert.equal(await temp.db.userArticleState.count({where:{articleId:original.id,isStarred:true,isRead:true}}),1);
});
