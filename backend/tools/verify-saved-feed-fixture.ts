/** Disposable owner-only saved-feed fixture; no real article or server data. */
import Fastify from 'fastify';
import {createTempDb} from '../src/test/temp-db.js';
import {installOwnerAuth} from '../src/owner-auth.js';
import {savedFeedRoutes} from '../src/articles/saved-feed.js';
const {db,cleanup}=createTempDb(),app=Fastify({logger:false}),email='owner@example.test';
installOwnerAuth(app,email);await app.register(savedFeedRoutes,{db});
const source=await db.source.create({data:{title:'Fictional systems',feedUrl:'https://fixture.example/rss'}});
const date=new Date('2026-12-30T00:00:00Z');
await db.article.createMany({data:Array.from({length:73},(_,i)=>({id:i+1,sourceId:source.id,title:`Fixture saved article ${String(i+1).padStart(2,'0')}`,canonicalUrl:'https://fixture.example/a'+(i+1),status:'extracted',language:'eng'}))});
await db.articleContent.createMany({data:Array.from({length:73},(_,i)=>({articleId:i+1,plainText:i===0?'Unique search phrase in body.':'Fictional body.',wordCount:230}))});
await db.userArticleState.createMany({data:Array.from({length:73},(_,i)=>({articleId:i+1,userEmail:email,isStarred:true,starredAt:i<2?null:date}))});
app.get('/api/me',async()=>({email,isAdmin:true}));app.get('/api/articles',async()=>[]);
app.post<{Params:{id:string}}>('/api/articles/:id/star',async req=>{
 const id=Number(req.params.id),where={articleId_userEmail:{articleId:id,userEmail:email}};
 const state=await db.userArticleState.findUniqueOrThrow({where});
 await db.userArticleState.update({where,data:{isStarred:!state.isStarred,starredAt:state.isStarred?null:new Date()}});return{success:true};
});
app.post('/api/reading-history/search',async()=>({items:[],next:null}));
app.get('/api/article-progress/resume',async()=>({items:[]}));
const close=async()=>{await app.close();await cleanup();process.exit(0);};
process.on('SIGTERM',()=>void close());process.on('SIGINT',()=>void close());
await app.listen({host:'127.0.0.1',port:43254});
console.log('Saved feed fixture ready');
