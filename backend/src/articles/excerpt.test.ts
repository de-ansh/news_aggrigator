import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTempDb } from '../test/temp-db.js';
import { excerpt, excerpts } from './excerpt.js';

const temp = createTempDb();
after(() => temp.cleanup());

test('an excerpt is the first two sentences, cut at a word near 240 characters when they run long', () => {
  assert.equal(excerpt('  First one.  Second\n one!  Third one. '), 'First one. Second one!');
  assert.equal(excerpt('No full stop here'), 'No full stop here');
  const long = excerpt(`${'word '.repeat(80)}end.`);
  assert.ok(long.length <= 241 && long.endsWith('…') && !long.includes('wor…'), long);
  assert.equal(excerpt(''), '');
});

test('excerpts are read for many articles at once, by id', async () => {
  const source = await temp.db.source.create({ data: { feedUrl: 'https://a.example/feed', title: 'A' } });
  const a = await temp.db.article.create({ data: { sourceId: source.id, title: 'A', canonicalUrl: 'https://a.example/1', content: { create: { plainText: 'Hello there. More text. Even more.' } } } });
  const b = await temp.db.article.create({ data: { sourceId: source.id, title: 'B', canonicalUrl: 'https://a.example/2' } });
  const got = await excerpts(temp.db, [a.id, b.id]);
  assert.equal(got.get(a.id), 'Hello there. More text.');
  assert.equal(got.get(b.id), undefined);
  assert.equal((await excerpts(temp.db, [])).size, 0);
});
