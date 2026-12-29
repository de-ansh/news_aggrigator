import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import Fastify, { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { createTempDb } from '../test/temp-db.js';
import { decrypt, encrypt } from './crypto.js';
import { driveRoutes, googleOAuth, type GoogleOAuth } from './routes.js';

const key = randomBytes(32);
const scope = 'https://www.googleapis.com/auth/drive.file';
let observedVerifier = '';
let rejectRevoke = false;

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
let refreshResult: { access_token: string; expires_in: number; refresh_token?: string; scope?: string } | 'invalid_grant' = { access_token: 'fresh', expires_in: 3600 };
let exchangeResult: { access_token: string; expires_in: number; refresh_token?: string; scope?: string } = { access_token: 'first', expires_in: 3600, refresh_token: 'R1', scope };

const google: GoogleOAuth = {
  exchange: async (code, verifier) => (calls.push(`exchange:${code}`), observedVerifier = verifier, exchangeResult),
  refresh: async (rt) => {
    calls.push(`refresh:${rt}`);
    if (refreshResult === 'invalid_grant') throw Object.assign(new Error('invalid_grant'), { invalidGrant: true });
    return refreshResult;
  },
  revoke: async (rt) => { calls.push(`revoke:${rt}`); if (rejectRevoke) throw new Error('temporary'); },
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
  await app.close();
  app = await build(true);
  await db.driveLogin.deleteMany();
  rejectRevoke = false;
  observedVerifier = '';
  calls.length = 0;
  refreshResult = { access_token: 'fresh', expires_in: 3600 };
  exchangeResult = { access_token: 'first', expires_in: 3600, refresh_token: 'R1', scope };
});

const A = { 'x-user': 'a@example.test' };
const B = { 'x-user': 'b@example.test' };
const req = (a: FastifyInstance, method: 'GET' | 'POST' | 'DELETE', url: string, headers: Record<string, string> = A, payload?: unknown) => a.inject({ method, url, headers, payload: payload as never });

const begin = async (headers = A) => (await req(app, 'POST', '/api/drive/start', headers)).json();
const connect = async (headers = A, code = 'code-1') => req(app, 'POST', '/api/drive/connect', headers, { code, state: (await begin(headers)).state });

test('not configured: status says so and nothing else works', async () => {
  assert.deepEqual((await req(off, 'GET', '/api/drive/status')).json(), { configured: false, connected: false });
  assert.equal((await req(off, 'GET', '/api/drive/token')).statusCode, 501);
  assert.equal((await req(off, 'POST', '/api/drive/connect', A, { code: 'c', state: 's'.repeat(43) })).statusCode, 501);
});

test('connecting stores the refresh token encrypted and returns a token to use now', async () => {
  const res = await connect();
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().accessToken, 'first');
  const row = await db.driveLogin.findUnique({ where: { userEmail: 'a@example.test' } });
  assert.ok(row);
  // Random authenticated ciphertext can coincidentally contain short plaintext substrings.
  // Check the stored envelope, exact decryption and authentication instead.
  assert.notEqual(row.refreshToken, 'drive.file|R1');
  assert.match(row.refreshToken, /^v1:[A-Za-z0-9+/]+={0,2}$/);
  assert.equal(Buffer.from(row.refreshToken.slice(3), 'base64').length, 28 + Buffer.byteLength('drive.file|R1'));
  assert.equal(decrypt(row.refreshToken, key), 'drive.file|R1');
  assert.throws(() => decrypt(row.refreshToken, randomBytes(32)));
  assert.deepEqual((await req(app, 'GET', '/api/drive/status')).json(), { configured: true, connected: true, authUrl: 'https://accounts.example/auth', clientId: 'id', redirectUri: 'https://app.example/drive/callback' });
});

test('a code that brings no refresh token is refused, so nothing half-connected is stored', async () => {
  exchangeResult = { access_token: 'first', expires_in: 3600, scope };
  assert.equal((await connect()).statusCode, 400);
  assert.equal(await db.driveLogin.count(), 0);
});

