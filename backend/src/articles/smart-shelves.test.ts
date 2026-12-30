import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {installOwnerAuth} from '../owner-auth.js';
import {smartShelfRoutes} from './smart-shelves.js';

test('smart shelves use bounded private queries, automatic feed eligibility, distinct owner marks and a stable cursor',async()=>{
  const {db,cleanup}=createTempDb(),app=Fastify();
  const owner='owner@example.test',other='other@example.test';
  installOwnerAuth(app,owner);
  await app.register(smartShelfRoutes,{db});
  const get=(query:string,email:string|undefined=owner)=>app.inject({url:'/api/smart-shelves?'+query,headers:email?{'x-forwarded-email':email}:{}});
  try{
    const source=await db.source.create({data:{title:'Fictional feed',feedUrl:'https://example.test/feed'}});
    const muted=await db.source.create({data:{title:'Hidden feed',feedUrl:'https://example.test/muted'}});
    const fixtures=[
      {id:1,title:'Quick read',words:1150},
      {id:2,title:'AI engineering in practice',words:1840},
      {id:3,title:'Quick muted noise',words:400},
      {id:4,title:'Quick from muted source',words:400,sourceId:muted.id},
      {id:5,title:'Foreign short article',words:400,language:'other'},
      {id:6,title:'Unknown language',words:400,language:'und'},
      {id:7,title:'Teaser only',words:200,fromFeed:true},
      {id:8,title:'Already read',words:500,read:true},
      {id:9,title:'Too short for AI deep dive',words:1839},
      {id:10,title:'Long article about rail transport',words:2500},
      {id:11,title:'AI agents on another reader state',words:2300},
      {id:12,title:'Highlighted but muted and foreign',words:500,language:'other',sourceId:muted.id},
      {id:13,title:'Another reader highlighted this',words:1200},
      {id:14,title:'Failed extraction',words:400,status:'pending'},
      {id:15,title:'Zero length',words:0},
      {id:16,title:'Language model internals',words:3400},
      {id:17,title:'RAG teaser with no words',words:null},
    ];
    for(const a of fixtures){
      await db.article.create({data:{id:a.id,sourceId:a.sourceId??source.id,title:a.title,canonicalUrl:'https://example.test/'+a.id,language:a.language??'eng',status:a.status??'extracted',
        content:{create:{wordCount:a.words,fromFeed:a.fromFeed??false,plainText:'Fictional private article body; not returned'}}}});
      if(a.read)await db.userArticleState.create({data:{articleId:a.id,userEmail:owner,isRead:true}});
    }
    // Other readers' read, mute and highlight state must never change the owner's views.
    await db.userArticleState.create({data:{articleId:11,userEmail:other,isRead:true,notes:'private other note'}});
    await db.mute.createMany({data:[{userEmail:owner,kind:'word',value:'noise'},{userEmail:owner,kind:'source',value:String(muted.id)},{userEmail:other,kind:'word',value:'quick'}]});
    await db.articleMark.createMany({data:[
      {articleId:12,userEmail:owner,position:'1-2',excerpt:'private owner quote'},
      {articleId:12,userEmail:owner,position:'3-4',excerpt:'private owner quote 2'},
      {articleId:12,userEmail:other,position:'5-6',excerpt:'private other quote'},
      {articleId:13,userEmail:other,position:'1-2',excerpt:'other only'},
    ]});
    const newBook=async(id:number,userEmail:string,finished:boolean|null)=>db.book.create({data:{
      id,userEmail,title:'Book '+id,driveFileId:'secret-id-'+id,mimeType:'application/pdf',author:'Fictional',
      ...(finished===null?{}:{progress:{create:{finished,percent:finished?1:.42,position:'secret position',updatedAt:new Date()}}})
    }});
    await newBook(1,owner,false);await newBook(2,owner,true);await newBook(3,owner,null);await newBook(4,other,false);
    const quick=await get('view=quick-reads');
    assert.equal(quick.statusCode,200,quick.body);assert.equal(quick.headers['cache-control'],'no-store');
    assert.deepEqual(quick.json().items.map((x:{id:number})=>x.id),[1]);
    assert.deepEqual((await get('view=ai-deep-dives')).json().items.map((x:{id:number})=>x.id),[16,11,2]);
    const highlights=await get('view=highlighted-articles');
    assert.deepEqual(highlights.json().items.map((x:{id:number;highlightCount:number})=>[x.id,x.highlightCount]),[[12,2]]);
    const books=await get('view=unfinished-books');
    assert.deepEqual(books.json().items.map((x:{id:number;percent:number})=>[x.id,x.percent]),[[1,42]]);
    for(const result of [quick,highlights,books]){
      assert.ok(!result.body.includes('private owner quote'));assert.ok(!result.body.includes('private article body'));
      assert.ok(!result.body.includes('secret-id'));assert.ok(!result.body.includes('secret position'));assert.ok(!result.body.includes('private other'));
    }
    assert.equal((await get('view=highlighted-articles',other)).statusCode,403);
    assert.equal((await get('view=quick-reads','')).statusCode,401);
    for(const q of ['','view=unknown','view=quick-reads&before=0','view=quick-reads&before=2.5','view=quick-reads&before=2147483648','view=quick-reads&userEmail=other%40example.test','view=quick-reads&view=unfinished-books']){
      assert.equal((await get(q)).statusCode,400,q);
    }
    // Over 30 entries, then a new article arrives: next page is unchanged, no duplicates.
    await db.article.createMany({data:Array.from({length:61},(_,i)=>({id:100+i,sourceId:source.id,title:'Fictional entry '+i,canonicalUrl:'https://example.test/item'+i,language:'eng',status:'extracted'}))});
    await db.articleContent.createMany({data:Array.from({length:61},(_,i)=>({articleId:100+i,wordCount:650,plainText:'Fictional body'}))});
    const first=await get('view=quick-reads');assert.equal(first.json().items.length,30);assert.equal(first.json().next,131);
    await db.article.create({data:{id:200,sourceId:source.id,title:'New item',canonicalUrl:'https://example.test/new',language:'eng',status:'extracted',content:{create:{wordCount:500}}}});
    const next=await get('view=quick-reads&before='+first.json().next);
    const last=await get('view=quick-reads&before='+next.json().next);
    const ids=[...first.json().items,...next.json().items,...last.json().items].map((x:{id:number})=>x.id);
    assert.equal(ids.length,62);assert.equal(new Set(ids).size,62);assert.equal(last.json().next,null);assert.ok(!ids.includes(200));
    assert.equal(await db.articleMark.count(),4);assert.equal(await db.book.count(),4);assert.equal(await db.userArticleState.count(),2);
  }finally{await app.close();await cleanup();}
});
