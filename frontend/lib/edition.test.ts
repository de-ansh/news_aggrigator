import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editionFeedRows,type ReadingEdition} from './edition.ts';

test('daily picks preserve order, match reasons, topic, and the authenticated saved state in shared article rows',()=>{
  const edition:ReadingEdition={count:2,sourceCount:2,matched:2,generatedAt:'2026-12-31T00:00:00Z',hours:48,candidates:5,limited:false,sections:[
    {id:'agents',label:'Applied AI & agents',stories:[{id:2,title:'Agent loops',source:'Synthetic author',published:'2026-12-30T00:00:00Z',words:800,full:true,saved:true,reasons:['Agent architecture']}]},
    {id:'infra',label:'Infrastructure',stories:[{id:1,title:'Reliability',source:'Another source',published:'2026-12-30T00:00:00Z',words:null,full:false,reasons:['Operations']}]}
  ]};
  const rows=editionFeedRows(edition);
  assert.deepEqual(rows.map(r=>r.id),[2,1]);
  assert.equal(rows[0].is_starred,1);assert.equal(rows[1].is_starred,0);
  assert.equal(rows[0].editionTopic,'Applied AI & agents');assert.equal(rows[0].excerpt,'Matched: Agent architecture');
  assert.deepEqual(editionFeedRows(edition,'INFRA').map(r=>r.id),[1]);
  assert.deepEqual(editionFeedRows(edition,'synthetic').map(r=>r.id),[2]);
  assert.deepEqual(editionFeedRows(edition,'unmatched'),[]);
});
