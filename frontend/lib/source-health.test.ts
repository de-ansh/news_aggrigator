import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sourceHealth,sourceMatches,sourceAddress,ageLabel,retrySeconds,STALE_MS} from './source-health.ts';
import type {Source} from './api';
const now=Date.parse('2026-12-30T00:00:00Z');
const source:Source={id:1,type:'rss',title:'Systems lab',section:'Engineering',feed_url:'https://publisher.example/rss?token=hidden#secret',last_fetched_at:new Date(now-50_000).toISOString(),created_at:''};
test('health distinguishes successful check, stale, failed latest attempt, interrupted and manual sources',()=>{
 assert.equal(sourceHealth(source,now),'recent');
 assert.equal(sourceHealth({...source,last_fetched_at:new Date(now-STALE_MS-1).toISOString()},now),'stale');
 assert.equal(sourceHealth({...source,last_fetch_outcome:'failure'},now),'failed');
 assert.equal(sourceHealth({...source,last_fetch_outcome:'running'},now),'interrupted');
 assert.equal(sourceHealth({...source,refreshing:true,last_fetch_outcome:'running'},now),'checking');
 assert.equal(sourceHealth({...source,last_fetched_at:null},now),'never');
 assert.equal(sourceHealth({...source,type:'manual'},now),'manual');
});
test('attention and muted filters use health independently; searches never expose private query strings',()=>{
 assert.equal(sourceMatches({...source,last_fetch_outcome:'failure'},'attention','engineering',false,now),true);
 assert.equal(sourceMatches(source,'attention','',true,now),false);
 assert.equal(sourceMatches(source,'muted','systems',true,now),true);
 assert.equal(sourceMatches(source,'all','hidden',false,now),false);
 assert.equal(sourceAddress(source.feed_url),'publisher.example/rss');
 assert.equal(sourceAddress('https://user:pass@publisher.example/'),'publisher.example/');
 assert.equal(ageLabel(source.last_fetched_at,now),'Just now');
 assert.equal(ageLabel('invalid',now),'Never');
 assert.equal(retrySeconds({...source,retry_after_ms:60000},11500),49);
});
