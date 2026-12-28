import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VOICE_SAMPLE, rankLocalVoices, readingVoiceLocales, selectLocalVoice, splitForSpeech, waitForSpeech } from './read-aloud.ts';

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

const voice = (voiceURI:string, lang:string, localService:boolean, isDefault=false) => ({voiceURI,lang,localService,default:isDefault,name:voiceURI});
test('local voice selection rejects remote defaults, deduplicates, and matches region',()=>{
  const remote=voice('cloud-en','en-IN',false,true);
  const us=voice('US','en-US',true,true);
  const inVoice=voice('India','en-IN',true);
  const french=voice('French','fr-FR',true);
  const list=[remote,us,inVoice,inVoice,french];
  const locales=readingVoiceLocales('en',['hi-IN','en-IN','en-US']);
  assert.deepEqual(locales,['en-IN','en-US','en']);
  assert.deepEqual(rankLocalVoices(list,locales).map(v=>v.voiceURI),['India','US','French']);
  assert.equal(selectLocalVoice(list,'cloud-en',locales),inVoice);
  assert.equal(selectLocalVoice(list,'US',locales),us);
  assert.equal(selectLocalVoice([remote],'cloud-en',locales),null);
  assert.equal(selectLocalVoice([remote,french],'',locales),null);
  assert.equal(selectLocalVoice([french],'French',locales),french);
  assert.equal(selectLocalVoice([],'US',locales),null);
  assert.equal(selectLocalVoice([french,us],'deleted',locales),us);
});
test('explicit reading language takes priority over device locale',()=>{
  assert.deepEqual(readingVoiceLocales('en-GB',['en-IN','hi-IN']),['en-gb','en-IN']);
  assert.deepEqual(readingVoiceLocales('fr',['en-US','fr-CA']),['fr-CA','fr']);
  assert.ok(VOICE_SAMPLE.length > 0 && VOICE_SAMPLE.length < 140);
});
