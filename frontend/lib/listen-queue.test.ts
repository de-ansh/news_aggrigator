import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendQueue,parseQueue,moveQueue,removeQueue,MAX_QUEUE} from './listen-queue.ts';
const item=(id:number)=>({id,title:'Article '+id,source:'Example'});
test('queue storage validates, bounds and deduplicates its entries',()=>{
  const q=parseQueue(JSON.stringify([item(1),item(1),{id:2,title:'no source'},...Array.from({length:150},(_,i)=>item(i+3))]));
  assert.equal(q.length,MAX_QUEUE);assert.equal(q[0].id,1);
  assert.equal(new Set(q.map(i=>i.id)).size,q.length);
  assert.deepEqual(parseQueue('not JSON'),[]);
  assert.deepEqual(appendQueue(q,item(9999)),q);
});
test('an existing item is not duplicated; reorder, remove and boundary cases',()=>{
  let q=[item(1),item(2),item(3)];
  assert.deepEqual(appendQueue(q,item(2)),q);
  q=moveQueue(q,3,-1);assert.deepEqual(q.map(x=>x.id),[1,3,2]);
  assert.deepEqual(moveQueue(q,1,-1),q);
  assert.deepEqual(removeQueue(q,3).map(x=>x.id),[1,2]);
});
