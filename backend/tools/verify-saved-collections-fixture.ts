/** Loopback-only fictional database for testing shared collections and article membership. */
import Fastify from 'fastify';
import {createTempDb} from '../src/test/temp-db.js';
import {installOwnerAuth} from '../src/owner-auth.js';
import {savedArticleRoutes} from '../src/articles/saved-collections.js';
import {collectionRoutes} from '../src/books/collections.js';
const {db,cleanup}=createTempDb(),app=Fastify({logger:false}),email='owner@example.test';
installOwnerAuth(app,email);
await app.register(savedArticleRoutes,{db});await app.register(collectionRoutes,{db});
const source=await db.source.create({data:{title:'Fictional systems',feedUrl:'https://fictional.example/feed'}});
const book=await db.book.create({data:{userEmail:email,title:'Fixture book',driveFileId:'fictional-book-id',mimeType:'application/pdf'}});
const collection=await db.collection.create({data:{userEmail:email,name:'Systems',nameKey:'systems',books:{create:{bookId:book.id}}}});
await db.collection.create({data:{userEmail:email,name:'AI reading',nameKey:'ai reading'}});
for(let i=1;i<=36;i++){
 const article=await db.article.create({data:{id:i,sourceId:source.id,title:`Fixture article ${String(i).padStart(2,'0')}`,canonicalUrl:'https://fictional.example/'+i,language:i===36?'other':'eng',content:{create:{plainText:'Fictional test content',wordCount:236}}}});
 const state=await db.userArticleState.create({data:{articleId:article.id,userEmail:email,isStarred:true,isRead:i%2===0,starredAt:new Date('2026-12-30T00:00:00Z'),notes:'Fictional owner note'}});
 if(i===36)await db.collectionArticle.create({data:{stateId:state.id,collectionId:collection.id}});
}
app.get('/api/me',async()=>({email,isAdmin:true}));
const close=async()=>{await app.close();await cleanup();process.exit(0);};
process.on('SIGTERM',()=>void close());process.on('SIGINT',()=>void close());
await app.listen({host:'127.0.0.1',port:43250});
console.log('Saved article fixture online');
