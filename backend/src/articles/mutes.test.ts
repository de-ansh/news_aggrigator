import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from '../test/temp-db.js';
import { installOwnerAuth } from '../owner-auth.js';
import { muteFilter, muteRoutes } from './mutes.js';

const temp = createTempDb();
const db = temp.db;
const app = Fastify();
const owner = 'owner@example.test';
const headers = { 'x-forwarded-email': owner };
installOwnerAuth(app, owner);
await app.register(muteRoutes, { db });
after(async () => {
  await app.close();
  await temp.cleanup();
});

let a = 0, b = 0;
beforeEach(async () => {
  await db.mute.deleteMany();
  await db.userArticleState.deleteMany();
  await db.article.deleteMany();
  await db.source.deleteMany();
  a = (await db.source.create({ data: { type: 'rss', feedUrl: 'https://a.example/feed', title: 'A' } })).id;
  b = (await db.source.create({ data: { type: 'rss', feedUrl: 'https://b.example/feed', title: 'B' } })).id;
  let n = 0;
  for (const [sourceId, title] of [[a, 'Kubernetes in practice'], [a, 'Crypto prices crash'], [b, 'Why CRYPTO wallets fail'], [b, 'Postgres indexes']] as const)
    await db.article.create({ data: { sourceId, guid: `g${n++}`, title, canonicalUrl: `https://x.example/${n}`, status: 'extracted', language:'eng', publishedAt: new Date() } });
});
const visible = async () => (await db.article.findMany({ where: { AND: [{ status: 'extracted', language:'eng' }, await muteFilter(db, owner)] }, orderBy: { id: 'asc' } })).map((x) => x.title);
const add = (payload: object) => app.inject({ method: 'POST', url: '/api/mutes', headers, payload });

test('muting a word hides articles whose title has it, in any case; unmuting brings them back', async () => {
  assert.equal((await add({ kind: 'word', value: '  Crypto ' })).statusCode, 200);
  assert.deepEqual(await visible(), ['Kubernetes in practice', 'Postgres indexes']);
  const list = (await app.inject({ method: 'GET', url: '/api/mutes', headers })).json();
  assert.deepEqual(list.map((m: { kind: string; value: string }) => [m.kind, m.value]), [['word', 'crypto']]);
  await app.inject({ method: 'DELETE', url: `/api/mutes/${list[0].id}`, headers });
  assert.equal((await visible()).length, 4);
});

test('muting a source hides its articles; muting twice is one mute', async () => {
  await add({ kind: 'source', value: String(b) });
  await add({ kind: 'source', value: String(b) });
  assert.deepEqual(await visible(), ['Kubernetes in practice', 'Crypto prices crash']);
  assert.equal(await db.mute.count(), 1);
});

test('mutes refuse nonsense, and are the owner’s alone', async () => {
  for (const payload of [{ kind: 'word', value: ' ' }, { kind: 'source', value: 'abc' }, { kind: 'source', value: '99999' }, { kind: 'colour', value: 'x' }])
    assert.equal((await add(payload)).statusCode >= 400, true, JSON.stringify(payload));
  assert.equal((await app.inject({ method: 'GET', url: '/api/mutes', headers: { 'x-forwarded-email': 'x@example.test' } })).statusCode, 403);
});

test('mark all as read: everything listed up to then, not articles that arrived after, and only visible ones', async () => {
  await add({ kind: 'word', value: 'postgres' });
  const loadedAt = new Date().toISOString();
  await new Promise((r) => setTimeout(r, 5));
  await db.article.create({ data: { sourceId: a, guid: 'late', title: 'Arrived later', canonicalUrl: 'https://x.example/late', status: 'extracted', language:'eng', publishedAt: new Date() } });
  await db.userArticleState.create({ data: { articleId: (await db.article.findFirstOrThrow({ where: { title: 'Kubernetes in practice' } })).id, userEmail: owner, isStarred: true } });
  const r = await app.inject({ method: 'POST', url: '/api/articles/read-all', headers, payload: { before: loadedAt } });
  assert.deepEqual(r.json(), { marked: 3 });
  const read = await db.userArticleState.findMany({ where: { userEmail: owner, isRead: true }, include: { article: true } });
  assert.deepEqual(read.map((s) => s.article.title).sort(), ['Crypto prices crash', 'Kubernetes in practice', 'Why CRYPTO wallets fail']);
  assert.equal(read.find((s) => s.article.title === 'Kubernetes in practice')?.isStarred, true); // saved stays saved
});

test('mark all as read in a section leaves the other sections unread', async () => {
  await db.source.update({ where: { id: b }, data: { section: 'Databases' } });
  const r = await app.inject({ method: 'POST', url: '/api/articles/read-all', headers, payload: { before: new Date().toISOString(), section: 'Databases' } });
  assert.deepEqual(r.json(), { marked: 2 });
  const read = await db.userArticleState.findMany({ where: { userEmail: owner, isRead: true }, include: { article: true } });
  assert.deepEqual(read.map((s) => s.article.sourceId), [b, b]);
});

test('mark all ignores hidden non-English and unclassified articles but preserves explicitly saved state', async()=>{
  const arabic=await db.article.create({data:{sourceId:a,title:'لغة عربية',canonicalUrl:'https://x.example/other',status:'extracted',language:'other'}});
  const unknown=await db.article.create({data:{sourceId:a,title:'Unclassified',canonicalUrl:'https://x.example/unknown',status:'extracted'}});
  await db.userArticleState.create({data:{articleId:arabic.id,userEmail:owner,isStarred:true}});
  const r=await app.inject({method:'POST',url:'/api/articles/read-all',headers,payload:{before:new Date().toISOString()}});
  assert.deepEqual(r.json(),{marked:4});
  assert.equal((await db.userArticleState.findUnique({where:{articleId_userEmail:{articleId:arabic.id,userEmail:owner}}}))?.isRead,false);
  assert.equal(await db.userArticleState.count({where:{articleId:unknown.id}}),0);
});


test('mark all read leaves hidden teasers unread but includes short episode notes',async()=>{
  const teaser=await db.article.create({data:{sourceId:a,title:'Teaser',canonicalUrl:'https://fixture.test/teaser',status:'extracted',language:'eng',content:{create:{fromFeed:true,wordCount:30,plainText:'Short preview'}}}});
  const podcast=await db.article.create({data:{sourceId:a,title:'Episode',canonicalUrl:'https://fixture.test/episode',status:'extracted',language:'eng',feedMediaLinks:JSON.stringify([{kind:'audio',url:'https://publisher.example.com/episode.mp3',label:'Episode audio'}]),content:{create:{fromFeed:true,wordCount:5,plainText:'Show notes'}}}});
  await db.userArticleState.create({data:{articleId:teaser.id,userEmail:owner,isStarred:true}});
  const r=await app.inject({method:'POST',url:'/api/articles/read-all',headers,payload:{before:new Date().toISOString()}});
  assert.deepEqual(r.json(),{marked:5});
  assert.equal((await db.userArticleState.findUniqueOrThrow({where:{articleId_userEmail:{articleId:teaser.id,userEmail:owner}}})).isRead,false);
  assert.equal((await db.userArticleState.findUniqueOrThrow({where:{articleId_userEmail:{articleId:podcast.id,userEmail:owner}}})).isRead,true);
});
