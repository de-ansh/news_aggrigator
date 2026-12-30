import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SHELF_PINS,isSmartShelf,parseShelfPins,shelfFromHash,shelfPath,toggleShelfPin,fetchSmartShelf} from './smart-shelves.ts';

test('shelf links only accept fixed known views',()=>{
  for(const id of DEFAULT_SHELF_PINS){
    assert.equal(isSmartShelf(id),true);assert.equal(shelfFromHash('#'+id),id);assert.equal(shelfPath(id),'/reading/shelves#'+id);
  }
  for(const value of ['','https://other.example','<script>','#unknown','%71uick-reads'])assert.equal(shelfFromHash(value),null);
});
test('pins are validated, account-separated, bounded and readable when all are unpinned',()=>{
  const owner='owner@example.test';
  const raw=(pins:unknown,account=owner)=>JSON.stringify({pins,owner:account});
  assert.deepEqual(parseShelfPins(raw([]),owner),[]);
  assert.deepEqual(parseShelfPins(raw(['quick-reads','quick-reads','ai-deep-dives']),owner),['quick-reads','ai-deep-dives']);
  for(const r of [null,'{',raw('quick-reads'),raw(['invalid']),raw(Array(5).fill('quick-reads')),raw(['quick-reads'],'other@example.test')])
    assert.deepEqual(parseShelfPins(r,owner),DEFAULT_SHELF_PINS);
  assert.deepEqual(toggleShelfPin(['quick-reads'],'quick-reads'),[]);
  assert.deepEqual(toggleShelfPin(['quick-reads'],'ai-deep-dives'),['quick-reads','ai-deep-dives']);
  assert.equal(DEFAULT_SHELF_PINS.length,4);
});
test('shelf request is read-only, no-store, bounded query and localized auth failure',async()=>{
  const original=globalThis.fetch;
  const signal=new AbortController().signal;
  try{
    globalThis.fetch=async(input,init)=>{
      const u=new URL(String(input),'http://localhost:4000');
      assert.equal(u.pathname,'/api/smart-shelves');assert.equal(u.searchParams.get('view'),'quick-reads');assert.equal(u.searchParams.get('before'),'12');
      assert.equal(init?.cache,'no-store');assert.equal(init?.method,undefined);assert.equal(init?.signal,signal);
      return new Response(JSON.stringify({items:[],next:null}));
    };
    assert.deepEqual(await fetchSmartShelf('quick-reads',12,signal),{items:[],next:null});
    globalThis.fetch=async()=>new Response('{}',{status:403});
    await assert.rejects(()=>fetchSmartShelf('quick-reads',null,signal),/Sign in again/);
  }finally{globalThis.fetch=original;}
});
