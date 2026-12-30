import test from 'node:test';
import assert from 'node:assert/strict';
import { reflowItems, readReflowStream, REFLOW_LIMITS } from './pdf-reflow.ts';

function item(str: string, x = 40, y = 700, width = 120, size = 12, hasEOL = true) {
  return { str, transform: [size,0,0,size,x,y], width, height:size, hasEOL, dir:'ltr' };
}
test('reflow joins wrapped lines, leaves paragraph boundaries and treats markup as inert text', () => {
  const first = item('A private document begins here.',40,700);
  const second = item('The next line belongs to the same paragraph.',40,684);
  const third = item('<img src=x onerror=alert(1)> is ordinary printed text.',40,642);
  assert.deepEqual(reflowItems([first,second,third]),{kind:'ready',paragraphs:[first.str+' '+second.str,third.str]});
});
test('fragment spacing preserves explicit spaces and does not split a single word', () => {
  assert.deepEqual(reflowItems([
    item('Reli',40,700,18,12,false), item('able',58,700,18,12,false),
    item(' ',76,700,4,12,false), item('systems.',80,700,42,12,true),
  ]),{kind:'ready',paragraphs:['Reliable systems.']});
});
test('headings and indentation remain separate without pretending to reconstruct styles',()=>{
  assert.deepEqual(reflowItems([
    item('Heading',40,700,90,20),item('A short paragraph.',40,670),item('Indented paragraph.',64,655),
  ]),{kind:'ready',paragraphs:['Heading','A short paragraph.','Indented paragraph.']});
});
test('image-only, page-number-only and malformed pages fail safely', () => {
  assert.deepEqual(reflowItems([]), {kind:'empty'});
  assert.deepEqual(reflowItems([item('7')]), {kind:'empty'});
  assert.deepEqual(reflowItems([{ str:'Do not silently discard this text.', transform:[0] }]),{kind:'complex'});
});
test('column reset, horizontal table gaps and rotated text are explicitly complex', () => {
  assert.equal(reflowItems([item('Left column one',40,700),item('Left column two',40,680),item('Right column one',300,700)]).kind,'complex');
  assert.equal(reflowItems([item('First cell',40,700,45,12,false),item('Second cell',300,700,100)]).kind,'complex');
  assert.equal(reflowItems([{...item('Vertical label'),transform:[0,12,-12,0,40,700]}]).kind,'complex');
});
test('bounded extraction refuses oversized input instead of silently truncating',()=>{
  assert.equal(reflowItems([item('x'.repeat(REFLOW_LIMITS.chars+1))]).kind,'limit');
  assert.equal(reflowItems(Array.from({length:REFLOW_LIMITS.items+1},()=>({type:'markedContent'}))).kind,'limit');
});
test('page stream extraction is limited and cancels after overflowing; no more chunks consumed', async()=>{
  let cancelled=false;
  const stream=new ReadableStream<{items: unknown[]}>({
    start(c){c.enqueue({items:[item('x'.repeat(REFLOW_LIMITS.chars+1))]});},
    cancel(){cancelled=true;},
  });
  assert.equal((await readReflowStream(stream,new AbortController().signal)).kind,'limit');
  await Promise.resolve();
  assert.equal(cancelled,true);
});
test('cancels a stalled stream on page switch; stale text cannot be published',async()=>{
  let cancelled=false;
  const stream=new ReadableStream<{items:unknown[]}>({cancel(){cancelled=true;}});
  const controller=new AbortController();
  const promise=readReflowStream(stream,controller.signal);
  controller.abort();
  await assert.rejects(promise,{name:'AbortError'});
  assert.equal(cancelled,true);
});
test('reflow reads a complete bounded page in chunks',async()=>{
  const stream=new ReadableStream<{items:unknown[]}>({start(c){
    c.enqueue({items:[item('First line.') ]});
    c.enqueue({items:[item('Second line.',40,684)]});
    c.close();
  }});
  assert.deepEqual(await readReflowStream(stream,new AbortController().signal),{kind:'ready',paragraphs:['First line. Second line.']});
});
