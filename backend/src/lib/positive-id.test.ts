import { test } from 'node:test';
import assert from 'node:assert/strict';
import { positiveId } from './positive-id.js';

test('only whole positive numbers are ids', () => {
  assert.equal(positiveId('25339'), 25339);
  for (const bad of ['search', '12abc', '0', '-3', '1.5', '', ' 7', '99999999999999999999']) assert.equal(positiveId(bad), null, bad);
});
