// Synthetic same-origin API via Next's loopback rewrite; no publisher or production data.
import http from 'node:http';
const article=id=>({id,source_id:1,guid:'fixture-'+id,title:'Offline fixture article '+id,source_title:'Fictional publisher',canonical_url:'https://fixture.example/a'+id,published_at:'2026-12-30T00:00:00Z',created_at:'2026-12-30T00:00:00Z',status:'extracted',lead_image:null,author:null,word_count:250,is_read:0,is_starred:id===2?1:0,clean_html:'<p>Fictional offline text, available without the network.</p>'.repeat(20),plain_text:'Fictional offline text, available without the network. '.repeat(20),from_feed:id===2,media_links:[]});
const server=http.createServer((req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 let body=[];
 if(path==='/api/me')body={email:'owner@example.test',isAdmin:true};
 else if(path==='/api/reading/audio/voices')body={neural:false};
 else if(path==='/api/explain/status')body={enabled:false,simpler:false};
 else if(/^\/api\/articles\/[12]$/.test(path))body=article(Number(path.split('/').at(-1)));
 else if(path.endsWith('/progress'))body={scope:'a'.repeat(64),progress:null};
 else if(req.method!=='GET')body={ok:true};
 res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));
});
server.listen(43252,'127.0.0.1',()=>console.log('Fictional offline API ready'));
