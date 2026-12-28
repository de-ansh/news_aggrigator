import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitForSpeech, waitForSpeech } from './read-aloud.ts';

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

test('long unbroken code tokens are bounded rather than stalling a device voice',()=>{
  const token='a'.repeat(503);
  const chunks=splitForSpeech(token,140);
  assert.ok(chunks.every(x=>x.length<=140));
  assert.equal(chunks.join(''),token);
});


test('speech completion, error, stall and cancellation settle without skipping a failed piece', async()=>{
  const voice={onend:null,onerror:null} as Pick<SpeechSynthesisUtterance,'onend'|'onerror'>;
  const ok=waitForSpeech(voice,()=>{voice.onend?.call({} as SpeechSynthesisUtterance,{} as SpeechSynthesisEvent);},100);
  assert.equal(await ok.result,true);
  const failure=waitForSpeech(voice,()=>{voice.onerror?.call({} as SpeechSynthesisUtterance,{} as SpeechSynthesisErrorEvent);},100);
  assert.equal(await failure.result,false);
  const stalled=waitForSpeech(voice,()=>{},5);
  assert.equal(await stalled.result,false);
  const canceled=waitForSpeech(voice,()=>{},1000);canceled.cancel();
  assert.equal(await canceled.result,false);
  assert.equal(voice.onend,null);
});
