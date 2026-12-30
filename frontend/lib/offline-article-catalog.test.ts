import {test} from 'node:test';
import assert from 'node:assert/strict';
import {offlineArticlePath,offlineArticleMetadata} from './offline-article-catalog.ts';
const origin='https://reader.example.test';
test('only exact same-origin explicit article page and API cache keys count',()=>{
 assert.deepEqual(offlineArticlePath(origin+'/article/42',origin),{id:42,kind:'page'});
 assert.deepEqual(offlineArticlePath('/api/articles/42',origin),{id:42,kind:'api'});
 for(const path of ['/article/0','/article/01','/article/42?ref=foo','/api/articles/42#foo','/api/articles/42/marks','/api/articles/starred','https://other.example/article/42','/article/2147483648','/article/-1','/api/books/42'])assert.equal(offlineArticlePath(path,origin),null,path);
});
test('cached metadata is bounded, matches the requested article, and never returns body or private notes',()=>{
 const valid={id:42,title:'A'.repeat(700),source_title:'B'.repeat(250),word_count:53,from_feed:true,plain_text:'secret',notes:'my private note',canonical_url:'https://example.test/private'};
 const m=offlineArticleMetadata(valid,42)!;assert.equal(m.title.length,500);assert.equal(m.source.length,200);assert.equal(m.words,53);assert.equal(m.fromFeed,true);
 assert.deepEqual(Object.keys(m).sort(),['fromFeed','id','source','title','words']);
 for(const value of [null,[],{...valid,id:43},{...valid,title:''},{...valid,source_title:null}])assert.equal(offlineArticleMetadata(value,42),null);
 assert.equal(offlineArticleMetadata({...valid,word_count:Infinity},42)?.words,null);
});
