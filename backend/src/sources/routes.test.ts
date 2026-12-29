import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from '../test/temp-db.js';
import { installOwnerAuth } from '../owner-auth.js';
import { sourceToolRoutes } from './routes.js';

const temp = createTempDb();
const app = Fastify();
const owner = 'owner@example.test';
const headers = { 'x-forwarded-email': owner };
installOwnerAuth(app, owner);
await app.register(sourceToolRoutes, { db: temp.db, get: async () => new Response('nope', { status: 404 }) });
after(async () => {
  await app.close();
  await temp.cleanup();
});

test('OPML import adds new feeds only; export lists web feeds, not saved-article folders', async () => {
  await temp.db.source.create({ data: { type: 'rss', feedUrl: 'https://a.example.com/feed', title: 'A' } });
  await temp.db.source.create({ data: { type: 'manual', feedUrl: 'manual:links', title: 'Saved links' } });
  const opml = '<opml version="2.0"><body><outline text="A again" xmlUrl="https://a.example.com/feed"/><outline text="Databases"><outline text="B" xmlUrl="https://b.example.com/rss"/></outline></body></opml>';
  const r = await app.inject({ method: 'POST', url: '/api/sources/opml', headers, payload: { opml } });
  assert.deepEqual(r.json(), { added: 1, skipped: 1 });
  assert.equal((await temp.db.source.findUniqueOrThrow({ where: { feedUrl: 'https://a.example.com/feed' } })).title, 'A');
  assert.equal((await temp.db.source.findUniqueOrThrow({ where: { feedUrl: 'https://b.example.com/rss' } })).section, 'Databases');
  const out = await app.inject({ method: 'GET', url: '/api/sources/opml', headers });
  assert.match(out.headers['content-type'] as string, /^text\/x-opml/);
  assert.match(out.headers['content-disposition'] as string, /attachment; filename="clean-reader-subscriptions.opml"/);
  assert.match(out.body, /xmlUrl="https:\/\/b.example.com\/rss"/);
  assert.doesNotMatch(out.body, /manual:/);
});

test('finding a feed that isn’t there, a bad OPML file, and anyone but the owner are refused', async () => {
  assert.equal((await app.inject({ method: 'POST', url: '/api/sources/find', headers, payload: { address: 'https://nofeed.example' } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'POST', url: '/api/sources/opml', headers, payload: { opml: 'hello' } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'GET', url: '/api/sources/opml', headers: { 'x-forwarded-email': 'x@example.test' } })).statusCode, 403);
});
