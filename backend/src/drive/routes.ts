import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { decrypt, encrypt } from './crypto.js';

type TokenReply = { access_token: string; expires_in: number; refresh_token?: string };

/** The three Google OAuth calls, injectable so tests never reach Google. */
export type GoogleOAuth = {
  exchange: (code: string) => Promise<TokenReply>;
  refresh: (refreshToken: string) => Promise<TokenReply>;
  revoke: (refreshToken: string) => Promise<void>;
};

export type DriveConfig = { key: Buffer; clientId: string; authUrl: string; redirectUri: string };

const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export function googleOAuth(clientId: string, clientSecret: string, redirectUri: string): GoogleOAuth {
  const post = async (body: Record<string, string>) => {
    const res = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams(body), signal: AbortSignal.timeout(10_000) });
    const json = (await res.json().catch(() => ({}))) as TokenReply & { error?: string };
    if (!res.ok) throw Object.assign(new Error(`Google token endpoint: ${json.error ?? res.status}`), { invalidGrant: json.error === 'invalid_grant' });
    return json;
  };
  return {
    exchange: (code) => post({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    refresh: (refreshToken) => post({ refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token' }),
    revoke: async (refreshToken) => {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refreshToken)}`, { method: 'POST', signal: AbortSignal.timeout(10_000) }).catch(() => {});
    },
  };
}

const KEEP_MS = 2 * 60_000; // a handed-out token always has at least this long left

/**
 * Google Drive logins kept on the server: the browser signs in once (code flow, offline access), then asks here for
 * fresh 1-hour drive.file tokens. The refresh token is stored encrypted and never sent to the browser.
 */
export async function driveRoutes(fastify: FastifyInstance, opts: { db: PrismaClient; config: DriveConfig | null; google: GoogleOAuth }) {
  const { db, config, google } = opts;
  const issued = new Map<string, { token: string; expiresAt: number }>(); // userEmail -> current access token

  const hand = (email: string, r: TokenReply) => {
    const t = { token: r.access_token, expiresAt: Date.now() + r.expires_in * 1000 };
    issued.set(email, t);
    return { accessToken: t.token, expiresAt: t.expiresAt };
  };
  const forget = async (email: string) => {
    issued.delete(email);
    await db.driveLogin.deleteMany({ where: { userEmail: email } });
  };

  fastify.addHook('onRequest', async (request, reply) => {
    if (!request.userEmail) return reply.status(401).send({ error: 'Not signed in' });
  });

  fastify.get('/api/drive/status', async (request) => {
    if (!config) return { configured: false, connected: false };
    const row = await db.driveLogin.findUnique({ where: { userEmail: request.userEmail }, select: { userEmail: true } });
    return { configured: true, connected: Boolean(row), authUrl: config.authUrl, clientId: config.clientId, redirectUri: config.redirectUri };
  });

  fastify.post<{ Body: { code: string } }>(
    '/api/drive/connect',
    { schema: { body: { type: 'object', required: ['code'], additionalProperties: false, properties: { code: { type: 'string', minLength: 1, maxLength: 2000 } } } } },
    async (request, reply) => {
      if (!config) return reply.status(501).send({ error: 'Drive login is not set up on this server' });
      const r = await google.exchange(request.body.code).catch(() => null);
      if (!r) return reply.status(400).send({ error: 'Google did not accept the sign-in. Try again.' });
      if (!r.refresh_token) return reply.status(400).send({ error: 'Google did not grant offline access. Try again.' });
      const refreshToken = encrypt(r.refresh_token, config.key);
      await db.driveLogin.upsert({ where: { userEmail: request.userEmail }, create: { userEmail: request.userEmail, refreshToken }, update: { refreshToken } });
      return hand(request.userEmail, r);
    },
  );

  // fresh=1: the browser's token was refused by Drive, so don't hand the same one back.
  fastify.get<{ Querystring: { fresh?: string } }>('/api/drive/token', async (request, reply) => {
    if (!config) return reply.status(501).send({ error: 'Drive login is not set up on this server' });
    reply.header('Cache-Control', 'no-store');
    const email = request.userEmail;
    const current = issued.get(email);
    if (current && request.query.fresh !== '1' && current.expiresAt - Date.now() > KEEP_MS) return { accessToken: current.token, expiresAt: current.expiresAt };
    const row = await db.driveLogin.findUnique({ where: { userEmail: email } });
    if (!row) return reply.status(404).send({ error: 'Google Drive is not connected' });
    try {
      return hand(email, await google.refresh(decrypt(row.refreshToken, config.key)));
    } catch (e) {
      // Access withdrawn (or a key change made the token unreadable): forget it, so the app asks to connect again.
      if ((e as { invalidGrant?: boolean }).invalidGrant || (e as Error).message === 'Unknown token format' || (e as { code?: string }).code === 'ERR_CRYPTO_INVALID_AUTH_TAG') {
        await forget(email);
        return reply.status(404).send({ error: 'Google Drive is not connected' });
      }
      request.log.warn({ err: e }, 'Drive token refresh failed');
      return reply.status(502).send({ error: 'Google is not answering. Try again in a minute.' });
    }
  });

  fastify.delete('/api/drive/connect', async (request, reply) => {
    const row = await db.driveLogin.findUnique({ where: { userEmail: request.userEmail } });
    if (row && config) await google.revoke(decrypt(row.refreshToken, config.key)).catch(() => {});
    await forget(request.userEmail);
    return reply.status(204).send();
  });
}
