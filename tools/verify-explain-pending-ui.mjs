// Synthetic loopback verification for pending article/selection results and cancelled polling.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.READER_EXPLAIN_PLAYWRIGHT||'playwright');
const origin=process.env.READER_EXPLAIN_ORIGIN||'http://127.0.0.1:43241';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const quote='The connection pool ceiling was raised from 512 to 4096 on every node.';
const end='Rolling back the connection pool setting restored the service after 38 minutes.';
const paragraphs=Array.from({length:30},(_,i)=>`Fictional section ${i}: engineers investigated connection pool health checks and database resource limits.`).concat([quote,end]);
const article={id:1,source_id:1,guid:'demo',title:'A fictional connection-pool incident',canonical_url:'https://example.test/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:'Demo',word_count:900,is_read:0,is_starred:0,source_title:'Fictional Engineering',clean_html:paragraphs.map(p=>`<p>${p}</p>`).join(''),plain_text:paragraphs.join(' '),has_media:false,media_links:[],from_feed:false};
const answer={mainPoint:[quote,end],keyTerms:['TLS','DNS'],plain:'QUICK TAKEAWAY: The oversized pool caused a fictional outage.\nHOW IT WORKS:\n- More connections consumed file descriptors.\n- Health checks failed and drained the nodes.\nWHY IT MATTERS:\n- The source reports recovery after 38 minutes.',evidence:[quote,end]};
const browser=await chromium.launch({executablePath:process.env.READER_EXPLAIN_CHROMIUM||undefined,headless:true,args:['--disable-background-networking']});
try{
 for(const width of [390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(),external=[],errors=[],modes=[];let articleCalls=0, firstAsk=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin){external.push(u.origin);return r.abort();}
   if(!u.pathname.startsWith('/api/'))return r.continue();
   let data=[],status=200;
   if(u.pathname==='/api/articles/1')data=article;
   if(u.pathname==='/api/explain/status')data={enabled:true,simpler:true};
   if(u.pathname==='/api/articles/1/explain'){articleCalls++;if(!firstAsk)firstAsk=Date.now();if(Date.now()-firstAsk<2000){status=202;data={pending:true};}else data=answer;}
   if(u.pathname==='/api/articles/1/explain-passage'){
    const mode=r.request().postDataJSON()?.mode||'simpler';modes.push(mode);
    if(mode==='detail'){status=202;data={pending:true};}
    else data={simpler:'The pool allowed many more connections.'};
   }
   return r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(origin+'/article/1');await page.getByRole('button',{name:'Explain',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Explain article'});await dialog.getByText('Reading the source…', {exact:false}).waitFor();
  await page.waitForFunction(()=>true);
  await dialog.getByText('The oversized pool caused a fictional outage.').waitFor({timeout:12000});
  assert.ok(articleCalls>=2);
  await dialog.getByText('Technical deep dive',{exact:false}).click();
  assert.equal(await dialog.getByText('More connections consumed file descriptors.',{exact:false}).isVisible(),true);
  await dialog.getByText('Source evidence',{exact:false}).click();
  await dialog.getByRole('button',{name:/The connection pool ceiling/}).click();await dialog.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Back to where you were'}).click();
  await page.evaluate(()=>{const p=[...document.querySelectorAll('article p')].find(e=>e.textContent.includes('512 to 4096'));const r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r);document.dispatchEvent(new Event('selectionchange'));});
  await page.getByRole('toolbar',{name:'Selected text'}).getByRole('button',{name:'Explain further'}).click();
  const selected=page.getByRole('dialog',{name:'Selected passage'});await selected.getByText('Reading the source…',{exact:false}).waitFor();
  await selected.getByRole('button',{name:'Simplify'}).click();
  await selected.getByText('The pool allowed many more connections.').waitFor();
  await page.waitForTimeout(4500);
  assert.ok(modes.includes('detail')&&modes.includes('simpler'));assert.ok(modes.slice(modes.indexOf('simpler')).every(mode=>mode==='simpler'),'switching mode cancels the old pending poll');
  await page.keyboard.press('Escape');await selected.waitFor({state:'hidden'});
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);await ctx.close();
  console.log(width,'pending -> result, progressive details, source jump and cancelled old mode passed');
 }
}finally{await browser.close();}
