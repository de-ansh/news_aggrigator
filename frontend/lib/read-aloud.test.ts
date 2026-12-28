import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitForSpeech } from './read-aloud.ts';

test('splitForSpeech: whole sentences packed up to the limit', () => {
  assert.deepEqual(splitForSpeech('One. Two is here! Three?', 12), ['One.', 'Two is here!', 'Three?']);
  assert.deepEqual(splitForSpeech('One. Two. Three.', 100), ['One. Two. Three.']);
});

test('splitForSpeech: a sentence longer than the limit breaks at commas, then at spaces, never mid-word', () => {
  const pieces = splitForSpeech('alpha beta gamma, delta epsilon zeta eta theta iota kappa', 20);
  assert.ok(pieces.every((p) => p.length <= 20), JSON.stringify(pieces));
  assert.equal(pieces.join(' '), 'alpha beta gamma, delta epsilon zeta eta theta iota kappa');
});

test('splitForSpeech: spacing is tidied and empty text gives nothing', () => {
  assert.deepEqual(splitForSpeech('  Hello\n\n  world.  ', 100), ['Hello world.']);
  assert.deepEqual(splitForSpeech('   ', 100), []);
});
