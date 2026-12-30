import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendHistory,groupHistory,parseHistory,type HistoryItem} from './reading-history.ts';
const item=(id:number,markedReadAt:string|null):HistoryItem=>({id,title:'Fixture '+id,source:'Example',markedReadAt,saved:false,wordCount:5});
test('history groups by local calendar date and preserves undated legacy entries',()=>{
 const now=new Date(2026,11,30,8);
 const items=[item(1,new Date(2026,11,30,1).toISOString()),item(2,new Date(2026,11,29,23).toISOString()),item(3,new Date(2025,6,1).toISOString()),item(4,null)];
 const groups=groupHistory(items,now);
 assert.deepEqual(groups.slice(0,2).map(g=>g.label),['Today','Yesterday']);assert.match(groups[2].label,/2025/);
 assert.equal(groups[3].label,'Date unavailable');assert.equal(groups[3].items[0].id,4);
});
test('paging deduplicates earlier results and rejects malformed history payloads',()=>{
 const a=item(1,null),b=item(2,null);
 assert.deepEqual(appendHistory([a],[a,b]),[a,b]);
 assert.deepEqual(parseHistory({items:[a,b],next:{readAt:null,stateId:3}}).items,[a,b]);
 assert.throws(()=>parseHistory({items:[a,a],next:null}));
 assert.throws(()=>parseHistory({items:[{...a,markedReadAt:'wrong'}],next:null}));
 assert.throws(()=>parseHistory({items:[a],next:{stateId:0,readAt:null}}));
});
