import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SpeechBatcher,SectionLookahead,sectionIndex,BACKGROUND_MAX_TEXT,BACKGROUND_MAX_PARTS} from './background-audio.ts';
import type {SpeechChunk} from './read-aloud.ts';

test('background sections are bounded and retain every part, without skipping oversized paragraphs',async()=>{
  const long='hello '.repeat(5000).trim();
  const pieces=[{text:'First paragraph.'},{text:long},...Array.from({length:66},(_,i)=>({text:'Paragraph '+i})),{text:'Last paragraph.'}];
  const iterator=(async function*(){yield* pieces;})();
  const b=new SpeechBatcher(iterator);
  const all:SpeechChunk[]=[];
  for(let i=0;i<20;i++){
    const section=await b.next();if(!section.length)break;
    assert.ok(section.length<=BACKGROUND_MAX_PARTS);
    assert.ok(section.reduce((n,p)=>n+p.text.length,0)<=BACKGROUND_MAX_TEXT);
    all.push(...section);
  }
  assert.equal(all.map(p=>p.text).join(' '),pieces.map(p=>p.text).join(' '));
});
test('audio timestamps choose current paragraph even after seek',()=>{
  assert.equal(sectionIndex([0,1.5,5],0),0);
  assert.equal(sectionIndex([0,1.5,5],1.5),1);
  assert.equal(sectionIndex([0,1.5,5],90),2);
});

test('neural-sized sections preserve every word when switching to a basic voice',async()=>{
  const text='A fictional paragraph with many words. '.repeat(100).trim();
  const b=new SpeechBatcher((async function*(){yield {text};})());
  const first=await b.next(500,8);
  assert.ok(first.reduce((n,p)=>n+p.text.length,0)<=500);
  assert.ok(first.length<=8);
  const remainder=await b.next();
  assert.equal([...first,...remainder].map(p=>p.text).join(' '),text);
});

function deferred<T>(){
 let resolve!:(value:T)=>void;let reject!:(error:unknown)=>void;
 const promise=new Promise<T>((r,j)=>{resolve=r;reject=j;});
 return {promise,resolve,reject};
}
const fakeAudio=()=>({blob:new Blob(['Fictional audio']),offsets:[0]});
const neural='neural-ljspeech';
const fictional=()=>new SpeechBatcher((async function*(){
 yield {text:'A'.repeat(500)};yield {text:'B'.repeat(500)};yield {text:'C'.repeat(500)};
})());

test('neural lookahead reuses a single in-flight request at the transition',async()=>{
 const requests:string[][]=[];
 const pending=deferred<ReturnType<typeof fakeAudio>>();
 const queue=new SectionLookahead(fictional(),async parts=>{
  requests.push(parts);return requests.length===1?pending.promise:fakeAudio();
 });
 queue.prefetch(neural);queue.prefetch(neural);
 const next=queue.take(neural);
 pending.resolve(fakeAudio());
 assert.equal((await next)?.parts[0].text,'A'.repeat(500));
 assert.equal(requests.length,1);
 queue.prefetch(neural);
 assert.equal((await queue.take(neural))?.parts[0].text,'B'.repeat(500));
 assert.equal(requests.length,2);
 assert.equal((await queue.take(neural))?.parts[0].text,'C'.repeat(500));
 assert.equal(await queue.take(neural),null);
});

test('failed lookahead retries identical text using an alternate voice',async()=>{
 const calls:{parts:string[];voice:string}[]=[];
 const queue=new SectionLookahead(fictional(),async(parts,signal,voice)=>{
  calls.push({parts,voice});if(voice===neural)throw new Error('offline');
  return fakeAudio();
 });
 await assert.rejects(queue.take(neural),/offline/);
 assert.equal((await queue.take('en-us'))?.parts[0].text,'A'.repeat(500));
 assert.deepEqual(calls[0].parts,calls[1].parts);
});

test('cancelling prefetch retains upcoming text and stops the speculative request',async()=>{
 const entered=deferred<void>();
 const aborted=deferred<void>();
 let attempts=0;
 const queue=new SectionLookahead(fictional(),async(parts,signal)=>{
  attempts++;
  if(attempts===1){
   entered.resolve();
   await new Promise<void>((resolve,reject)=>{
    signal.addEventListener('abort',()=>{aborted.resolve();reject(new Error('cancelled'));},{once:true});
   });
  }
  return fakeAudio();
 });
 queue.prefetch(neural);await entered.promise;
 queue.cancel();await aborted.promise;
 const section=await queue.take(neural);
 assert.equal(section?.parts[0].text,'A'.repeat(500));
 assert.equal(attempts,2);
 queue.close();
 await assert.rejects(queue.take(neural),/stopped/);
});

test('basic voices do not generate speculative audio',async()=>{
 let calls=0;
 const queue=new SectionLookahead(fictional(),async()=>{calls++;return fakeAudio();});
 queue.prefetch('en-us');
 await Promise.resolve();
 assert.equal(calls,0);
});

test('queue article boundaries do not mix articles or fetch the next article prematurely',async()=>{
  let advanced=false;
  const b=new SpeechBatcher((async function*(){
    yield {text:'First title.'};yield {text:'First body.',endSection:true};
    advanced=true;yield {text:'Second title.'};yield {text:'Second body.',endSection:true};
  })());
  assert.deepEqual((await b.next()).map(p=>p.text),['First title.','First body.']);
  assert.equal(advanced,false);
  assert.deepEqual((await b.next()).map(p=>p.text),['Second title.','Second body.']);
  assert.equal(advanced,true);
  assert.deepEqual(await b.next(),[]);
});

test('an oversized final paragraph retains its boundary after splitting',async()=>{
  const text='word '.repeat(300).trim();
  const b=new SpeechBatcher((async function*(){yield {text,endSection:true};yield {text:'Next article.'};})());
  const parts:SpeechChunk[]=[];
  for(let i=0;i<10;i++){
    const next=await b.next(500,8);parts.push(...next);
    if(parts.at(-1)?.endSection)break;
  }
  assert.equal(parts.map(p=>p.text).join(' '),text);
  assert.equal((await b.next(500,8))[0].text,'Next article.');
});

test('neural paragraph split preserves the paragraph callback without invoking it while preparing',async()=>{
  let notified=0;
  const onNarrated=()=>{notified++;};
  const queue=new SectionLookahead(new SpeechBatcher((async function*(){yield {text:'Long paragraph '.repeat(80),onNarrated};})()), async parts=>({blob:new Blob(parts),offsets:parts.map((_,i)=>i)}));
  queue.prefetch('neural-ljspeech');
  const first=await queue.take('neural-ljspeech');
  assert.equal(notified,0);
  assert.equal(first?.parts[0].onNarrated,onNarrated);
  first?.parts[0].onNarrated?.();
  const second=await queue.take('neural-ljspeech');
  assert.equal(second?.parts[0].onNarrated,onNarrated);
  assert.equal(notified,1);
});
