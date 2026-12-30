import {test} from 'node:test';
import assert from 'node:assert/strict';
import {acknowledgeCursor,bindScope,canResume,initialPosition,JOURNAL_KEY,LEGACY_KEY,legacyPositions,localCursor,readJournal,saveCursor,scopedResume,type LocalCursor,type SyncedPosition} from './article-progress.ts';
const store=()=>{const m=new Map<string,string>();return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};};
const a='a'.repeat(64),b='b'.repeat(64);
const p=(fraction:number)=>({fraction,anchor:null,contentHash:null});
const remote=(fraction:number,revision=2):SyncedPosition=>({...p(fraction),revision,updatedAt:'2026-12-29T00:00:00Z'});
const local=(fraction:number,revision=1,touchedAt=1,dirty=true):LocalCursor=>({id:1,title:'Fixture',source:'Source',position:p(fraction),revision,touchedAt,dirty});

test('scope changes remove stale local journal and legacy position, with no reset on same owner',()=>{
  const s=store();s.setItem(LEGACY_KEY,'[[1,0.4]]');bindScope(s,a);assert.deepEqual(legacyPositions(s),[[1,.4]]);
  saveCursor(s,a,local(.5));assert.equal(localCursor(s,a,1)?.position.fraction,.5);
  bindScope(s,a);assert.equal(localCursor(s,a,1)?.position.fraction,.5);
  bindScope(s,b);assert.equal(s.getItem(LEGACY_KEY),null);assert.equal(localCursor(s,b,1),null);assert.equal(saveCursor(s,a,local(.9)),false);
});
test('remote saved revision wins a clean cache and legacy, but pending same-revision movement can sync',()=>{
  assert.deepEqual(scopedResume(remote(.7),local(.2,1,1,false),.4),{position:p(.7),revision:2,dirty:false,conflict:undefined});
  assert.deepEqual(scopedResume(remote(.2,1),local(.6,1),null),{position:p(.6),revision:1,dirty:true,conflict:undefined});
});
test('stale offline movement conflicts, remote reset is preserved, and a lost ack is idempotent',()=>{
  const outcome=scopedResume(remote(0,3),local(.9,1),null);assert.equal(outcome.conflict?.fraction,0);assert.equal(outcome.dirty,true);assert.equal(outcome.revision,1);
  const same=scopedResume(remote(.9,2),local(.9,1),null);assert.equal(same.dirty,false);assert.equal(same.revision,2);
  assert.deepEqual(scopedResume(null,null,.45),{position:p(.45),revision:0,dirty:true,conflict:undefined});
  assert.equal(scopedResume(null,local(.5,3),null).conflict,null);
});
test('late acknowledgements do not overwrite newer local movement or an already newer revision',()=>{
  const s=store();bindScope(s,a);const sent=local(.3,1,12);saveCursor(s,a,sent);saveCursor(s,a,local(.8,1,13));acknowledgeCursor(s,a,sent,remote(.3,2));
  assert.equal(localCursor(s,a,1)?.position.fraction,.8);assert.equal(localCursor(s,a,1)?.revision,2);assert.equal(localCursor(s,a,1)?.dirty,true);
  saveCursor(s,a,local(.6,3,14));acknowledgeCursor(s,a,sent,remote(.3,2));assert.equal(localCursor(s,a,1)?.revision,3);
  assert.equal(saveCursor(s,a,local(.2,3,10)),false);assert.equal(localCursor(s,a,1)?.position.fraction,.6);
});
test('malformed storage and complete or untouched progress never produce resume rows',()=>{
  const s=store();s.setItem(JOURNAL_KEY,'{"scope":"broken"}');assert.equal(readJournal(s),null);
  bindScope(s,a);saveCursor(s,a,{...local(.3),position:{fraction:2,anchor:null,contentHash:null}});assert.equal(localCursor(s,a,1),null);
  assert.equal(canResume(initialPosition),false);assert.equal(canResume(p(.98)),false);assert.equal(canResume(p(.4)),true);
});

test('server acknowledgement marks a cursor clean even when the device clock is ahead',()=>{
  const s=store();bindScope(s,a);const sent=local(.3,1,Date.parse('2030-01-01T00:00:00Z'));saveCursor(s,a,sent);
  acknowledgeCursor(s,a,sent,remote(.3,2));
  assert.equal(localCursor(s,a,1)?.dirty,false);assert.equal(localCursor(s,a,1)?.revision,2);
  assert.equal(localCursor(s,a,1)?.touchedAt,sent.touchedAt);
});
