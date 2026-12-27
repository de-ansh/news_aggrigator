import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tapSide } from './tap.ts';

test('left third goes back, right third goes forward, middle does nothing', () => {
  assert.equal(tapSide(0.1), 'prev');
  assert.equal(tapSide(0.5), null);
  assert.equal(tapSide(0.9), 'next');
});
