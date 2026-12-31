import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from './test/temp-db.js';
import { explainRoutes } from './explain.js';
import { explainAhead, activity } from './explain-ahead.js';

// Fictional text only.
const temp = createTempDb();
after(async () => { await temp.cleanup(); });
const owner = 'owner@example.test';
const words = (n: number) => Array.from({ length: Math.ceil(n / 10) }, (_, i) => `The fictional pool ceiling step ${i} was raised on every node again.`).join(' ');
const feed = await temp.db.source.create({ data: { title: 'Fictional feed', feedUrl: 'https://example.test/rss' } });
const pm = await temp.db.source.create({ data: { title: 'Postmortems: Fictional', feedUrl: 'https://example.test/pm', section: 'Postmortems' } });
const add = (title: string, wordCount: number, sourceId = feed.id, extra: object = {}) => temp.db.article.create({ data: {
  sourceId, title, canonicalUrl: 'https://example.test/' + title.replace(/\W/g, '-'), status: 'extracted', publishedAt: new Date('2026-01-01'),
  content: { create: { plainText: words(wordCount), wordCount } }, ...extra } });

const plain = await add('Plain long article', 2000);
const opened = await add('Opened long article', 2000, feed.id, { progress: { create: { userEmail: owner, fraction: 0.2, updatedAt: new Date() } } });
const short = await add('Saved but short', 120, feed.id, { states: { create: { userEmail: owner, isStarred: true } } });
const postmortem = await add('A fictional postmortem', 600, pm.id);
const saved = await add('Saved article', 800, feed.id, { states: { create: { userEmail: owner, isStarred: true } } });

const embed = async (inputs: string[]) => inputs.map(() => [1, 0]);
let prepare: ((id: number) => Promise<boolean>) | undefined;
const app = Fastify();
await app.register(explainRoutes, { db: temp.db, embed, write: null, ahead: (p) => { prepare = p; } });
await app.ready();

test('prepares saved articles first, then postmortems, then long ones you opened; never short or unopened ones', async () => {
  let quiet = true;
  const tick = explainAhead({ db: temp.db, prepare: prepare!, isQuiet: () => quiet });
  assert.equal(await tick(), saved.id);
  assert.ok(await temp.db.articleExplanation.findUnique({ where: { articleId: saved.id } }), 'saved for Explain to open at once');
  assert.equal(await tick(), postmortem.id);
  quiet = false;
  assert.equal(await tick(), null, 'waits while someone is using the app');
  quiet = true;
  assert.equal(await tick(), opened.id);
  assert.equal(await tick(), null, 'nothing else is worth preparing');
  for (const id of [plain.id, short.id]) assert.equal(await temp.db.articleExplanation.findUnique({ where: { articleId: id } }), null);
});

test('an article that cannot be explained is not tried again on every tick', async () => {
  const broken = await add('Saved but unexplainable', 900, feed.id, { states: { create: { userEmail: owner, isStarred: true } } });
  let tries = 0;
  const tick = explainAhead({ db: temp.db, prepare: async () => { tries++; return false; }, isQuiet: () => true });
  assert.equal(await tick(), broken.id);
  assert.equal(await tick(), null);
  assert.equal(tries, 1);
});

test('activity: quiet only after a pause', () => {
  activity.note(1_000);
  assert.equal(activity.quietFor(120_000, 60_000), false);
  assert.equal(activity.quietFor(120_000, 200_000), true);
});
