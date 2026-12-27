'use client';

import { isRateLimited } from './drive-errors';
import { readStoredToken, tokenStillValid } from './token-cache';

// Google Drive access happens only in the browser: a short-lived drive.file token from Google Identity Services,
// the Google Picker to choose books, and downloads straight from the Drive API. The backend never sees a token or a book.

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
// Tied to the signed-in email and cleared on sign-out. shortcut: a drive.file token readable by page scripts for up to
// an hour; move token handling to the server (refresh tokens) if the app ever runs third-party scripts.
const STORE_KEY = 'reader.driveToken';

/**
 * A drive.file access token for the signed-in user. Reused while it has more than a minute left.
 * Browsers may block Google's popup when this runs outside a click, so callers fall back to a "Connect Google Drive" button.
 */
export async function getDriveToken(loginHint: string): Promise<string> {
  if (!cached) cached = readStoredToken(localStorage.getItem(STORE_KEY), loginHint, Date.now());
  if (cached && tokenStillValid(cached.expiresAt, Date.now())) return cached.token;
  await loadScript('https://accounts.google.com/gsi/client');
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: DRIVE_SCOPE,
      login_hint: loginHint,
      callback: (res: { access_token?: string; expires_in?: number; error?: string }) => {
        if (!res.access_token) return reject(new DriveAuthError(res.error || 'Google Drive access was not granted'));
        cached = { token: res.access_token, expiresAt: Date.now() + (res.expires_in ?? 3600) * 1000 };
        localStorage.setItem(STORE_KEY, JSON.stringify({ email: loginHint, ...cached }));
        resolve(res.access_token);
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

/** Forget the cached token, e.g. after Drive answered 401. */
export function clearDriveToken(): void {
  cached = null;
  localStorage.removeItem(STORE_KEY);
}

/** Opens Google Picker on the user's Drive, limited to PDF and EPUB, with multi-select. Resolves [] on cancel. */
export async function pickBooks(token: string): Promise<PickedBook[]> {
  await loadScript('https://apis.google.com/js/api.js');
  await new Promise<void>((resolve) => window.gapi.load('picker', () => resolve()));
  const picker = window.google.picker;
  return new Promise((resolve) => {
    const view = new picker.DocsView(picker.ViewId.DOCS)
      .setMimeTypes('application/pdf,application/epub+zip')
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
          resolve((data.docs ?? []).map((d) => ({ driveFileId: d.id, title: d.name.slice(0, 500), mimeType: d.mimeType })));
        } else if (data.action === picker.Action.CANCEL) {
          resolve([]);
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
