// Pure parts of the server-kept Drive login (see lib/google.ts and backend/src/drive/), kept apart so they can be tested.

const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export type LoginConfig = { authUrl: string; clientId: string; redirectUri: string };

/** Google's sign-in page for offline access. prompt=consent: Google issues a refresh token only when consent is shown. */
export function loginUrl(c: LoginConfig, state: string, loginHint: string): string {
  const u = new URL(c.authUrl);
  const params: Record<string, string> = {
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    response_type: 'code',
    scope: DRIVE_FILE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    login_hint: loginHint,
    state,
  };
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

/** The callback page's message, if it came from this site for the sign-in we started (state); otherwise null. */
export function acceptReply(e: { origin: string; data: unknown }, origin: string, state: string): { code: string } | { error: string } | null {
  if (e.origin !== origin || typeof e.data !== 'object' || e.data === null) return null;
  const d = e.data as { type?: unknown; code?: unknown; error?: unknown; state?: unknown };
  if (d.type !== 'drive-login' || d.state !== state) return null;
  if (typeof d.code === 'string' && d.code) return { code: d.code };
  return { error: typeof d.error === 'string' ? d.error : 'unknown' };
}
