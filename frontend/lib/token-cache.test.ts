import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenStillValid } from './token-cache.ts';

test('a token needs more than a minute left to be reused', () => {
  const now = 1_800_000_000_000;
  assert.equal(tokenStillValid(now + 61_000, now), true);
  assert.equal(tokenStillValid(now + 60_000, now), false);
  assert.equal(tokenStillValid(now - 1, now), false);
});

test('renewal is scheduled from when the token expires, not from when the page got it', async () => {
  const { renewDelay } = await import('./token-cache.ts');
  const now = 1_800_000_000_000;
  assert.equal(renewDelay(now + 60 * 60_000, now), 55 * 60_000);
  assert.equal(renewDelay(now + 4 * 60_000, now), 0);
});
