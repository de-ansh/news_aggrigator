import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSpread, swipeTurn } from './turns.ts';

test('a swipe turns once it passes a fifth of the page, or on a quick flick', () => {
  assert.equal(swipeTurn({ dx: -250, dy: 10, ms: 600, width: 1000 }), 'next');
  assert.equal(swipeTurn({ dx: 250, dy: 10, ms: 600, width: 1000 }), 'prev');
  assert.equal(swipeTurn({ dx: -120, dy: 5, ms: 600, width: 1000 }), null); // slow and short: springs back
  assert.equal(swipeTurn({ dx: -60, dy: 5, ms: 80, width: 1000 }), 'next'); // flick
});

test('a mostly vertical or tiny movement is never a turn', () => {
  assert.equal(swipeTurn({ dx: -300, dy: 400, ms: 300, width: 1000 }), null);
  assert.equal(swipeTurn({ dx: -20, dy: 0, ms: 30, width: 1000 }), null);
});

test('two pages only on a wide landscape screen', () => {
  assert.equal(defaultSpread(1440, 800), true);
  assert.equal(defaultSpread(1180, 820), true); // iPad Pro landscape
  assert.equal(defaultSpread(1024, 768), false); // iPad landscape: pages would be too small
  assert.equal(defaultSpread(820, 1180), false); // portrait
});
