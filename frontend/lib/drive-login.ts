// Server-issued authorization flow: no client secret, PKCE verifier or refresh token reaches the browser.
export type LoginStart = { state: string; authorizationUrl: string };

export function parseLoginStart(data: unknown): LoginStart | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Partial<LoginStart>;
  if (typeof d.state !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(d.state) || typeof d.authorizationUrl !== 'string') return null;
  try {
    const url = new URL(d.authorizationUrl);
    if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth' || url.searchParams.get('state') !== d.state || url.searchParams.get('code_challenge_method') !== 'S256') return null;
    return { state: d.state, authorizationUrl: url.toString() };
  } catch { return null; }
}

/** The callback page's message, if it came from this site for the sign-in we started (state); otherwise null. */
export function acceptReply(e: { origin: string; data: unknown; source: unknown }, origin: string, state: string, popup: unknown): { code: string } | { error: string } | null {
  if (e.source !== popup || e.origin !== origin || typeof e.data !== 'object' || e.data === null) return null;
  const d = e.data as { type?: unknown; code?: unknown; error?: unknown; state?: unknown };
  if (d.type !== 'drive-login' || d.state !== state) return null;
  if (typeof d.code === 'string' && d.code) return { code: d.code };
  return { error: typeof d.error === 'string' ? d.error : 'unknown' };
}
