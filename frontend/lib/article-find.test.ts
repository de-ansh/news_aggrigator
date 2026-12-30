import {test} from 'node:test';
import assert from 'node:assert/strict';
import {articleMatches,stepMatch,matchContext,FIND_LIMIT} from './article-find.ts';
test('literal case-insensitive query matches across whitespace and punctuation',()=>{
 const text='Vector    Search; vector\nsearch; VECTOR SEARCH; C++ [a.b]';
 const found=articleMatches(text,'vector search');
 assert.equal(found.spans.length,3);
 assert.deepEqual(found.spans.map(s=>text.slice(s.start,s.end)),['Vector    Search','vector\nsearch','VECTOR SEARCH']);
 assert.equal(articleMatches(text,'C++ [a.b]').spans.length,1);
 assert.equal(articleMatches(text,'[').spans.length,1);
 assert.equal(articleMatches(text,'.*').spans.length,0);
 assert.equal(articleMatches(text,'   ').spans.length,0);
 assert.match(matchContext(text,found.spans[1]),/vector search/);
});
test('results are bounded and explicitly indicate additional matches',()=>{
 const many=articleMatches('a '.repeat(FIND_LIMIT+100),'a');
 assert.equal(many.spans.length,FIND_LIMIT);assert.equal(many.more,true);
 assert.equal(articleMatches('a '.repeat(FIND_LIMIT),'a').more,false);
 assert.equal(stepMatch(0,-1,3),2);
 assert.equal(stepMatch(2,1,3),0);
 assert.equal(stepMatch(0,1,0),-1);
});
