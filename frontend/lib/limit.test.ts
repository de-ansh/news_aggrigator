import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limit } from './limit.ts';

test('runs at most n tasks at once, all of them eventually, and passes results and errors through', async () => {
  const run = limit(2);
  let active = 0;
  let peak = 0;
  const task = (v: number) => async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    if (v === 3) throw new Error('boom');
    return v;
  };
  const results = await Promise.allSettled([1, 2, 3, 4, 5].map((v) => run(task(v))));
  assert.equal(peak, 2);
  assert.deepEqual(results.map((r) => (r.status === 'fulfilled' ? r.value : 'err')), [1, 2, 'err', 4, 5]);
});
