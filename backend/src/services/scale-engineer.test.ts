import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeScaleEngineerReader, parseScaleEngineerIndex, SCALE_ENGINEER_BLOG } from './scale-engineer.js';
const post=(n:number,other:object={})=>({'@type':'ListItem',item:{'@type':'BlogPosting',url:`https://scaleengineer.com/blog/example-${n}`,headline:`Example article ${n}`,datePublished:`2026-01-${String(n).padStart(2,'0')}T04:30:00.000Z`,...other}});
const html=(items:unknown[], url=SCALE_ENGINEER_BLOG)=>`<!doctype html><html><script type="application/ld+json">${JSON.stringify({'@type':'CollectionPage',url,mainEntity:{'@type':'ItemList',itemListElement:items}})}</script></html>`;
test('official structured list: capped, sorted by actual published date, original titles and canonical deduplication',()=>{
  const entries=parseScaleEngineerIndex(html([post(3),post(1),post(2),post(4),post(5),post(6),post(7),post(7),post(8)]));
  assert.equal(entries.length,6);assert.equal(entries[0].title,'Example article 8');assert.equal(entries[0].publishedAt,'2026-01-08T04:30:00.000Z');assert.deepEqual(entries.map(x=>x.guid),[8,7,6,5,4,3].map(n=>`https://scaleengineer.com/blog/example-${n}`));
});
test('rejects foreign, credentialed, private and non-article links and missing/invalid date',()=>{
  const invalid=['http://scaleengineer.com/blog/a','https://scaleengineer.com.evil.example/blog/a','https://scaleengineer.com@evil.example/blog/a','https://scaleengineer.com/blog/a?x=1','https://scaleengineer.com/blog/a#x','https://scaleengineer.com/blog','https://scaleengineer.com/admin/a','https://127.0.0.1/blog/a'];
  assert.equal(parseScaleEngineerIndex(html([...invalid.map(url=>post(1,{url})),post(2,{datePublished:'bad'}),post(3)])).length,1);
  assert.throws(()=>parseScaleEngineerIndex(html([post(1)],'https://evil.example/blog')));
  assert.throws(()=>parseScaleEngineerIndex('x'.repeat(600_000)));
});
test('fixed HTTPS index, no redirects, no credentials, six-hour cache and bounded response',async()=>{
  let calls=0,clock=0;
  const reader=makeScaleEngineerReader((async (url,opts)=>{calls++;assert.equal(url,SCALE_ENGINEER_BLOG);assert.equal(opts?.redirect,'error');assert.equal(opts?.credentials,'omit');return new Response(html([post(1)]),{headers:{'content-type':'text/html'}})}) as typeof fetch,()=>clock);
  await assert.rejects(reader('https://other.example/blog'));assert.equal(calls,0);
  await Promise.all([reader(SCALE_ENGINEER_BLOG),reader(SCALE_ENGINEER_BLOG)]);assert.equal(calls,1);await reader(SCALE_ENGINEER_BLOG);assert.equal(calls,1);
  clock=6*60*60_000;await reader(SCALE_ENGINEER_BLOG);assert.equal(calls,2);
  for(const response of [new Response('x',{headers:{'content-type':'text/plain'}}),new Response('x'.repeat(600_000),{headers:{'content-type':'text/html'}}),new Response('',{status:302,headers:{location:'https://other.example'}})]){
    const bad=makeScaleEngineerReader((async()=>response) as typeof fetch);await assert.rejects(bad(SCALE_ENGINEER_BLOG));
  }
});
