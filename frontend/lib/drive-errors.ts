const RATE_LIMIT_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded']);

/** Whether a Drive 403 response body means "slow down" rather than "this app can't open the file". */
export function isRateLimited(body: string): boolean {
  try {
    const errors: { reason?: string }[] = JSON.parse(body)?.error?.errors ?? [];
    return errors.some((e) => RATE_LIMIT_REASONS.has(e.reason ?? ''));
  } catch {
    return false;
  }
}
