import { sqliteWrite } from '../lib/sqlite-write.js';
import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { decrypt, encrypt } from './crypto.js';

type TokenReply = { access_token: string; expires_in: number; refresh_token?: string; scope?: string };

/** The three Google OAuth calls, injectable so tests never reach Google. */
export type GoogleOAuth = {
  exchange: (code: string, verifier: string) => Promise<TokenReply>;
  refresh: (refreshToken: string) => Promise<TokenReply>;
  revoke: (refreshToken: string) => Promise<void>;
};

export type DriveConfig = { key: Buffer; clientId: string; authUrl: string; redirectUri: string };

const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export function googleOAuth(clientId: string, clientSecret: string, redirectUri: string): GoogleOAuth {
  const post = async (body: Record<string, string>) => {
    const res = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams(body), signal: AbortSignal.timeout(10_000) });
    const json = (await res.json().catch(() => ({}))) as TokenReply & { error?: string };
    if (!res.ok) throw Object.assign(new Error('Google token endpoint rejected request'), { invalidGrant: json.error === 'invalid_grant' });
    return json;
  };
  return {
    exchange: (code, verifier) => post({ code, code_verifier: verifier, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    refresh: (refreshToken) => post({ refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token' }),
    revoke: async (refreshToken) => {
      const response = await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: refreshToken }), signal: AbortSignal.timeout(10_000) });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        if (!(response.status === 400 && result.error === 'invalid_token')) throw new Error('Google revocation failed');
      }
    },
  };
}

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const LOGIN_TTL = 10 * 60_000;
const VERIFIED_FILE_PREFIX = 'drive.file|';
// Mark a scope-validated grant inside the encrypted envelope; old unmarked grants are verified on their first refresh.
const storeGrant = (token: string, key: Buffer) => encrypt(`${VERIFIED_FILE_PREFIX}${token}`, key);
function readGrant(box: string, key: Buffer): { token: string; scopeValidated: boolean } {
  const plain = decrypt(box, key);
  return plain.startsWith(VERIFIED_FILE_PREFIX)
    ? { token: plain.slice(VERIFIED_FILE_PREFIX.length), scopeValidated: true }
    : { token: plain, scopeValidated: false };
}

/** Never accept an access token with broader Drive privileges than the selected files grant. */
function validToken(r: TokenReply, scopeRequired: boolean): boolean {
  if (!r || typeof r.access_token !== 'string' || !r.access_token || !Number.isFinite(r.expires_in) || r.expires_in <= 0 || r.expires_in > 3600) return false;
  if (r.scope === undefined) return !scopeRequired; // refresh responses may omit the unchanged scope
  if (typeof r.scope !== 'string') return false;
  const scopes = new Set(r.scope.split(/\s+/).filter(Boolean));
  return scopes.size === 1 && scopes.has(DRIVE_SCOPE);
}

const KEEP_MS = 2 * 60_000; // a handed-out token always has at least this long left

/**
 * Google Drive logins kept on the server: the browser signs in once (code flow, offline access), then asks here for
 * fresh 1-hour drive.file tokens. The refresh token is stored encrypted and never sent to the browser.
 */
