import {test} from 'node:test';
import assert from 'node:assert/strict';
import {muteStatus,muteLabel} from './mute-rules.ts';

test('mute status is deterministic at the exact expiry instant, including paused filters',()=>{
 const now=Date.parse('2030-01-01T00:00:00Z');
 assert.equal(muteStatus({paused:false,expiresAt:null},now),'active');
 assert.equal(muteStatus({paused:true,expiresAt:null},now),'paused');
 const until=new Date(now+1000).toISOString();
 assert.equal(muteStatus({paused:false,expiresAt:until},now+999),'active');
 assert.equal(muteStatus({paused:true,expiresAt:until},now+1000),'expired');
 assert.equal(muteStatus({paused:false,expiresAt:until},now+1000),'expired');
});
test('source rule label resolves local source without needing a publisher network lookup',()=>{
 const rule={id:1,kind:'source' as const,value:'42',paused:false,expiresAt:null};
 assert.equal(muteLabel(rule,[{id:42,title:'Fixture blog'}]),'Fixture blog');
 assert.equal(muteLabel(rule,[]),'Source #42 (unavailable)');
});
