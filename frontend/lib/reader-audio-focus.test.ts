import {test} from 'node:test';
import assert from 'node:assert/strict';
import {claimAudioFocus,ownsAudioFocus,releaseAudioFocus,mayClearAudioSession,onAudioFocus} from './reader-audio-focus.ts';

test('switching from one audio source closes the old source without letting it erase the new media session',()=>{
  const target=new EventTarget();
  Object.defineProperty(globalThis,'window',{value:target,configurable:true});
  let closedSpeech=0,closedEpisode=0;
  const offSpeech=onAudioFocus('speech',()=>{closedSpeech++;assert.equal(mayClearAudioSession('speech'),false);assert.equal(releaseAudioFocus('speech'),false);});
  const offEpisode=onAudioFocus('episode',()=>{closedEpisode++;assert.equal(mayClearAudioSession('episode'),false);assert.equal(releaseAudioFocus('episode'),false);});
  try {
    claimAudioFocus('speech');assert.equal(ownsAudioFocus('speech'),true);
    claimAudioFocus('episode');assert.equal(closedSpeech,1);assert.equal(ownsAudioFocus('episode'),true);
    claimAudioFocus('speech');assert.equal(closedEpisode,2);assert.equal(ownsAudioFocus('speech'),true);
    assert.equal(releaseAudioFocus('speech'),true);assert.equal(mayClearAudioSession('speech'),true);
  }finally{offSpeech();offEpisode();Reflect.deleteProperty(globalThis,'window');}
});
