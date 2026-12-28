import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createTempDb } from '../test/temp-db.js';
import { installOwnerAuth } from '../owner-auth.js';
import { newsletterRoutes } from './newsletter-routes.js';

const temp = createTempDb(), app = Fastify();
const headers = {'x-forwarded-email':'owner@example.test'};
installOwnerAuth(app, headers['x-forwarded-email']);
await app.register(newsletterRoutes, {db:temp.db});
after(async ()=>{await app.close();await temp.cleanup();});
const url='/api/articles/newsletter/import';
const payload={format:'html',title:'Fictional newsletter',publication:'Fictional journal',content:'<h2>Private issue</h2><p>Useful engineering text</p><pre><code>const x = 1;</code></pre><img src="https://tracking.example/pixel?token=secret"><a href="https://tracking.example/unsubscribe?token=secret">Unsubscribe</a><script>evil()</script><div style="DISPLAY : NONE">hidden secret</div><p>https://tracked.example/?token=secret</p>',authorized:true};
test('owner only and explicit consent',async()=>{
  for(const h of [{},{'x-forwarded-email':'other@example.test'}]) {
    const r=await app.inject({method:'POST',url,headers:h,payload});
    assert.equal(r.statusCode,Object.keys(h).length?403:401);
  }
  for(const authorized of [false,'true',null]) {
    const r=await app.inject({method:'POST',url,headers,payload:{...payload,authorized}});
    assert.ok(r.statusCode>=400);
  }
  assert.equal(await temp.db.article.count(),0);
});
test('formatted content is private, tracking-free and returns existing article without replacing annotations',async()=>{
  const r=await app.inject({method:'POST',url,headers,payload:{...payload,url:'https://publication.example/newsletter?token=private#fragment'}});
  assert.equal(r.statusCode,200,r.body);
  assert.equal(r.headers['cache-control'],'no-store');
  const {id}=r.json();
  const article=await temp.db.article.findUniqueOrThrow({where:{id},include:{source:true,content:true,states:true}});
  assert.equal(article.canonicalUrl,'https://publication.example/newsletter');
  assert.equal(article.source.type,'manual');
  assert.equal(article.content?.author,'Fictional journal');
  assert.equal(article.states[0].isStarred,true);
  assert.match(article.content?.cleanHtml??'',/<pre><code>const x = 1;<\/code><\/pre>/);
  assert.doesNotMatch(JSON.stringify(article),/tracking\.example|tracked\.example|token=|evil\(\)|hidden secret|<img|href=/);
  const again=await app.inject({method:'POST',url,headers,payload:{...payload}});
  assert.equal(again.json().id,id);
  assert.equal(await temp.db.article.count(),1);
});
test('email imports ignore headers and decode supported body encodings, no fabricated original URL',async()=>{
  const content='Subject: Fictional email issue\r\nFrom: secret@example.test\r\nTo: private@example.test\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n'+Buffer.from('Hello private reader.').toString('base64');
  const r=await app.inject({method:'POST',url,headers,payload:{format:'eml',content,authorized:true}});
  assert.equal(r.statusCode,200,r.body);
  const a=await temp.db.article.findUniqueOrThrow({where:{id:r.json().id},include:{content:true}});
  assert.equal(a.title,'Fictional email issue');assert.equal(a.canonicalUrl,'');assert.equal(a.content?.plainText,'Hello private reader.');
  assert.doesNotMatch(JSON.stringify(a),/secret@example|private@example/);
});
test('unsupported multipart, blank content, and oversized requests fail without creating articles',async()=>{
  const count=await temp.db.article.count();
  for(const body of [{format:'eml',content:'Subject: Multipart\nContent-Type: multipart/mixed; boundary=x\n\n--x',authorized:true},{...payload,content:'<img src="https://a.example/pixel">'},{...payload,content:'x'.repeat(350001)}]) {
    const r=await app.inject({method:'POST',url,headers,payload:body});
    assert.ok(r.statusCode>=400,r.body);
  }
  assert.equal(await temp.db.article.count(),count);
});