export async function driveRoutes(fastify: FastifyInstance, opts: { db: PrismaClient; config: DriveConfig | null; google: GoogleOAuth }) {
  const { db, config, google } = opts;
  const issued = new Map<string, { token: string; expiresAt: number }>(); // userEmail -> current access token

  const pending = new Map<string, { state: string; verifier: string; expiresAt: number }>();
  const inflight = new Map<string, Promise<unknown>>();
  // Serialize token lifecycle changes per owner: a refresh cannot restore a login after disconnect.
  function serialized<T>(email: string, action: () => Promise<T>): Promise<T> {
    const run = (inflight.get(email) ?? Promise.resolve()).catch(() => {}).then(action);
    inflight.set(email, run);
    return run.finally(() => { if (inflight.get(email) === run) inflight.delete(email); });
  }

  const hand = (email: string, r: TokenReply) => {
    const t = { token: r.access_token, expiresAt: Date.now() + r.expires_in * 1000 };
    issued.set(email, t);
    return { accessToken: t.token, expiresAt: t.expiresAt };
  };
  const forget = async (email: string) => {
    issued.delete(email);
    pending.delete(email);
    await db.driveLogin.deleteMany({ where: { userEmail: email } });
  };

  fastify.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!request.userEmail) return reply.status(401).send({ error: 'Not signed in' });
    const origin = request.headers.origin;
    if (config && origin && request.method !== 'GET' && origin !== new URL(config.redirectUri).origin) return reply.status(403).send({ error: 'Wrong origin' });
  });

  fastify.get('/api/drive/status', async (request) => {
    if (!config) return { configured: false, connected: false };
    const row = await db.driveLogin.findUnique({ where: { userEmail: request.userEmail }, select: { userEmail: true } });
    return { configured: true, connected: Boolean(row), authUrl: config.authUrl, clientId: config.clientId, redirectUri: config.redirectUri };
  });

  // A browser-generated state alone did not bind the authorization code to the authenticated session.
  // The server owns one short-lived, single-use PKCE verifier per reader. A restart safely requires a fresh login.
  fastify.post('/api/drive/start', async (request, reply) => {
    if (!config) return reply.status(501).send({ error: 'Drive login is not set up on this server' });
    const email = request.userEmail;
    return serialized(email, async () => {
      const state = randomBytes(32).toString('base64url');
      const verifier = randomBytes(32).toString('base64url');
      const now = Date.now();
      for (const [owner, flow] of pending) if (flow.expiresAt <= now) pending.delete(owner);
      if (!pending.has(email) && pending.size >= 128) return reply.status(429).send({ error: 'Too many pending Drive logins' });
      pending.set(email, { state, verifier, expiresAt: now + LOGIN_TTL });
      const url = new URL(config.authUrl);
      const params = {
        client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code',
        scope: DRIVE_SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false',
        login_hint: email, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      };
      for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
      return { state, authorizationUrl: url.toString() };
    });
  });

  fastify.post<{ Body: { code: string; state: string } }>(
    '/api/drive/connect',
    { schema: { body: { type: 'object', required: ['code', 'state'], additionalProperties: false, properties: { code: { type: 'string', minLength: 1, maxLength: 2000 }, state: { type: 'string', minLength: 43, maxLength: 43 } } } } },
    async (request, reply) => {
      if (!config) return reply.status(501).send({ error: 'Drive login is not set up on this server' });
      const email = request.userEmail;
      return serialized(email, async () => {
        const flow = pending.get(email);
        if (!flow || flow.state !== request.body.state || flow.expiresAt <= Date.now()) return reply.status(400).send({ error: 'Drive sign-in expired or did not match. Try again.' });
        pending.delete(email); // consume before contacting Google
        const r = await google.exchange(request.body.code, flow.verifier).catch(() => null);
        if (!r) return reply.status(400).send({ error: 'Google did not accept the sign-in. Try again.' });
        if (!validToken(r, true) || typeof r.refresh_token !== 'string' || !r.refresh_token) {
          return reply.status(400).send({ error: 'Google did not grant the requested offline file access. Try again.' });
        }
        const refreshToken = storeGrant(r.refresh_token, config.key);
        await sqliteWrite(db, tx => tx.driveLogin.upsert({ where: { userEmail: email }, create: { userEmail: email, refreshToken }, update: { refreshToken } }));
        return hand(email, r);
      });
    },
  );

  // fresh=1: the browser's token was refused by Drive, so don't hand the same one back.
  fastify.get<{ Querystring: { fresh?: string } }>('/api/drive/token', async (request, reply) => {
    if (!config) return reply.status(501).send({ error: 'Drive login is not set up on this server' });
    reply.header('Cache-Control', 'no-store');
    const email = request.userEmail;
    return serialized(email, async () => {
      const current = issued.get(email);
      if (current && request.query.fresh !== '1' && current.expiresAt - Date.now() > KEEP_MS) return { accessToken: current.token, expiresAt: current.expiresAt };
      issued.delete(email);
      const row = await db.driveLogin.findUnique({ where: { userEmail: email } });
      if (!row) return reply.status(404).send({ error: 'Google Drive is not connected' });
      let grant: ReturnType<typeof readGrant>;
      try { grant = readGrant(row.refreshToken, config.key); }
      catch { await forget(email); return reply.status(404).send({ error: 'Google Drive is not connected' }); }
      try {
        const r = await google.refresh(grant.token);
        if (!validToken(r, !grant.scopeValidated)) return reply.status(409).send({ error: 'Google Drive access needs to be reconnected with the requested file scope.' });
        const rotated = typeof r.refresh_token === 'string' && r.refresh_token ? r.refresh_token : null;
        if (!grant.scopeValidated || rotated) {
          await db.driveLogin.update({ where: { userEmail: email }, data: { refreshToken: storeGrant(rotated ?? grant.token, config.key) } });
        }
        return hand(email, r);
      } catch (e) {
        if ((e as { invalidGrant?: boolean }).invalidGrant) {
          await forget(email);
          return reply.status(404).send({ error: 'Google Drive is not connected' });
        }
        request.log.warn('Drive token refresh failed'); // never log provider payloads, URLs or errors carrying credentials
        return reply.status(502).send({ error: 'Google is not answering. Try again in a minute.' });
      }
    });
  });

  fastify.delete('/api/drive/connect', async (request, reply) => {
    const email = request.userEmail;
    return serialized(email, async () => {
      pending.delete(email);
      issued.delete(email);
      const row = await db.driveLogin.findUnique({ where: { userEmail: email } });
      if (row && config) {
        let refreshToken: string;
        try { refreshToken = readGrant(row.refreshToken, config.key).token; }
        catch { await forget(email); return reply.status(200).send({ revoked: false, message: 'Local login removed. Remove Clean Reader access in your Google Account to revoke the old grant.' }); }
        try { await google.revoke(refreshToken); }
        catch { return reply.status(502).send({ error: 'Google could not revoke access. Try disconnecting again.' }); }
      }
      await forget(email);
      return reply.status(204).send();
    });
  });
}
