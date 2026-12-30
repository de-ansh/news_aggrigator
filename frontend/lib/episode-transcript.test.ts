import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activeTranscriptCue,transcriptWindow} from './episode-transcript.ts';
const cues=[{start:0,end:3,text:'First'},{start:2,end:4,text:'Second'},{start:5,end:7,text:'Third'}];
test('actual cue timing, gaps and overlapping captions',()=>{
  assert.equal(activeTranscriptCue(cues,0),0);
  assert.equal(activeTranscriptCue(cues,2),1);
  assert.equal(activeTranscriptCue(cues,4),-1);
  assert.equal(activeTranscriptCue(cues,5),2);
  assert.equal(activeTranscriptCue(cues,7),-1);
  assert.equal(activeTranscriptCue(cues,NaN),-1);
});
test('bounded paging reaches exact final cues without skipping',()=>{
  assert.deepEqual(transcriptWindow(250,-1),{start:0,end:100});
  assert.deepEqual(transcriptWindow(250,101),{start:100,end:200});
  assert.deepEqual(transcriptWindow(250,249),{start:200,end:250});
  assert.deepEqual(transcriptWindow(5,100),{start:0,end:5});
});
