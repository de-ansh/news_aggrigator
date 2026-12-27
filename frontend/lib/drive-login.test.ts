import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginUrl, acceptReply } from './drive-login.ts';

test('the sign-in asks for offline access to app-picked files and always shows consent (so Google issues the long-lived token)', () => {
  const u = new URL(loginUrl({ authUrl: 'https://accounts.google.com/o/oauth2/v2/auth', clientId: 'cid', redirectUri: 'https://app.example/drive/callback' }, 'st-1', 'me@example.com'));
  const q = Object.fromEntries(u.searchParams);
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.deepEqual(q, {
    client_id: 'cid',
    redirect_uri: 'https://app.example/drive/callback',
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.file',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    login_hint: 'me@example.com',
    state: 'st-1',
  });
});

test('a reply is accepted only from this site, for this sign-in', () => {
  const ok = { origin: 'https://app.example', data: { type: 'drive-login', code: 'c', state: 's' } };
  assert.deepEqual(acceptReply(ok, 'https://app.example', 's'), { code: 'c' });
  assert.equal(acceptReply({ ...ok, origin: 'https://evil.example' }, 'https://app.example', 's'), null);
  assert.equal(acceptReply({ ...ok, data: { ...ok.data, state: 'other' } }, 'https://app.example', 's'), null);
  assert.deepEqual(acceptReply({ ...ok, data: { type: 'drive-login', error: 'access_denied', state: 's' } }, 'https://app.example', 's'), { error: 'access_denied' });
  assert.equal(acceptReply({ ...ok, data: 'hello' }, 'https://app.example', 's'), null);
});
