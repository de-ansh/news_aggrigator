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

test('a saved Drive token is reused only for the same user and while it is still valid', async () => {
  const { readStoredToken } = await import('./token-cache.ts');
  const now = 1_800_000_000_000;
  const saved = JSON.stringify({ email: 'a@example.com', token: 'tok', expiresAt: now + 30 * 60_000 });
  assert.deepEqual(readStoredToken(saved, 'a@example.com', now), { token: 'tok', expiresAt: now + 30 * 60_000 });
  assert.equal(readStoredToken(saved, 'b@example.com', now), null); // another user on the same browser
  assert.equal(readStoredToken(saved, 'a@example.com', now + 30 * 60_000), null); // expired
  assert.equal(readStoredToken(null, 'a@example.com', now), null);
  assert.equal(readStoredToken('not json', 'a@example.com', now), null);
  assert.equal(readStoredToken('{"email":"a@example.com"}', 'a@example.com', now), null);
});
