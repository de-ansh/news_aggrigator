import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLoginStart, acceptReply } from './drive-login.ts';

const state = 's'.repeat(43);
const url = `https://accounts.google.com/o/oauth2/v2/auth?state=${state}&code_challenge_method=S256`;
test('accepts the server-issued state with an exact Google OAuth destination', () => {
  assert.deepEqual(parseLoginStart({ state, authorizationUrl: url }), { state, authorizationUrl: url });
  assert.equal(parseLoginStart({ state, authorizationUrl: url.replace('accounts.google.com', 'accounts.google.com.evil.test') }), null);
  assert.equal(parseLoginStart({ state: 'wrong', authorizationUrl: url }), null);
  assert.equal(parseLoginStart({ state, authorizationUrl: url.replace('S256', 'plain') }), null);
  assert.equal(parseLoginStart({ state, authorizationUrl: url.replace('/o/oauth2/v2/auth', '/other') }), null);
});

test('a reply is accepted only from this site and popup, for this sign-in', () => {
  const popup = {};
  const ok = { source: popup, origin: 'https://app.example', data: { type: 'drive-login', code: 'c', state: 's' } };
  const accept = (e: { source: unknown; origin: string; data: unknown }) => acceptReply(e, 'https://app.example', 's', popup);
  assert.deepEqual(accept(ok), { code: 'c' });
  assert.equal(accept({ ...ok, source: {} }), null);
  assert.equal(accept({ ...ok, origin: 'https://evil.example' }), null);
  assert.equal(accept({ ...ok, data: { ...ok.data, state: 'other' } }), null);
  assert.deepEqual(accept({ ...ok, data: { type: 'drive-login', error: 'access_denied', state: 's' } }), { error: 'access_denied' });
  assert.equal(accept({ ...ok, data: 'hello' }), null);
});
