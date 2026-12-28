'use client';

import { MIME, PICKER_MIME_TYPES, pickedFormat } from './book-formats.ts';
import { isRateLimited } from './drive-errors';
import { readStoredToken, tokenStillValid } from './token-cache';
import { acceptReply, loginUrl, type LoginConfig } from './drive-login';

// Google Drive access: the browser uses short-lived drive.file tokens for the Picker and for downloads straight from the
// Drive API; the backend never sees a book. When the server keeps the user's Drive login (backend/src/drive/), tokens
// come from /api/drive/token without asking Google; otherwise from Google Identity Services, about once an hour.

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

// Referenced literally so Next.js inlines them at build time.
const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_API_KEY ?? '';
const APP_ID = process.env.NEXT_PUBLIC_GOOGLE_APP_ID ?? '';

// Google's script globals ship without types; only the few calls below are used.
declare global {
  interface Window {
    google?: any;
    gapi?: any;
  }
}

export class DriveAuthError extends Error {}
export class DriveMissingError extends Error {}
export class DriveBusyError extends Error {}

const BUSY = 'Google Drive is busy right now. Try again in a minute.';

export type PickedBook = { driveFileId: string; title: string; mimeType: string };

export function googleConfigured(): boolean {
  return Boolean(CLIENT_ID && API_KEY && APP_ID);
}

const scripts = new Map<string, Promise<void>>();
function loadScript(src: string): Promise<void> {
  if (!scripts.has(src)) {
    scripts.set(
      src,
      new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = src;
        el.async = true;
        el.onload = () => resolve();
        el.onerror = () => {
          scripts.delete(src);
          reject(new Error(`Could not load ${src}`));
        };
        document.head.appendChild(el);
      }),
    );
  }
  return scripts.get(src)!;
}

let cached: { token: string; expiresAt: number } | null = null;
// Saved in the browser too, so a reload, a new tab or a phone reopening a discarded tab doesn't ask Google again.
// Tied to the signed-in email and cleared on sign-out. A drive.file token readable by page scripts for up to an hour;
// the long-lived login, when there is one, stays on the server.
const STORE_KEY = 'reader.driveToken';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
type ServerDrive = { configured: false } | ({ configured: true; connected: boolean } & LoginConfig);
let server: ServerDrive | null = null; // what /api/drive/status said, once asked
let refused = false; // Drive refused the current token: the next server token must be a fresh one

const remember = (email: string, token: string, expiresAt: number) => {
  cached = { token, expiresAt };
  localStorage.setItem(STORE_KEY, JSON.stringify({ email, ...cached }));
  return token;
};

/** A token from the server-kept Drive login, or null when there is none (not set up, or never connected). */
let asking: Promise<void> | null = null; // one status request shared by everything asking at page load
async function loadStatus(): Promise<ServerDrive | null> {
  if (!server)
    await (asking ??= fetch(`${API_BASE}/api/drive/status`, { cache: 'no-store' })
      .then(async (res) => {
        if (res.ok) server = await res.json(); // offline or old server: not remembered, asked again next time
      })
      .catch(() => {})
      .finally(() => (asking = null)));
  return server;
}

async function serverToken(email: string): Promise<string | null> {
  await loadStatus();
  if (!server?.configured || !server.connected) return null;
  const res = await fetch(`${API_BASE}/api/drive/token${refused ? '?fresh=1' : ''}`, { cache: 'no-store' }).catch(() => null);
  if (res?.status === 404) server = { ...server, connected: false };
  if (!res?.ok) return null;
  refused = false;
  const t: { accessToken: string; expiresAt: number } = await res.json();
  return remember(email, t.accessToken, t.expiresAt);
}

/**
 * Without any popup: the token this browser holds, or one from the server-kept login. null if neither exists, so
 * pages can fill covers and open books on load, and show "Connect" only when needed.
 */
export async function quietDriveToken(email: string): Promise<string | null> {
  if (!cached) cached = readStoredToken(localStorage.getItem(STORE_KEY), email, Date.now());
  if (cached && tokenStillValid(cached.expiresAt, Date.now())) return cached.token;
  return serverToken(email);
}

/** Google's sign-in in a popup (opened by the caller, inside the tap), then the server stores the login. */
function serverLogin(win: Window, config: LoginConfig, email: string): Promise<string> {
  const state = crypto.randomUUID();
  win.location.href = loginUrl(config, state, email);
  return new Promise((resolve, reject) => {
    const done = () => {
      window.removeEventListener('message', onMessage);
      clearInterval(watch);
    };
    const onMessage = async (e: MessageEvent) => {
      const reply = acceptReply(e, window.location.origin, state);
      if (!reply) return;
      done();
      win.close();
      if ('error' in reply) return reject(new DriveAuthError(reply.error === 'access_denied' ? 'Google Drive access was not granted' : 'Google Drive sign-in failed'));
      const res = await fetch(`${API_BASE}/api/drive/connect`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: reply.code }) }).catch(() => null);
      if (!res?.ok) return reject(new DriveAuthError((await res?.json().catch(() => null))?.error ?? 'Could not connect Google Drive'));
      const t: { accessToken: string; expiresAt: number } = await res.json();
      if (server?.configured) server = { ...server, connected: true };
      resolve(remember(email, t.accessToken, t.expiresAt));
    };
    // Closed without finishing (the reader changed their mind).
    const watch = setInterval(() => {
      if (win.closed) {
        done();
        reject(new DriveAuthError('Google Drive sign-in was closed'));
      }
    }, 500);
    window.addEventListener('message', onMessage);
  });
}

