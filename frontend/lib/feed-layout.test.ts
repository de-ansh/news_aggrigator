import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeedLayout } from './feed-layout.ts';

test('the compact reading list is default; only explicit card layout persists', () => {
  assert.equal(parseFeedLayout(null), 'list');
  assert.equal(parseFeedLayout('list'), 'list');
  assert.equal(parseFeedLayout('cards'), 'cards');
  assert.equal(parseFeedLayout('garbage'), 'list');
});
