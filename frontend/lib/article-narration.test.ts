import {test} from 'node:test';
import assert from 'node:assert/strict';
import {narrationScrollDelta,visibleNarrationBlock,isReadingScrollKey} from './article-narration.ts';

test('visible paragraph selection never wraps to the beginning when below the article',()=>{
  const blocks=[{getBoundingClientRect:()=>({bottom:-50})},{getBoundingClientRect:()=>({bottom:100})},{getBoundingClientRect:()=>({bottom:310})}] as unknown as HTMLElement[];
  assert.equal(visibleNarrationBlock(blocks,80),blocks[1]);
  assert.equal(visibleNarrationBlock(blocks,120),blocks[2]);
  assert.equal(visibleNarrationBlock(blocks,900),blocks[2]);
  assert.equal(visibleNarrationBlock([],100),null);
});
test('optional follow moves only when narration is outside the reading area; read here is explicit',()=>{
  assert.equal(narrationScrollDelta({top:200,bottom:350},120,680),0);
  assert.equal(narrationScrollDelta({top:-800,bottom:400},120,680),0,'a long block is partly visible');
  assert.equal(narrationScrollDelta({top:700,bottom:850},120,680),580);
  assert.equal(narrationScrollDelta({top:-500,bottom:60},120,680),-620);
  assert.equal(narrationScrollDelta({top:200,bottom:350},120,680,true),80);
});
test('reader movement keys stop following, while unrelated commands do not',()=>{
  for(const key of ['PageDown','ArrowUp','End',' '])assert.equal(isReadingScrollKey(key),true);
  for(const key of ['Tab','Escape','Enter','a'])assert.equal(isReadingScrollKey(key),false);
});
