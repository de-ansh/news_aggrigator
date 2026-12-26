/** A Drive token is reused only while it has more than a minute left, so a download never starts on a token about to expire. */
export function tokenStillValid(expiresAt: number, now: number): boolean {
  return expiresAt - now > 60_000;
}
