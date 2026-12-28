import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedPlan, savedIdFromUrl } from './saved-articles.ts';

test('a device keeps exactly the saved articles: new saves are fetched, unsaved ones dropped', () => {
  assert.deepEqual(savedPlan([1, 2, 3], [2, 3, 4, 5]), { fetch: [4, 5], drop: [1] });
  assert.deepEqual(savedPlan([], []), { fetch: [], drop: [] });
});

test('the article id is read from either stored address', () => {
  assert.equal(savedIdFromUrl('https://x.example/api/articles/42'), 42);
  assert.equal(savedIdFromUrl('https://x.example/article/42'), 42);
  assert.equal(savedIdFromUrl('https://x.example/api/articles/starred'), null);
});
