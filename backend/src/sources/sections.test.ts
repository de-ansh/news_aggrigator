import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from '../test/temp-db.js';
import { installOwnerAuth } from '../owner-auth.js';
import { sectionRoutes } from './sections.js';

const temp = createTempDb();
const app = Fastify();
const owner = 'owner@example.test';
installOwnerAuth(app, owner);
await app.register(sectionRoutes, { db: temp.db });
after(async () => {
  await app.close();
  await temp.cleanup();
});

test('sections list their sources; the owner files a source under one, trimmed, or under none', async () => {
  const a = await temp.db.source.create({ data: { feedUrl: 'https://a.example/feed', title: 'A', section: 'Databases' } });
  const b = await temp.db.source.create({ data: { feedUrl: 'https://b.example/feed', title: 'B' } });
  await temp.db.source.create({ data: { feedUrl: 'https://c.example/feed', title: 'C', section: 'AI' } });
  const set = (id: number, section: string, email = owner) =>
    app.inject({ method: 'PATCH', url: `/api/sources/${id}/section`, headers: { 'x-forwarded-email': email }, payload: { section } });

  assert.equal((await set(b.id, '  Databases ')).statusCode, 200);
  const list = await app.inject({ method: 'GET', url: '/api/sections', headers: { 'x-forwarded-email': owner } });
  assert.deepEqual(list.json(), [{ name: 'AI', sources: 1 }, { name: 'Databases', sources: 2 }]);

  assert.equal((await set(a.id, '')).statusCode, 200);
  assert.equal((await temp.db.source.findUniqueOrThrow({ where: { id: a.id } })).section, '');
  assert.equal((await set(a.id, 'x', 'reader@example.test')).statusCode, 403);
  assert.equal((await set(99999, 'x')).statusCode, 404);
});
