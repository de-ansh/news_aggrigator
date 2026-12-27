/** A Drive token is reused only while it has more than a minute left, so a download never starts on a token about to expire. */
export function tokenStillValid(expiresAt: number, now: number): boolean {
  return expiresAt - now > 60_000;
}

/** How long until a token should be renewed: 5 minutes before it expires, or now if that has passed. */
export function renewDelay(expiresAt: number, now: number): number {
  return Math.max(0, expiresAt - now - 5 * 60_000);
}

/** A Drive token saved in the browser, if it belongs to this user and is still valid; null for anything else. */
export function readStoredToken(raw: string | null, email: string, now: number): { token: string; expiresAt: number } | null {
  try {
    const v = JSON.parse(raw ?? 'null');
    if (v?.email !== email || typeof v.token !== 'string' || typeof v.expiresAt !== 'number') return null;
    return tokenStillValid(v.expiresAt, now) ? { token: v.token, expiresAt: v.expiresAt } : null;
  } catch {
    return null;
  }
}
