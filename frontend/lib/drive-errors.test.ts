import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRateLimited } from './drive-errors.ts';

test("Drive's 403 rate-limit answers are told apart from a 403 for a file the app can no longer open", () => {
  const body = (reason: string) => JSON.stringify({ error: { code: 403, errors: [{ domain: 'usageLimits', reason }] } });
  assert.equal(isRateLimited(body('userRateLimitExceeded')), true);
  assert.equal(isRateLimited(body('rateLimitExceeded')), true);
  assert.equal(isRateLimited(body('dailyLimitExceeded')), true);
  assert.equal(isRateLimited(body('appNotAuthorizedToFile')), false);
  assert.equal(isRateLimited(body('insufficientFilePermissions')), false);
  assert.equal(isRateLimited('<html>Forbidden</html>'), false);
  assert.equal(isRateLimited(''), false);
});
