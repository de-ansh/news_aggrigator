import {test} from 'node:test';
import assert from 'node:assert/strict';
import {feedReturn} from './feed-return.ts';
test('back from a daily pick or source filter returns to that feed; unrelated or malformed storage falls back safely',()=>{
  const state={edition:true,filter:'all',section:'',query:'GPU',ids:[4,2,9]};
  assert.deepEqual(feedReturn(JSON.stringify(state),state.ids,2),{href:'/edition?q=GPU',label:'Daily edition'});
  assert.equal(feedReturn(JSON.stringify({...state,edition:false,section:'Engineering Blogs · 2026',query:'',filter:'unread'}),state.ids,9).href,'/?filter=unread&section=Engineering+Blogs+%C2%B7+2026');
  assert.deepEqual(feedReturn(JSON.stringify(state),[2,4,9],2),{href:'/',label:'Articles'});
  assert.equal(feedReturn(JSON.stringify(state),state.ids,3).href,'/');
  assert.equal(feedReturn('not JSON',state.ids,2).href,'/');
  assert.equal(feedReturn(JSON.stringify({...state,edition:'https://evil.example',query:'//evil.example'}),state.ids,2).href,'/?q=%2F%2Fevil.example');
});
