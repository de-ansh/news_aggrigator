import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFinished, isNewer } from './progress.js';

const t = (iso: string) => new Date(iso);

test('isNewer accepts the first write', () => {
  assert.equal(isNewer(null, new Date()), true);
});

test('isNewer keeps only strictly newer writes', () => {
  assert.equal(isNewer(t('2026-12-27T10:00:00Z'), t('2026-12-27T10:00:01Z')), true);
  assert.equal(isNewer(t('2026-12-27T10:00:00Z'), t('2026-12-27T10:00:00Z')), false);
  assert.equal(isNewer(t('2026-12-27T10:00:01Z'), t('2026-12-27T10:00:00Z')), false);
});

test('isFinished at 98% or when marked', () => {
  assert.equal(isFinished(0.98), true);
  assert.equal(isFinished(0.979), false);
  assert.equal(isFinished(0.1, true), true);
});
