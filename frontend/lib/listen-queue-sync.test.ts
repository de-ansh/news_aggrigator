import {test} from 'node:test';
import assert from 'node:assert/strict';
import {acknowledgeQueue,cleanQueue,reconcileQueue,sameQueue,unionQueue,readQueueJournal,writeQueueJournal,parseQueueSnapshot,type QueueSnapshot,type QueueJournal} from './listen-queue-sync.ts';
const scope='a'.repeat(64),item=(id:number)=>({id,title:'Fixture '+id,source:'Example'});
const remote=(revision:number,ids:number[]):QueueSnapshot=>({scope,revision,items:ids.map(item),unavailable:0});
const local=(revision:number,ids:number[]):QueueJournal=>({scope,revision,items:ids.map(item),dirty:true,edit:'draft'});
test('first sync imports legacy only when server is new; existing queue is not resurrected automatically',()=>{
 const first=reconcileQueue(remote(0,[]),null,[item(1)],'legacy');
 assert.equal(first.journal.dirty,true);assert.equal(first.conflict,null);assert.deepEqual(first.journal.items,[item(1)]);
 const old=reconcileQueue(remote(5,[]),null,[item(1)],'legacy');
 assert.equal(old.conflict?.legacy,true);assert.equal(old.conflict?.remote.revision,5);
 assert.equal(reconcileQueue(remote(1,[1]),null,[item(1)],'legacy').journal.dirty,false);
});
test('dirty local queue defers incompatible remote edit, preserves scope and rejects stale revision',()=>{
 const draft=local(2,[1,2]);const r=reconcileQueue(remote(3,[3]),draft,[],'x');
 assert.deepEqual(r.journal,draft);assert.equal(r.conflict?.remote.revision,3);
 assert.equal(reconcileQueue(remote(2,[1]),draft,[],'x').conflict,null);
 assert.equal(reconcileQueue(remote(3,[1,2]),draft,[],'x').journal.dirty,false);
 assert.equal(reconcileQueue(remote(1,[1]),draft,[],'x').stale,true);
 const switched=reconcileQueue({...remote(0,[]),scope:'b'.repeat(64)},draft,[item(4)],'x');
 assert.equal(switched.scopeChanged,true);assert.deepEqual(switched.journal.items,[]);
});
test('late acknowledgement retains a newer edit and cannot roll back a newer revision',()=>{
 const sent=local(2,[1]);const current={...local(2,[1,2]),edit:'next'};
 assert.deepEqual(acknowledgeQueue(current,sent,remote(3,[1])),{...current,revision:3,legacy:false});
 assert.deepEqual(acknowledgeQueue(sent,sent,remote(3,[1])),cleanQueue(remote(3,[1])));
 const newer=cleanQueue(remote(4,[3]));
 assert.deepEqual(acknowledgeQueue(newer,sent,remote(3,[1])),newer);
 assert.deepEqual(unionQueue([item(2)],[item(1),item(2)]),[item(2),item(1)]);
 assert.equal(unionQueue(Array.from({length:100},(_,i)=>item(i+1)),[item(101)]),null);
 assert.equal(sameQueue([item(1),item(2)],[item(2),item(1)]),false);
});
test('journal is bounded, scoped and validates the API response',()=>{
 const values=new Map<string,string>();const storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);},removeItem:(k:string)=>{values.delete(k);}};
 assert.equal(writeQueueJournal(storage,local(0,[1])),true);assert.equal(readQueueJournal(storage)?.scope,scope);
 assert.throws(()=>parseQueueSnapshot({...remote(1,[1]),items:[item(1),item(1)]}));
 assert.throws(()=>parseQueueSnapshot({...remote(1,[1]),scope:'bad'}));
});
