/** Loopback only, disposable SQLite, fictional articles. Never listens on a public interface. */
import Fastify from 'fastify';
import {createTempDb} from '../src/test/temp-db.js';
import {installOwnerAuth} from '../src/owner-auth.js';
import {listenQueueRoutes} from '../src/articles/listen-queue.js';
const {db,cleanup}=createTempDb(),app=Fastify({logger:false});
const email='owner@example.test';
installOwnerAuth(app,email);
await app.register(listenQueueRoutes,{db});
const source=await db.source.create({data:{title:'Fictional engineering',feedUrl:'https://fixture.example/rss'}});
for(let n=1;n<=4;n++)await db.article.create({data:{id:n,sourceId:source.id,title:'Fixture article '+n,canonicalUrl:'https://fixture.example/a'+n,language:'eng',status:'extracted',content:{create:{plainText:'This is fictional test reading text.',cleanHtml:'<p>This is fictional test reading text.</p>',wordCount:6}}}});
app.get('/api/me',async()=>({email,isAdmin:true}));
app.get<{Params:{id:string}}>('/api/articles/:id',async req=>{
 const a=await db.article.findUniqueOrThrow({where:{id:Number(req.params.id)},include:{content:true,source:true}});
 return {id:a.id,source_id:a.sourceId,title:a.title,source_title:a.source.title,canonical_url:a.canonicalUrl,published_at:null,created_at:a.createdAt.toISOString(),status:a.status,lead_image:null,author:null,word_count:a.content?.wordCount,is_read:0,is_starred:0,clean_html:a.content?.cleanHtml,plain_text:a.content?.plainText,from_feed:false,media_links:[]};
});
app.get('/api/explain/status',async()=>({enabled:false,simpler:false}));
app.get('/api/reading/audio/voices',async()=>({neural:false}));
app.get('/api/articles/:id/marks',async()=>[]);
app.get('/api/articles/:id/progress',async()=>({scope:'a'.repeat(64),progress:null}));
app.post('/api/articles/:id/read',async()=>({ok:true}));
const close=async()=>{await app.close();await cleanup();process.exit(0);};
process.on('SIGTERM',()=>void close());process.on('SIGINT',()=>void close());
await app.listen({host:'127.0.0.1',port:43248});
console.log('Fictional queue fixture online on loopback');
