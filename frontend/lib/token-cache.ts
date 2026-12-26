/** A Drive token is reused only while it has more than a minute left, so a download never starts on a token about to expire. */
export function tokenStillValid(expiresAt: number, now: number): boolean {
  return expiresAt - now > 60_000;
}

/** How long until a token should be renewed: 5 minutes before it expires, or now if that has passed. */
export function renewDelay(expiresAt: number, now: number): number {
  return Math.max(0, expiresAt - now - 5 * 60_000);
}
