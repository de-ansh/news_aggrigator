/** Disposable loopback-only server for the browser smoke; never uses the application's database. */
import Fastify from 'fastify';
import {createTempDb} from '../src/test/temp-db.js';
import {installOwnerAuth} from '../src/owner-auth.js';
import {articleProgressRoutes} from '../src/articles/progress.js';

const temp=createTempDb();
const app=Fastify();installOwnerAuth(app);await app.register(articleProgressRoutes,{db:temp.db});
const source=await temp.db.source.create({data:{title:'Fictional Engineering',feedUrl:'https://example.test/rss'}});
const paragraphs=Array.from({length:52},(_,i)=>`Section ${i+1}: A fictional engineering system processes events in batches. Back pressure protects consumers from a burst of traffic. The team records a checkpoint when an operation completes, so this synthetic example has enough text for reading on multiple screen sizes.`);
const html=paragraphs.map((p,i)=>`${i===0?'<h2>Introduction</h2>':i===18?'<h2>Mechanism</h2>':i===49?'<h2>Conclusion</h2>':''}<p>${p}</p>`).join('\n');
const text=paragraphs.join('\n');
const article=await temp.db.article.create({data:{sourceId:source.id,title:'How reliable systems remember progress',canonicalUrl:'https://example.test/fictional',status:'extracted',content:{create:{plainText:text,cleanHtml:html,wordCount:1800}}}});
const view={id:article.id,source_id:source.id,guid:'fixture',title:article.title,canonical_url:article.canonicalUrl,published_at:'2026-12-29T00:00:00Z',status:'extracted',created_at:'2026-12-29T00:00:00Z',lead_image:null,excerpt:paragraphs[0],author:'Demo',word_count:1800,is_read:0,is_starred:0,source_title:source.title,clean_html:html,plain_text:text,has_media:false,media_links:[],from_feed:false};
let readCalls=0;
app.get('/api/me',request=>({email:request.userEmail,isAdmin:true}));
app.get('/api/articles',()=>[view]);app.get('/api/articles/starred',()=>[]);app.get('/api/articles/1',()=>view);
app.get('/api/sections',()=>[]);app.get('/api/books',()=>[]);app.get('/api/explain/status',()=>({enabled:false,simpler:false}));
app.get('/api/reading/audio/voices',()=>({neural:false}));app.get('/api/articles/1/marks',()=>[]);
app.post('/api/articles/1/read',()=>{readCalls++;return {success:true};});
app.get('/__fixture/read-calls',()=>({readCalls}));
await app.listen({host:'127.0.0.1',port:43231});
console.log('Fictional article progress API is ready on loopback');
const close=async()=>{await app.close();await temp.cleanup();process.exit(0);};
process.on('SIGINT',()=>void close());process.on('SIGTERM',()=>void close());
