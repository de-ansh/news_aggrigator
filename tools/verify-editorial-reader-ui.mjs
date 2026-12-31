// Synthetic editorial reader test. The original link is never opened; all external network blocked.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_EDITORIAL_PLAYWRIGHT||'playwright');
const origin=process.env.READER_EDITORIAL_ORIGIN||'http://127.0.0.1:43258';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_EDITORIAL_CHROMIUM||undefined,args:['--disable-background-networking']});
const shots=process.env.READER_EDITORIAL_SCREENSHOTS;if(shots)await mkdir(shots,{recursive:true});
const longTitle='Building reliable services: what changes when your processing pipeline needs to recover without losing work';
const text='A reliable reading experience depends on predictable hierarchy and stable navigation. This fictional article is used only to test the editorial presentation and reading controls.';
const paragraphs=Array.from({length:18},(_,i)=>'<p>'+text+'</p>'+(i===2?'<h2>Make checkpoints explicit</h2>':i===7?'<h2>Preserve the original record</h2><pre><code>const checkpoint = { version: 2, status: "ready" };</code></pre>':i===12?'<h2>Measure the tradeoffs</h2><blockquote>Clarity and evidence matter more than decoration.</blockquote>':'')).join('');
try{
 for(const [width,theme,long] of [[320,'light',true],[390,'light',false],[390,'dark',false],[768,'light',true],[1440,'light',false],[1440,'dark',true]]){
  const article={id:1,source_id:1,guid:'fixture',title:long?longTitle:'Reliable systems are built to recover',source_title:long?'Fictional Engineering and Distributed Systems Review':'Fictional Engineering',canonical_url:'https://example.test/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:long?'Alex Fictional Contributor with a Long Name':'Alex Fictional',word_count:1200,is_read:0,is_starred:0,clean_html:paragraphs,plain_text:text.repeat(18),from_feed:false,has_media:false,media_links:[]};
  const context=await browser.newContext({viewport:{width,height:850},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await context.newPage(),external=[],errors=[];let stars=0;
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin){external.push(url.origin);return route.abort();}
    if(!url.pathname.startsWith('/api/'))return route.continue();
    const body=url.pathname==='/api/articles/1'?article:url.pathname==='/api/me'?{email:'fixture@example.test',isAdmin:true}:url.pathname==='/api/explain/status'?{enabled:true,simpler:true}:url.pathname==='/api/reading/audio/voices'?{neural:true}:url.pathname==='/api/articles/1/star'?(stars++,{ok:true}):[];
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  });
  await page.goto(origin+'/article/1');
  const title=page.getByRole('heading',{name:article.title,exact:true});
  await title.waitFor();
  await page.getByRole('button',{name:'Listen',exact:true}).waitFor();
  const header=page.locator('main header');
  await header.getByText(article.source_title,{exact:true}).waitFor();
  const tb=await title.boundingBox(),sb=await header.getByText(article.source_title,{exact:true}).boundingBox();
  assert.ok(tb.y+tb.height<=sb.y+1,'title must lead publication/byline');
  assert.ok(tb.x>=0&&tb.x+tb.width<=width+1,'long headline clipped');
  const family=await title.evaluate(e=>getComputedStyle(e).fontFamily);
  assert.match(family,/Georgia/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  for(const name of ['Back to the article list','Navigate workspace','Listen','Explain','Find in article','Reading settings']){
    const control=page.getByRole('button',{name,exact:true});await control.waitFor();
    const box=await control.boundingBox();assert.ok(box.width>=43&&box.height>=43&&box.x>=0&&box.x+box.width<=width+1,name+' touch target clipped');
  }
  const actionBoxes=await header.locator('button,a').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {y:r.y,w:r.width,h:r.height};}));
  assert.ok(actionBoxes.every(r=>r.w>=43&&r.h>=43),'secondary actions are too small');
  assert.ok(Math.max(...actionBoxes.map(r=>r.y))-Math.min(...actionBoxes.map(r=>r.y))<=2,'secondary actions wrap into a wasted row: '+width+' '+JSON.stringify(actionBoxes));
  if(shots)await page.screenshot({path:shots+'/editorial-'+width+'-'+theme+'.png'});
  await header.getByRole('button',{name:'Save for later'}).click();await header.getByRole('button',{name:'Saved',exact:true}).waitFor();assert.equal(stars,1);
  await header.getByRole('button',{name:'Notes',exact:true}).click();await page.getByRole('heading',{name:'Notes & bookmarks'}).waitFor();await page.getByRole('button',{name:'Close notes'}).click();
  await header.getByRole('button',{name:/Contents/}).click();const contents=page.getByRole('dialog',{name:'In this article'});await contents.waitFor();assert.ok((await contents.boundingBox()).x+(await contents.boundingBox()).width>=width-2,'contextual contents should open right');if(shots)await page.screenshot({path:shots+'/contents-right-'+width+'-'+theme+'.png'});await page.getByRole('button',{name:'Close contents'}).click();
  await page.getByRole('button',{name:'Reading settings'}).click();
  const settings=page.getByRole('dialog',{name:'Reading settings'});await settings.waitFor();
  await settings.getByRole('group',{name:'Font'}).getByRole('button',{name:'Sans'}).click();
  assert.doesNotMatch(await title.evaluate(e=>getComputedStyle(e).fontFamily),/Georgia/);
  await settings.getByRole('group',{name:'Font'}).getByRole('button',{name:'Serif'}).click();
  await page.keyboard.press('Escape');
  const navButton=page.getByRole('button',{name:'Navigate workspace'});assert.ok((await navButton.boundingBox()).x<(await page.getByRole('button',{name:'Listen',exact:true}).boundingBox()).x,'workspace navigation must precede reading actions');await navButton.click();const drawer=page.getByRole('dialog',{name:'Go to page'});await drawer.waitFor();assert.ok((await drawer.boundingBox()).x<2,'workspace navigation opens on left');
  if(shots)await page.screenshot({path:shots+'/navigation-left-'+width+'-'+theme+'.png'});await page.getByRole('button',{name:'Close navigation'}).waitFor();await page.getByRole('button',{name:'Close navigation'}).click();
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log(width,theme,'editorial headline/byline, typography, touch navigation, saved state, notes, contents, no overflow passed');
  await context.close();
 }
}finally{await browser.close();}