test('a token is handed out without asking Google again while it has time left', async () => {
  await connect();
  const t1 = (await req(app, 'GET', '/api/drive/token')).json();
  assert.equal(t1.accessToken, 'first'); // from connect, still fresh
  assert.equal(calls.filter((c) => c.startsWith('refresh')).length, 0);
});

test('each user gets only their own token; someone never connected gets 404', async () => {
  await connect();
  assert.equal((await req(app, 'GET', '/api/drive/token', B)).statusCode, 404);
  assert.equal((await req(app, 'GET', '/api/drive/token', { 'x-user': '' })).statusCode, 401);
});

test('a withdrawn grant forgets the login, so the app asks to connect again', async () => {
  await connect(B, 'code-b');
  refreshResult = 'invalid_grant';
  // B's token from connect is cached; a forced refresh (expired cache) hits Google.
  const res = await req(app, 'GET', '/api/drive/token?fresh=1', B);
  assert.equal(res.statusCode, 404);
  assert.equal(await db.driveLogin.count(), 0);
});

test('fresh=1 refreshes (after Drive said 401); disconnect revokes and deletes', async () => {
  await connect();
  assert.equal((await req(app, 'GET', '/api/drive/token?fresh=1')).json().accessToken, 'fresh');
  assert.equal((await req(app, 'DELETE', '/api/drive/connect')).statusCode, 204);
  assert.ok(calls.includes('revoke:R1'));
  assert.equal(await db.driveLogin.count(), 0);
  assert.equal((await req(app, 'GET', '/api/drive/token')).statusCode, 404);
});


test('authorization URL is narrow-scope, server-bound and single-use', async () => {
  const started = await begin();
  const url = new URL(started.authorizationUrl);
  assert.equal(url.searchParams.get('scope'), scope);
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('include_granted_scopes'), 'false');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('state'), started.state);
  const payload = { code: 'one-time-code', state: started.state };
  assert.equal((await req(app, 'POST', '/api/drive/connect', B, payload)).statusCode, 400);
  assert.equal((await req(app, 'POST', '/api/drive/connect', A, { ...payload, state: 'x'.repeat(43) })).statusCode, 400);
  assert.equal(calls.length, 0);
  const res = await req(app, 'POST', '/api/drive/connect', A, payload);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(createHash('sha256').update(observedVerifier).digest('base64url'), url.searchParams.get('code_challenge'));
  assert.equal((await req(app, 'POST', '/api/drive/connect', A, payload)).statusCode, 400);
  assert.equal(calls.length, 1);
});

test('new flow invalidates the previous flow and cross-site mutations are refused', async () => {
  const previous = await begin();
  const current = await begin();
  assert.equal((await req(app, 'POST', '/api/drive/start', { ...A, origin: 'https://other.example' })).statusCode, 403);
  assert.equal((await req(app, 'POST', '/api/drive/connect', A, { code: 'c', state: previous.state })).statusCode, 400);
  assert.equal((await req(app, 'POST', '/api/drive/connect', A, { code: 'c', state: current.state })).statusCode, 200);
  assert.equal((await req(app, 'DELETE', '/api/drive/connect', { ...A, origin: 'https://other.example' })).statusCode, 403);
});

test('rejects a broader scope or a missing scope, leaves no credential stored', async () => {
  exchangeResult.scope = `${scope} https://www.googleapis.com/auth/drive`;
  assert.equal((await connect()).statusCode, 400);
  delete exchangeResult.scope;
  assert.equal((await connect()).statusCode, 400);
  assert.equal(await db.driveLogin.count(), 0);
});

test('a restart refreshes from encrypted persistent storage; rotated refresh tokens are stored', async () => {
  await connect();
  await app.close();
  app = await build(true);
  refreshResult = { access_token: 'after-restart', expires_in: 3600, refresh_token: 'R2' };
  const res = await req(app, 'GET', '/api/drive/token');
  assert.equal(res.json().accessToken, 'after-restart');
  assert.equal(res.headers['cache-control'], 'no-store');
  const row = await db.driveLogin.findUniqueOrThrow({ where: { userEmail: A['x-user'] } });
  assert.equal(decrypt(row.refreshToken, key), 'drive.file|R2');
  assert.ok(calls.includes('refresh:R1'));
  await req(app, 'DELETE', '/api/drive/connect');
  assert.ok(calls.includes('revoke:R2'));
});

