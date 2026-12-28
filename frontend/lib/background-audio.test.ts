import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SpeechBatcher,sectionIndex,BACKGROUND_MAX_TEXT,BACKGROUND_MAX_PARTS} from './background-audio.ts';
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
