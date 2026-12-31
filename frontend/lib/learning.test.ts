import {test} from 'node:test';
import assert from 'node:assert/strict';
import {completeCount,nextStep,statusLabel,saveStudy,type StudyStep} from './learning.ts';

const step=(id:string,status:StudyStep['progress']['status']):StudyStep=>({id,title:id,focus:id,goal:id,exercise:id,resources:[],progress:{status,notes:'',revision:0,updatedAt:null}});
test('progress count and next task follow curated order, not timestamps',()=>{
 const list=[step('one','completed'),step('two','in_progress'),step('three','completed'),step('four','not_started')];
 assert.equal(completeCount(list),2);assert.equal(nextStep(list)?.id,'two');assert.equal(nextStep([list[0],list[2]]),null);assert.equal(statusLabel('not_started'),'Not started');
});
test('conflict exposes server progress without silently changing the local draft',async()=>{
 const old=globalThis.fetch;const latest={status:'completed',notes:'Device B',revision:2,updatedAt:'2026-12-31T00:00:00.000Z'};
 try{
  globalThis.fetch=async(_url,options)=>{const data=JSON.parse(String(options?.body));assert.equal(data.notes,'Device A');assert.equal(data.expectedRevision,1);return new Response(JSON.stringify({scope:'fixture',progress:latest}),{status:409})};
  const result=await saveStudy('path','step','fixture',1,'in_progress','Device A');assert.deepEqual(result,{kind:'conflict',progress:latest});
 }finally{globalThis.fetch=old;}
});
