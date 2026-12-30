/** Local-only fixture: original synthetic titles and private states in disposable SQLite. */
import Fastify from 'fastify';
import {createTempDb} from '../src/test/temp-db.js';
import {installOwnerAuth} from '../src/owner-auth.js';
import {readingHistoryRoutes} from '../src/articles/history.js';
const {db,cleanup}=createTempDb(),app=Fastify({logger:false}),email='owner@example.test';
installOwnerAuth(app,email);await app.register(readingHistoryRoutes,{db});
const source=await db.source.create({data:{title:'Fixture Engineering',section:'AI systems',feedUrl:'https://fixture.example/rss'}});
for(let n=1;n<=38;n++){
 const a=await db.article.create({data:{id:n,sourceId:source.id,title:n===2?'Fixture special saved article':`Fixture article ${String(n).padStart(2,'0')}`,canonicalUrl:'https://fixture.example/a'+n,language:'eng',status:'extracted',content:{create:{plainText:'Synthetic fixture prose',cleanHtml:'<p>Synthetic fixture prose</p>',wordCount:3}}}});
 await db.userArticleState.create({data:{articleId:a.id,userEmail:n===38?'other@example.test':email,isRead:n!==37,readAt:n===36?null:new Date(Date.now()-(n<7?0:n-6)*86400000-1000*n),isStarred:n===2||n===20,notes:'Private fixture note'}});
}
app.get('/api/me',async()=>({email,isAdmin:true}));
app.get('/api/books',async()=>[]);
app.get('/api/articles/starred',async()=>[]);
app.get('/api/reading-progress',async()=>({scope:'a'.repeat(64),items:[]}));
app.post<{Params:{id:string}}>('/api/articles/:id/read',async req=>{
 await db.userArticleState.update({where:{articleId_userEmail:{articleId:Number(req.params.id),userEmail:email}},data:{isRead:true,readAt:new Date()}});
 return {success:true};
});
app.get<{Params:{id:string}}>('/fixture/read-state/:id',async req=>{
 const state=await db.userArticleState.findUniqueOrThrow({where:{articleId_userEmail:{articleId:Number(req.params.id),userEmail:email}}});
 return {isRead:state.isRead,isStarred:state.isStarred,notesPreserved:state.notes==='Private fixture note'};
});
const close=async()=>{await app.close();await cleanup();process.exit(0);};
process.on('SIGTERM',()=>void close());process.on('SIGINT',()=>void close());
await app.listen({host:'127.0.0.1',port:43250});
console.log('Fictional history fixture online on loopback');
