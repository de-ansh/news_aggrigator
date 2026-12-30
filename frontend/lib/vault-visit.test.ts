import {test} from 'node:test';
import assert from 'node:assert/strict';
import {agreesWithExcerpt,markIdFromFragment,verifiedSpan} from './vault-visit.ts';
import {vaultLink,type VaultItem} from './vault.ts';
test('only valid private mark IDs are encoded into a fragment; plain notes remain normal links',()=>{
 const item:VaultItem={key:'m17',kind:'book',id:8,title:'Demo',source:'',excerpt:'Secret quote',note:'Secret note',position:'5:0-10',tags:[],type:'highlight',date:''};
 assert.equal(vaultLink(item),'/book/8#mark-17');
 assert.equal(vaultLink({...item,key:'a17'}),'/book/8');
 assert.equal(vaultLink({...item,type:'note'}),'/book/8');
 assert.equal(markIdFromFragment('#mark-17'),17);
 for(const bad of ['#mark-0','#mark-01','#mark-17?secret','#mark--1','#mark-999999999999999999','#other'])assert.equal(markIdFromFragment(bad),null);
});
test('match saved offsets, recover a unique shifted exact quote, reject stale/ambiguous anchors',()=>{
 const quote='The queue preserves ordering across retries.';
 assert.deepEqual(verifiedSpan(quote,0,quote.length,quote),{start:0,end:quote.length});
 const shifted='New intro. '+quote;
 assert.deepEqual(verifiedSpan(shifted,0,quote.length,quote),{start:11,end:shifted.length});
 assert.equal(verifiedSpan(quote+' '+quote,-1,1,quote),null);
 assert.equal(verifiedSpan('A different sentence',0,20,quote),null);
 assert.equal(verifiedSpan('the queue preserves ordering across retries.',0,42,quote),null);
 assert.ok(agreesWithExcerpt('A\n B','A B'));
 assert.ok(agreesWithExcerpt('x'.repeat(2001),'x'.repeat(2000)));
 assert.equal(agreesWithExcerpt('abc other','abc'),false);
});
