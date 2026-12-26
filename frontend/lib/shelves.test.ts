import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shelves } from './shelves.ts';

const reading = (id: number, updatedAt: string) => ({ id, progress: { finished: false, updatedAt } });

test('sorts books onto shelves, newest reading first', () => {
  const books = [
    reading(1, '2026-12-20T10:00:00Z'),
    { id: 2, progress: { finished: true, updatedAt: '2026-12-25T10:00:00Z' } },
    { id: 3, progress: null },
    reading(4, '2026-12-26T10:00:00Z'),
    { id: 5, progress: null },
  ];
  const s = shelves(books);
  assert.deepEqual(s.continueReading.map((b) => b.id), [4, 1]);
  assert.deepEqual(s.reading.map((b) => b.id), [4, 1]);
  assert.equal(s.finished.length, 1);
  assert.equal(s.notStarted.length, 2);
});

test('continue reading shows at most three', () => {
  const books = [1, 2, 3, 4].map((i) => reading(i, `2026-12-2${i}T10:00:00Z`));
  assert.deepEqual(shelves(books).continueReading.map((b) => b.id), [4, 3, 2]);
  assert.equal(shelves(books).reading.length, 4);
});
