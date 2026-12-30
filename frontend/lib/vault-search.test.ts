import {test} from 'node:test';
import assert from 'node:assert/strict';
import {vaultPreviews,vaultLocation,vaultDate} from './vault-search.ts';
import type {VaultItem} from './vault.ts';
const item=(key:string):VaultItem=>({key,id:1,kind:'article',title:'Fixture',source:'Demo',excerpt:'Source',note:'Note',position:'1-8',tags:[],type:'highlight',date:''});
test('all-category previews are bounded, deduplicate displayed highlights/notes, and keep partial errors honest',()=>{
 const result=vaultPreviews({highlights:{items:Array.from({length:9},(_,i)=>item('a'+i)),hasMore:false},notes:{items:[item('a0'),item('n1')],hasMore:true},books:{items:[],hasMore:false}},['articles']);
 assert.equal(result[0].items.length,6);assert.equal(result[0].hasMore,true);
 assert.deepEqual(result[1].items.map(x=>x.key),['n1']);assert.equal(result[1].hasMore,true);assert.equal(result[3].failed,true);
});
test('raw ebook offsets stay out of the UI while PDF pages and valid dates are friendly',()=>{
 assert.equal(vaultLocation({kind:'article',position:'100-120'}),'Saved passage');
 assert.equal(vaultLocation({kind:'book',position:'12:44-100'}),'Page 12');
 assert.equal(vaultLocation({kind:'book',position:'epubcfi(/6/4!/4/2)'}),'Book location');
 assert.equal(vaultLocation({kind:'book',position:''}),'');assert.equal(vaultDate('invalid'),'');
});
