import {test} from 'node:test';
import assert from 'node:assert/strict';
import {retryExtractionWrite,persistExtraction,deferExtraction,EXTRACTION_DEFER_MS} from './extraction-write.js';
import {createTempDb} from '../test/temp-db.js';
const busy=()=>Object.assign(new Error('simulated expired transaction'),{code:'P2028'});
const data={cleanHtml:'<p>Article</p>',plainText:'Article',author:null,leadImage:null,wordCount:1,mediaLinks:null,fromFeed:false};

test('transient write retries once, permanent errors never retry',async()=>{
  let n=0,delays:number[]=[];
  assert.equal(await retryExtractionWrite(async()=>{if(++n===1)throw busy();return 7},async ms=>{delays.push(ms)}),7);
  assert.equal(n,2);assert.deepEqual(delays,[300]);
  n=0;await assert.rejects(retryExtractionWrite(async()=>{n++;throw busy()},async()=>{}));assert.equal(n,2);
  n=0;await assert.rejects(retryExtractionWrite(async()=>{n++;throw Object.assign(new Error('constraint'),{code:'P2002'})},async()=>{}));assert.equal(n,1);
});
test('atomic pending-only extraction and deferral preserve owner state and manual imports',async()=>{
  const {db,cleanup}=createTempDb();
  try{
    const s=await db.source.create({data:{feedUrl:'https://example.com/feed',title:'Fixture'}});
    const a=await db.article.create({data:{sourceId:s.id,canonicalUrl:'https://example.com/a',title:'Fixture',attempts:2}});
    await db.userArticleState.create({data:{articleId:a.id,userEmail:'reader@example.test',isStarred:true,notes:'Keep notes'}});
    assert.equal(await deferExtraction(db,a.id,1000),true);
    let row=await db.article.findUniqueOrThrow({where:{id:a.id},include:{content:true,states:true}});
    assert.equal(row.status,'pending');assert.equal(row.attempts,2);assert.equal(row.content,null);assert.equal(row.nextTryAt?.getTime(),1000+EXTRACTION_DEFER_MS);
    assert.equal(await persistExtraction(db,a.id,data,'eng'),true);
    assert.equal(await persistExtraction(db,a.id,{...data,plainText:'Do not overwrite'},'other'),false);
    assert.equal(await deferExtraction(db,a.id),false);
    row=await db.article.findUniqueOrThrow({where:{id:a.id},include:{content:true,states:true}});
    assert.equal(row.status,'extracted');assert.equal(row.language,'eng');assert.equal(row.content?.plainText,'Article');assert.equal(row.states[0].notes,'Keep notes');assert.equal(row.states[0].isStarred,true);
  }finally{await cleanup()}
});
