import {test} from 'node:test';
import assert from 'node:assert/strict';
import {engineeringPicks,ENGINEERING_COLLECTION_URL,ENGINEERING_SECTION} from './engineering-picks.ts';
test('exact curated list contains fifty distinct HTTPS original articles from thirty-eight publisher hosts',()=>{
  assert.equal(engineeringPicks.length,50);
  const urls=engineeringPicks.map(p=>new URL(p.url));
  assert.equal(new Set(urls.map(u=>u.href)).size,50);
  assert.equal(new Set(urls.map(u=>u.hostname)).size,38);
  assert.ok(urls.every(u=>u.protocol==='https:'&&!u.username&&!u.password));
  assert.ok(engineeringPicks.every(p=>p.title&&p.publisher));
  assert.ok(ENGINEERING_SECTION.length<=40);
  assert.equal(new URL(ENGINEERING_COLLECTION_URL).hostname,'hungrymindsdev.substack.com');
});
