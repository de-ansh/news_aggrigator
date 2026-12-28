import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterTopic,type InboxItem,type InboxGroup} from './inbox.ts';
const a = (id:number,topic:string):InboxItem=>({id,title:'Title',sourceId:1,source:'Blog',published:'2026-01-01T00:00:00Z',read:false,saved:false,full:false,words:null,topic,score:0,reasons:[]});
test('topic filtering retains alternate matches even when the group lead has another topic',()=>{
  const g:InboxGroup[]=[{article:a(1,'Other'),alternatives:[{article:a(2,'Engineering'),reason:'Same link'},{article:a(3,'Engineering'),reason:'Similar title'}]}];
  const f=filterTopic(g,'Engineering');
  assert.equal(f[0].article.id,2);
  assert.equal(f[0].alternatives[0].article.id,3);
  assert.equal(f[0].alternatives[0].reason,'Grouped with another story');
  assert.equal(filterTopic(g,'AI & ML').length,0);
  assert.equal(filterTopic(g,'')[0].article.id,1);
});
