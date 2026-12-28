import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readingStreak, weekCounts } from './stats.ts';

// Local times, so the tests hold in any time zone.
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();
const now = new Date(2026, 11, 28, 18); // a Monday evening

test('weekCounts: reads per week, oldest first, with the current week (from Monday) last', () => {
  const reads = [at(2026, 12, 28), at(2026, 12, 28, 1), at(2026, 12, 27, 23), at(2026, 12, 21), at(2026, 11, 2), at(2025, 1, 1)];
  const weeks = weekCounts(reads, now, 4);
  assert.deepEqual(weeks.map((w) => w.count), [0, 0, 2, 2]); // Sun 27 and Mon 21 share a week; 2 Nov is too old
  assert.equal(weeks[3].start.getDate(), 28);
  assert.equal(weeks[0].start.getDate(), 7);
});

test('readingStreak: days in a row with any reading, ending today, or yesterday if nothing yet today', () => {
  assert.equal(readingStreak([at(2026, 12, 28), at(2026, 12, 27), at(2026, 12, 27, 8), at(2026, 12, 26), at(2026, 12, 24)], now), 3);
  assert.equal(readingStreak([at(2026, 12, 27), at(2026, 12, 26)], now), 2);
  assert.equal(readingStreak([at(2026, 12, 26)], now), 0);
  assert.equal(readingStreak([], now), 0);
});