/** Disconnect: the server forgets (and revokes) the Drive login; this browser forgets its token. */
export async function disconnectDrive(): Promise<void> {
  await fetch(`${API_BASE}/api/drive/connect`, { method: 'DELETE' });
  if (server?.configured) server = { ...server, connected: false };
  clearDriveToken();
}

/** Whether the server keeps this user's Drive login. */
export async function driveLoginState(): Promise<'connected' | 'not-connected' | 'not-available'> {
  await loadStatus();
  if (!server?.configured) return 'not-available';
  return server.connected ? 'connected' : 'not-connected';
}

/**
 * A drive.file access token for the signed-in user, asking the user only if needed. Call it from a tap: Safari allows
 * a popup only straight from one, so when the server-kept login is known to be missing, the popup opens first.
 */
export async function getDriveToken(loginHint: string): Promise<string> {
  if (!cached) cached = readStoredToken(localStorage.getItem(STORE_KEY), loginHint, Date.now());
  if (cached && tokenStillValid(cached.expiresAt, Date.now())) return cached.token;
  const needLogin = server?.configured && !server.connected;
  const win = needLogin ? window.open('about:blank', 'drive-login', 'width=500,height=650') : null;
  if (!needLogin) {
    const t = await serverToken(loginHint);
    if (t) return t;
  }
  if (server?.configured) {
    const popup = win ?? window.open('about:blank', 'drive-login', 'width=500,height=650');
    if (!popup) throw new DriveAuthError('Allow pop-ups for this site to connect Google Drive');
    return serverLogin(popup, server, loginHint);
  }
  await loadScript('https://accounts.google.com/gsi/client');
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: DRIVE_SCOPE,
      login_hint: loginHint,
      callback: (res: { access_token?: string; expires_in?: number; error?: string }) => {
        if (!res.access_token) return reject(new DriveAuthError(res.error || 'Google Drive access was not granted'));
        resolve(remember(loginHint, res.access_token, Date.now() + (res.expires_in ?? 3600) * 1000));
      },
      error_callback: (err: { type?: string }) => reject(new DriveAuthError(err.type || 'Google Drive sign-in failed')),
    });
    // '' shows Google's consent screen only when it is needed (first time, or access was withdrawn); 'consent' forced it every time.
    client.requestAccessToken({ prompt: '' });
  });
}

/** The Drive token this browser already holds for this user, without asking Google. null if there is none. */
export function savedDriveToken(email: string): string | null {
  if (!cached) cached = readStoredToken(localStorage.getItem(STORE_KEY), email, Date.now());
  return cached && tokenStillValid(cached.expiresAt, Date.now()) ? cached.token : null;
}

/** When the cached token expires (ms since epoch), or null if there is none. */
export function driveTokenExpiresAt(): number | null {
  return cached?.expiresAt ?? null;
}

/** Forget the cached token, e.g. after Drive answered 401 (the server is then asked for a fresh one). */
export function clearDriveToken(): void {
  cached = null;
  refused = true;
  localStorage.removeItem(STORE_KEY);
}

/**
 * Opens Google Picker on the user's Drive with multi-select: PDF, EPUB, MOBI and CBZ. Resolves the books (with their
 * format's type) and the names of picked files that aren't books this app reads; both empty on cancel.
 */
export async function pickBooks(token: string): Promise<{ books: PickedBook[]; refused: string[] }> {
  await loadScript('https://apis.google.com/js/api.js');
  await new Promise<void>((resolve) => window.gapi.load('picker', () => resolve()));
  const picker = window.google.picker;
  return new Promise((resolve) => {
    const view = new picker.DocsView(picker.ViewId.DOCS)
      .setMimeTypes(PICKER_MIME_TYPES)
      .setIncludeFolders(true);
    new picker.PickerBuilder()
      .addView(view)
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(token)
      .setDeveloperKey(API_KEY)
      .setAppId(APP_ID) // grants this app drive.file access to the picked files
      .setOrigin(window.location.origin)
      .setCallback((data: { action: string; docs?: { id: string; name: string; mimeType: string }[] }) => {
        if (data.action === picker.Action.PICKED) {
          // The server accepts titles up to 500 characters; a longer Drive file name must not fail the whole pick.
          const books: PickedBook[] = [];
          const refused: string[] = [];
          for (const d of data.docs ?? []) {
            const format = pickedFormat(d.name, d.mimeType);
            if (format) books.push({ driveFileId: d.id, title: d.name.slice(0, 500), mimeType: MIME[format] });
            else refused.push(d.name);
          }
          resolve({ books, refused });
        } else if (data.action === picker.Action.CANCEL) {
          resolve({ books: [], refused: [] });
        }
      })
      .build()
      .setVisible(true);
  });
}

export function driveFileUrl(fileId: string): string {
  return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
}

/** Downloads a book from the user's Drive. 401 → DriveAuthError (token expired); 403/404 → DriveMissingError. */
/**
 * Why Drive refused a file, for callers that only got a status code (pdf.js): a 403 is either rate limiting or a file
 * the app can no longer open, and only the response body tells which.
 */
export async function driveRefusal(fileId: string, token: string): Promise<'busy' | 'missing' | 'auth' | 'ok'> {
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.ok) return 'ok';
  if (res.status === 401) return 'auth';
  if (res.status === 403 && isRateLimited(await res.text())) return 'busy';
  return 'missing';
}

export async function downloadBook(fileId: string, token: string): Promise<Response> {
  const res = await fetch(driveFileUrl(fileId), { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new DriveAuthError('Google Drive access expired');
  if (res.status === 403 && isRateLimited(await res.text())) throw new DriveBusyError(BUSY);
  if (res.status === 403 || res.status === 404) throw new DriveMissingError('This book is no longer available in your Google Drive');
  if (!res.ok) throw new Error(`Google Drive returned ${res.status}`);
  return res;
}
