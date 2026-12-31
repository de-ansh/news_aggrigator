import {test} from 'node:test';
import assert from 'node:assert/strict';
import {STUDY_SECTION,studyGroups,filterStudyGroups} from './ihatereading-study.ts';
test('publisher links are distinct per group and use the expected HTTPS origin',()=>{
  assert.ok(STUDY_SECTION.length<=40);
  for(const group of studyGroups){assert.equal(new Set(group.items.map(i=>i.url)).size,group.items.length);for(const item of group.items){const url=new URL(item.url);assert.equal(url.origin,'https://ihatereading.in');assert.ok(item.title);assert.ok(!url.username&&!url.password);}}
});
test('all five books and 98 chapter links, 22 tutorials and 50 article links are present',()=>{
  const ebooks=studyGroups.filter(g=>g.title.endsWith(' ebook'));assert.equal(ebooks.length,5);assert.equal(ebooks.flatMap(g=>g.items).filter(i=>i.url.includes('/ebooks-md/')).length,98);
  assert.equal(studyGroups.find(g=>g.title==='Hands-on tutorials')?.items.length,22);
  assert.equal(studyGroups.find(g=>g.title.startsWith('Latest articles'))?.items.length,50);
});
test('case-insensitive search finds matching groups and links',()=>{assert.ok(filterStudyGroups('KV CACHE').some(g=>g.items.some(i=>i.title.toLowerCase().includes('kv cache'))));assert.equal(filterStudyGroups('absent-query-zzzzzz').length,0);});

test('all five verified publisher archive pages are linked',()=>{
  const archive=studyGroups.find(g=>g.title==='Article archive')!;
  for(let page=1;page<=5;page++)assert.ok(archive.items.some(i=>i.url==='https://ihatereading.in/blog'+(page===1?'':'?page='+page)));
});
