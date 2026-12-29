import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharedLink } from './shared-link.ts';

test('the link someone shared to Clean Reader, wherever the sharing app put it', () => {
  assert.equal(sharedLink({ url: 'https://example.com/a' }), 'https://example.com/a');
  assert.equal(sharedLink({ text: 'Worth reading: https://blog.example.com/post?id=3 via @someone' }), 'https://blog.example.com/post?id=3');
  assert.equal(sharedLink({ title: 'Post', text: 'https://example.com/b.' }), 'https://example.com/b');
  assert.equal(sharedLink({ url: '', text: 'no link here' }), null);
  assert.equal(sharedLink({}), null);
});
