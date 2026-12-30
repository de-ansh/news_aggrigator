import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from '../test/temp-db.js';
import { installOwnerAuth } from '../owner-auth.js';
import { muteFilter, muteRoutes, MAX_MUTE_RULES } from './mutes.js';
import { articleFeedRoutes } from './feed-routes.js';
import { inboxRoutes } from './inbox.js';
import { editionRoutes } from './edition.js';
import { savedFeedRoutes } from './saved-feed.js';

const temp = createTempDb();
const db = temp.db;
const app = Fastify();
const owner = 'owner@example.test';
const headers = { 'x-forwarded-email': owner };
installOwnerAuth(app, owner);
let clock = new Date();
await app.register(muteRoutes, { db, now: () => clock });
await app.register(articleFeedRoutes, { db, now: () => clock });
await app.register(inboxRoutes, { db });
await app.register(editionRoutes, { db });
await app.register(savedFeedRoutes, { db });
after(async () => {
  await app.close();
  await temp.cleanup();
});

let a = 0, b = 0;
beforeEach(async () => {
  clock = new Date();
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
const visible = async () => (await db.article.findMany({ where: { AND: [{ status: 'extracted', language:'eng' }, await muteFilter(db, owner, clock)] }, orderBy: { id: 'asc' } })).map((x) => x.title);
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

const patch = (id:number,payload:object) => app.inject({method:'PATCH',url:`/api/mutes/${id}`,headers,payload});
const get = (url:string) => app.inject({method:'GET',url,headers});
const day = 86_400_000;

test('24-hour and week filters expire at the exact server-time boundary; expired rows stay editable', async () => {
  const anchor = clock.getTime();
  const d = (await add({kind:'word',value:'crypto',duration:'day'})).json();
  const w = (await add({kind:'source',value:String(a),duration:'week'})).json();
  assert.equal(d.expiresAt,new Date(anchor+day).toISOString());
  assert.equal(w.expiresAt,new Date(anchor+7*day).toISOString());
  assert.deepEqual(await visible(),['Postgres indexes']);
  clock = new Date(anchor+day-1);
  assert.deepEqual(await visible(),['Postgres indexes']);
  clock = new Date(anchor+day);
  assert.deepEqual(await visible(),['Why CRYPTO wallets fail','Postgres indexes']);
  clock = new Date(anchor+7*day);
  assert.equal((await visible()).length,4);
  assert.equal((await get('/api/mutes')).json().length,2);
  assert.equal((await patch(d.id,{paused:false})).statusCode,422);
  const renewed=(await patch(d.id,{duration:'forever'})).json();
  assert.equal(renewed.expiresAt,null);
  assert.equal(renewed.paused,false);
  assert.deepEqual(await visible(),['Kubernetes in practice','Postgres indexes']);
});

test('pause and resume preserve expiry; renew an existing source rule instead of duplicating it', async () => {
  const rule=(await add({kind:'word',value:'Crypto',duration:'week'})).json();
  const pause=(await patch(rule.id,{paused:true})).json();
  assert.equal(pause.paused,true); assert.equal(pause.expiresAt,rule.expiresAt);
  assert.equal((await visible()).length,4);
  const resume=(await patch(rule.id,{paused:false})).json();
  assert.equal(resume.paused,false); assert.equal(resume.expiresAt,rule.expiresAt);
  assert.equal((await visible()).length,2);
  const replacement=(await add({kind:'word',value:'crypto',duration:'day'})).json();
  assert.equal(replacement.id,rule.id); assert.equal(replacement.expiresAt,new Date(clock.getTime()+day).toISOString());
  assert.equal(await db.mute.count(),1);
});

test('topic sections, scoped source counts, home, grouped, inbox, edition and read-all share visibility; explicit items stay accessible',async()=>{
  await db.source.update({where:{id:a},data:{section:'Infrastructure'}});
  await db.source.update({where:{id:b},data:{section:'Databases'}});
  const manual=(await db.source.create({data:{type:'manual',feedUrl:'https://manual.example',title:'Imported',section:'Infrastructure'}})).id;
  const manualArticle=await db.article.create({data:{sourceId:manual,title:'Crypto reading import',canonicalUrl:'https://manual.example/item',status:'extracted',language:'eng',publishedAt:clock}});
  const hidden=await db.article.findFirstOrThrow({where:{title:'Kubernetes in practice'}});
  await db.userArticleState.create({data:{articleId:hidden.id,userEmail:owner,isStarred:true,notes:'Fictional note'}});
  assert.equal((await add({kind:'section',value:'Infrastructure',duration:'week'})).statusCode,200);
  const word=(await add({kind:'word',value:'crypto',duration:'day'})).json();
  const ownerTitles=(r:{json:()=>any})=>r.json().map((x:{title:string})=>x.title).sort();
  assert.deepEqual(ownerTitles(await get('/api/articles')),['Crypto reading import','Postgres indexes']);
  assert.deepEqual([...ownerTitles(await get('/api/articles?limit=1')), ...ownerTitles(await get('/api/articles?limit=1&offset=1'))].sort(),['Crypto reading import','Postgres indexes']);
  const groups=(await get('/api/articles/grouped')).json();
  assert.equal(groups.some((g:{id:number})=>g.id===a),false);
  assert.deepEqual(groups.map((g:{id:number;articleCount:number})=>[g.id,g.articleCount]).sort(),[[b,1],[manual,1]].sort());
  assert.deepEqual((await get(`/api/sources/${a}/articles`)).json().articles,[]);
  const bPage=(await get(`/api/sources/${b}/articles?limit=1&offset=0`)).json();
  assert.equal(bPage.total,1);assert.equal(bPage.articles[0].title,'Postgres indexes');
  assert.equal((await get(`/api/sources/${b}/articles?limit=1&offset=1`)).json().articles.length,0);
  const inbox=(await get('/api/reading-inbox?state=all')).json();
  assert.deepEqual(inbox.groups.map((g:{article:{title:string}})=>g.article.title).sort(),['Crypto reading import','Postgres indexes']);
  const edition=(await get('/api/reading-edition')).json();
  const stories=edition.sections.flatMap((s:{stories:{id:number;title:string}[]})=>s.stories);
  assert.equal(stories.some((item:{id:number})=>item.id===hidden.id),false);
  assert.equal(stories.some((item:{title:string})=>item.title==='Postgres indexes'),true);
  // Explicit search and saved lists bypass automatic mutes.
  assert.deepEqual(ownerTitles(await get('/api/articles?q=Kubernetes')),['Kubernetes in practice']);
  assert.deepEqual(ownerTitles(await get('/api/articles/starred')),['Kubernetes in practice']);
  assert.equal((await get('/api/reading-inbox?state=saved')).json().groups[0].article.id,hidden.id);
  const read=(await app.inject({method:'POST',url:'/api/articles/read-all',headers,payload:{before:new Date().toISOString()}})).json();
  assert.deepEqual(read,{marked:2});
  assert.equal(await db.article.count(),5);
  const retained=await db.userArticleState.findUniqueOrThrow({where:{articleId_userEmail:{articleId:hidden.id,userEmail:owner}}});
  assert.equal(retained.isRead,false);assert.equal(retained.isStarred,true);assert.equal(retained.notes,'Fictional note');
  assert.equal((await db.userArticleState.findUniqueOrThrow({where:{articleId_userEmail:{articleId:manualArticle.id,userEmail:owner}}})).isRead,true);
  await patch(word.id,{paused:true});
  assert.deepEqual(ownerTitles(await get('/api/articles')),['Crypto reading import','Postgres indexes','Why CRYPTO wallets fail']);
});

test('owner boundary covers every rule operation; guessed IDs cannot modify another account',async()=>{
  const foreign=await db.mute.create({data:{userEmail:'other@example.test',kind:'word',value:'postgres'}});
  assert.equal((await get('/api/mutes')).json().length,0);
  assert.equal((await visible()).length,4);
  assert.equal((await patch(foreign.id,{paused:true})).statusCode,404);
  assert.equal((await app.inject({method:'DELETE',url:`/api/mutes/${foreign.id}`,headers})).json().removed,0);
  assert.equal((await db.mute.findUniqueOrThrow({where:{id:foreign.id}})).paused,false);
  for(const [method,url,payload] of [
    ['GET','/api/mutes',undefined],['POST','/api/mutes',{kind:'word',value:'private'}],
    ['PATCH',`/api/mutes/${foreign.id}`,{paused:true}],['DELETE',`/api/mutes/${foreign.id}`,undefined],
    ['GET','/api/articles',undefined],['GET','/api/articles/grouped',undefined],
    ['GET',`/api/sources/${a}/articles`,undefined],['GET','/api/reading-inbox',undefined],
  ] as const) {
    assert.equal((await app.inject({method,url,payload})).statusCode,401);
    assert.equal((await app.inject({method,url,payload,headers:{'x-forwarded-email':'other@example.test'}})).statusCode,403);
  }
  assert.equal((await get('/api/mutes')).headers['cache-control'],'no-store');
});

test('rule limit is owner-scoped, wildcard/control patterns rejected, existing rules remain editable',async()=>{
  for(const payload of [{kind:'word',value:'%'},{kind:'word',value:'_'},{kind:'word',value:'x\u0000y'},{kind:'section',value:'not a real section'},{kind:'word',value:'x',duration:'60years'}])
    assert.ok((await add(payload)).statusCode>=400,JSON.stringify(payload));
  const manual=(await db.source.create({data:{type:'manual',feedUrl:'https://manual.example',title:'Imported'}})).id;
  assert.equal((await add({kind:'source',value:String(manual)})).statusCode,422);
  await db.mute.createMany({data:Array.from({length:MAX_MUTE_RULES},(_,i)=>({userEmail:owner,kind:'word',value:`nonmatching-${i}`}))});
  await db.mute.create({data:{userEmail:'other@example.test',kind:'word',value:'other'}});
  assert.equal((await add({kind:'word',value:'new'})).statusCode,409);
  assert.equal((await add({kind:'word',value:'nonmatching-1',duration:'day'})).statusCode,200);
  // Full real SQL query against the maximum supported active filter count.
  assert.equal((await get('/api/articles')).statusCode,200);
  assert.equal((await get('/api/articles/grouped')).statusCode,200);
  assert.equal((await visible()).length,4);
  assert.equal(await db.mute.count({where:{userEmail:owner}}),MAX_MUTE_RULES);
});

test('bounded 100-rule automatic filtering removes noise before a real 50-item page and source counts', {timeout: 20000}, async t=>{
  await db.mute.createMany({data:Array.from({length:MAX_MUTE_RULES},(_,i)=>({userEmail:owner,kind:'word',value:`noise-marker-${String(i).padStart(3,'0')}`}))});
  await db.article.createMany({data:Array.from({length:1200},(_,i)=>({
    sourceId:a,title:i%2?`Interesting engineering ${i}`:`noise-marker-${String(i%100).padStart(3,'0')} ${i}`,
    canonicalUrl:`https://fixture.example/bounded/${i}`,status:'extracted',language:'eng',publishedAt:new Date(clock.getTime()+i),
  }))});
  const started=performance.now();
  const page=await get('/api/articles?limit=50');
  const grouped=await get('/api/articles/grouped');
  const source=await get(`/api/sources/${a}/articles?limit=20`);
  t.diagnostic(`Synthetic 100-rule / 1,204-article list + grouped + source query: ${Math.round(performance.now()-started)}ms`);
  assert.equal(page.statusCode,200);
  assert.equal(page.json().length,50);
  assert.ok(page.json().every((a:{title:string})=>!a.title.startsWith('noise-marker')));
  assert.equal(grouped.json().find((x:{id:number})=>x.id===a).articleCount,602);
  assert.equal(source.json().total,602);
  assert.equal(source.json().articles.length,20);
});

test('concurrent new rules cannot cross the owner rule cap',async()=>{
  await db.mute.createMany({data:Array.from({length:MAX_MUTE_RULES-1},(_,i)=>({userEmail:owner,kind:'word',value:`existing-rule-${i}`}))});
  const results=await Promise.all([add({kind:'word',value:'concurrent-one',duration:'day'}),add({kind:'word',value:'concurrent-two',duration:'day'})]);
  assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,409]);
  assert.equal(await db.mute.count({where:{userEmail:owner}}),MAX_MUTE_RULES);
});
