import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedIdFromUrl } from './saved-articles.ts';

test('the article id is read from either stored address', () => {
  assert.equal(savedIdFromUrl('https://x.example/api/articles/42'), 42);
  assert.equal(savedIdFromUrl('https://x.example/article/42'), 42);
  assert.equal(savedIdFromUrl('https://x.example/api/articles/starred'), null);
});
