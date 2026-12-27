import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import Fastify, { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { createTempDb } from '../test/temp-db.js';
import { decrypt, encrypt } from './crypto.js';
import { driveRoutes, type GoogleOAuth } from './routes.js';

const key = randomBytes(32);

test('tokens are encrypted, and a changed ciphertext or wrong key is refused', () => {
  const box = encrypt('1//refresh-token', key);
  assert.ok(!box.includes('refresh-token'));
  assert.equal(decrypt(box, key), '1//refresh-token');
  assert.throws(() => decrypt(box.slice(0, -2) + (box.endsWith('A') ? 'BB' : 'AA'), key));
  assert.throws(() => decrypt(box, randomBytes(32)));
});

let db: PrismaClient;
let cleanup: () => Promise<void>;
let app: FastifyInstance;
let off: FastifyInstance;
const calls: string[] = [];
let refreshResult: { access_token: string; expires_in: number } | 'invalid_grant' = { access_token: 'fresh', expires_in: 3600 };
let exchangeResult: { access_token: string; expires_in: number; refresh_token?: string } = { access_token: 'first', expires_in: 3600, refresh_token: 'R1' };

const google: GoogleOAuth = {
  exchange: async (code) => (calls.push(`exchange:${code}`), exchangeResult),
  refresh: async (rt) => {
    calls.push(`refresh:${rt}`);
    if (refreshResult === 'invalid_grant') throw Object.assign(new Error('invalid_grant'), { invalidGrant: true });
    return refreshResult;
  },
  revoke: async (rt) => void calls.push(`revoke:${rt}`),
};

const build = async (configured: boolean) => {
  const a = Fastify();
  a.decorateRequest('userEmail', '');
  a.addHook('onRequest', async (request) => {
    request.userEmail = String(request.headers['x-user'] ?? '');
  });
  await a.register(driveRoutes, { db, config: configured ? { key, clientId: 'id', authUrl: 'https://accounts.example/auth', redirectUri: 'https://app.example/drive/callback' } : null, google });
  await a.ready();
  return a;
};

before(async () => {
  ({ db, cleanup } = createTempDb());
  app = await build(true);
  off = await build(false);
});
after(async () => {
  await app.close();
  await off.close();
  await cleanup();
});
beforeEach(async () => {
  await db.driveLogin.deleteMany();
  calls.length = 0;
  refreshResult = { access_token: 'fresh', expires_in: 3600 };
  exchangeResult = { access_token: 'first', expires_in: 3600, refresh_token: 'R1' };
});

const A = { 'x-user': 'a@example.test' };
const B = { 'x-user': 'b@example.test' };
const req = (a: FastifyInstance, method: 'GET' | 'POST' | 'DELETE', url: string, headers = A, payload?: unknown) => a.inject({ method, url, headers, payload: payload as never });

test('not configured: status says so and nothing else works', async () => {
  assert.deepEqual((await req(off, 'GET', '/api/drive/status')).json(), { configured: false, connected: false });
  assert.equal((await req(off, 'GET', '/api/drive/token')).statusCode, 501);
  assert.equal((await req(off, 'POST', '/api/drive/connect', A, { code: 'c' })).statusCode, 501);
});

test('connecting stores the refresh token encrypted and returns a token to use now', async () => {
  const res = await req(app, 'POST', '/api/drive/connect', A, { code: 'code-1' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().accessToken, 'first');
  const row = await db.driveLogin.findUnique({ where: { userEmail: 'a@example.test' } });
  assert.ok(row && !row.refreshToken.includes('R1') && decrypt(row.refreshToken, key) === 'R1');
  assert.deepEqual((await req(app, 'GET', '/api/drive/status')).json(), { configured: true, connected: true, authUrl: 'https://accounts.example/auth', clientId: 'id', redirectUri: 'https://app.example/drive/callback' });
});

test('a code that brings no refresh token is refused, so nothing half-connected is stored', async () => {
  exchangeResult = { access_token: 'first', expires_in: 3600 };
  assert.equal((await req(app, 'POST', '/api/drive/connect', A, { code: 'code-1' })).statusCode, 400);
  assert.equal(await db.driveLogin.count(), 0);
});

test('a token is handed out without asking Google again while it has time left', async () => {
  await req(app, 'POST', '/api/drive/connect', A, { code: 'code-1' });
  const t1 = (await req(app, 'GET', '/api/drive/token')).json();
  assert.equal(t1.accessToken, 'first'); // from connect, still fresh
  assert.equal(calls.filter((c) => c.startsWith('refresh')).length, 0);
});

test('each user gets only their own token; someone never connected gets 404', async () => {
  await req(app, 'POST', '/api/drive/connect', A, { code: 'code-1' });
  assert.equal((await req(app, 'GET', '/api/drive/token', B)).statusCode, 404);
  assert.equal((await req(app, 'GET', '/api/drive/token', { 'x-user': '' })).statusCode, 401);
});

test('a withdrawn grant forgets the login, so the app asks to connect again', async () => {
  await req(app, 'POST', '/api/drive/connect', B, { code: 'code-b' });
  refreshResult = 'invalid_grant';
  // B's token from connect is cached; a forced refresh (expired cache) hits Google.
  const res = await req(app, 'GET', '/api/drive/token?fresh=1', B);
  assert.equal(res.statusCode, 404);
  assert.equal(await db.driveLogin.count(), 0);
});

test('fresh=1 refreshes (after Drive said 401); disconnect revokes and deletes', async () => {
  await req(app, 'POST', '/api/drive/connect', A, { code: 'code-1' });
  assert.equal((await req(app, 'GET', '/api/drive/token?fresh=1')).json().accessToken, 'fresh');
  assert.equal((await req(app, 'DELETE', '/api/drive/connect')).statusCode, 204);
  assert.ok(calls.includes('revoke:R1'));
  assert.equal(await db.driveLogin.count(), 0);
  assert.equal((await req(app, 'GET', '/api/drive/token')).statusCode, 404);
});