test('revocation failure reports retry instead of pretending to disconnect', async () => {
  await connect();
  rejectRevoke = true;
  assert.equal((await req(app, 'DELETE', '/api/drive/connect')).statusCode, 502);
  assert.equal(await db.driveLogin.count(), 1);
  rejectRevoke = false;
  assert.equal((await req(app, 'DELETE', '/api/drive/connect')).statusCode, 204);
  assert.equal(await db.driveLogin.count(), 0);
});

test('damaged stored credential can be disconnected with an honest warning', async () => {
  await connect();
  await db.driveLogin.update({ where: { userEmail: A['x-user'] }, data: { refreshToken: 'bad-value' } });
  const res = await req(app, 'DELETE', '/api/drive/connect');
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().revoked, false);
  assert.equal(await db.driveLogin.count(), 0);
  assert.equal((await req(app, 'GET', '/api/drive/token')).statusCode, 404);
});


test('expired flow is refused without exchange', async (t) => {
  const started = await begin();
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 11 * 60_000);
  assert.equal((await req(app, 'POST', '/api/drive/connect', A, { code: 'c', state: started.state })).statusCode, 400);
  assert.equal(calls.length, 0);
});

test('a legacy grant is verified before use and never hands out unknown or broader scopes', async () => {
  const email = A['x-user'];
  await db.driveLogin.create({ data: { userEmail: email, refreshToken: encrypt('legacy', key) } });
  refreshResult = { access_token: 'bad', expires_in: 3600 };
  assert.equal((await req(app, 'GET', '/api/drive/token')).statusCode, 409);
  refreshResult = { access_token: 'bad', expires_in: 3600, scope: 'https://www.googleapis.com/auth/drive' };
  assert.equal((await req(app, 'GET', '/api/drive/token')).statusCode, 409);
  refreshResult = { access_token: 'validated', expires_in: 3600, scope };
  assert.equal((await req(app, 'GET', '/api/drive/token')).json().accessToken, 'validated');
  const row = await db.driveLogin.findUniqueOrThrow({ where: { userEmail: email } });
  assert.equal(decrypt(row.refreshToken, key), 'drive.file|legacy');
});

test('parallel renewal coalesces and disconnect leaves no cached or persisted grant', async () => {
  await connect();
  await app.close(); app = await build(true);
  const renewed = await Promise.all([req(app, 'GET', '/api/drive/token'), req(app, 'GET', '/api/drive/token')]);
  assert.ok(renewed.every(r => r.statusCode === 200 && r.json().accessToken === 'fresh'));
  assert.equal(calls.filter(c => c.startsWith('refresh:')).length, 1);
  assert.equal((await req(app, 'DELETE', '/api/drive/connect')).statusCode, 204);
  assert.equal((await req(app, 'GET', '/api/drive/token')).statusCode, 404);
});


test('Google exchanges PKCE and revokes via form body rather than a URL containing a credential', async (t) => {
  const requests: { url: string; body: URLSearchParams }[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    requests.push({ url: input, body: init.body as URLSearchParams });
    return new Response(JSON.stringify({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600, scope }), { status: 200 });
  });
  const oauth = googleOAuth('client', 'fictional-secret', 'https://app.example/drive/callback');
  await oauth.exchange('fictional-code', 'fictional-verifier');
  await oauth.refresh('fictional-refresh');
  await oauth.revoke('fictional-refresh');
  assert.deepEqual(requests.map(r => r.url), ['https://oauth2.googleapis.com/token', 'https://oauth2.googleapis.com/token', 'https://oauth2.googleapis.com/revoke']);
  assert.equal(requests[0]!.body.get('code_verifier'), 'fictional-verifier');
  assert.equal(requests[0]!.body.get('grant_type'), 'authorization_code');
  assert.equal(requests[1]!.body.get('grant_type'), 'refresh_token');
  assert.equal(requests[2]!.body.get('token'), 'fictional-refresh');
});
