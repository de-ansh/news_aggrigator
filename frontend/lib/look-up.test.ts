import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canLookUp } from './look-up.ts';

test('canLookUp: a word or a short name, not a sentence', () => {
  assert.equal(canLookUp('serendipity'), true);
  assert.equal(canLookUp('  “Ada Lovelace,” '), true);
  assert.equal(canLookUp('one two three four'), true);
  assert.equal(canLookUp('one two three four five'), false);
  assert.equal(canLookUp('…'), false);
  assert.equal(canLookUp(''), false);
});
