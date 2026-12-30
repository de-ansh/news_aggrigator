// Loopback-only fixture: verifies UI controls and reading position without production data.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_FOCUS_PLAYWRIGHT||'playwright');
const origin=process.env.READER_FOCUS_ORIGIN||'http://127.0.0.1:43240';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({executablePath:process.env.READER_FOCUS_CHROMIUM||undefined,headless:true,args:['--disable-background-networking']});
const paragraphs=Array.from({length:55},(_,i)=>`Fictional paragraph ${i+1}. Reliable services keep checkpoints, handle retries and preserve user choices. This is synthetic text used to verify the reading experience across screen sizes.`);
const article={id:1,source_id:1,guid:'fixture',title:'Designing reliable systems for long reading sessions',source_title:'Fictional Engineering',canonical_url:'https://example.test/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:'Fictional author',word_count:1600,is_read:0,is_starred:0,clean_html:paragraphs.map((p,i)=>(i%12===0?`<h2>Section ${i/12+1}</h2>`:'')+`<p>${p}</p>`).join(''),plain_text:paragraphs.join('\n'),from_feed:false,has_media:false,media_links:[]};
const shot=process.env.READER_FOCUS_SCREENSHOTS;if(shot)await mkdir(shot,{recursive:true});
try{
 for(const [width,theme] of [[320,'light'],[390,'light'],[768,'light'],[1440,'light'],[390,'dark'],[1440,'dark']]){
  const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage();const external=[],errors=[];let readCalls=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async r=>{const url=new URL(r.request().url());if(url.origin!==origin){external.push(url.origin);return r.abort();}if(!url.pathname.startsWith('/api/'))return r.continue();const data=url.pathname==='/api/articles/1'?article:url.pathname==='/api/me'?{email:'fictional@example.test',isAdmin:true}:url.pathname==='/api/explain/status'?{enabled:true,simpler:true}:url.pathname==='/api/reading/audio/voices'?{neural:false}:url.pathname==='/api/articles/1/read'?(readCalls++,{ok:true}):[];return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});});
  await page.goto(origin+'/article/1');await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
  await page.waitForTimeout(550);
  const more=page.getByLabel('More actions',{exact:true});
  const exit=page.getByRole('button',{name:'Exit focus mode'});
  // Enter from the header, then leave and enter from the sticky menu mid-article.
  await page.getByRole('button',{name:'Focus mode',exact:true}).click();await exit.waitFor();
  assert.equal(await page.getByRole('button',{name:'Back to the article list'}).isVisible(),false);
  assert.equal(await page.getByRole('button',{name:'Explain',exact:true}).isVisible(),false);
  assert.equal(await page.getByRole('button',{name:'Reading settings'}).isVisible(),true);
  assert.equal(await exit.evaluate(e=>document.activeElement===e),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(shot&&width===390&&theme==='light'){await page.addStyleTag({content:'nextjs-portal{display:none!important}'});await page.screenshot({path:shot+'/focus-mobile.png'});}
  await page.keyboard.press('Escape');await more.waitFor();
  await page.evaluate(()=>{const p=document.querySelectorAll('article p')[24];window.scrollBy(0,p.getBoundingClientRect().top-180);});
  await page.waitForTimeout(700);
  const before=await page.evaluate(()=>document.querySelectorAll('article p')[24].getBoundingClientRect().top);
  await more.click();await page.locator('details[open]').getByRole('button',{name:'Focus mode',exact:true}).click();await exit.waitFor();
  const after=await page.evaluate(()=>document.querySelectorAll('article p')[24].getBoundingClientRect().top);
  assert.ok(Math.abs(before-after)<=3,`passage moved: ${before} -> ${after}`);
  if(shot&&width===1440&&theme==='light'){await page.addStyleTag({content:'nextjs-portal{display:none!important}'});await page.screenshot({path:shot+'/focus-desktop.png'});}
  const settings=page.getByRole('button',{name:'Reading settings'});await settings.click();
  const panel=page.getByRole('dialog',{name:'Reading settings'});await panel.waitFor();
  assert.equal(await panel.evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1;}),true,'settings clipped');
  // Exact visible text location survives each typography reflow.
  const adjust=async control=>{
    const before=await page.evaluate(()=>{const root=document.querySelector('article'),r=root.getBoundingClientRect(),q=document.caretRangeFromPoint(r.left+Math.min(r.width*.3,100),Math.max(92,innerHeight*.25));window.__readingAnchor=q;return q.getBoundingClientRect().top;});
    await control.click();await page.waitForTimeout(180);
    const after=await page.evaluate(()=>window.__readingAnchor.getBoundingClientRect().top);
    assert.ok(Math.abs(before-after)<=3,`typography moved text anchor: ${before} -> ${after}`);
  };
  await adjust(panel.getByRole('group',{name:'Spacing'}).getByRole('button',{name:'Loose'}));
  await adjust(panel.getByRole('group',{name:'Width'}).getByRole('button',{name:'Wide'}));
  await adjust(panel.getByRole('button',{name:'Larger text'}));
  await adjust(panel.getByRole('button',{name:'Smaller text'}));
  await adjust(panel.getByRole('group',{name:'Width'}).getByRole('button',{name:'Normal'}));
  await adjust(panel.getByRole('group',{name:'Spacing'}).getByRole('button',{name:'Normal'}));
  await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});assert.equal(await exit.isVisible(),true);
  // Selection actions remain available in Focus mode.
  await page.evaluate(()=>{const node=document.querySelectorAll('article p')[24].firstChild,r=document.createRange();r.setStart(node,0);r.setEnd(node,65);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);});
  const selection=page.getByRole('toolbar',{name:'Selected text'});await selection.waitFor();
  await selection.getByRole('button',{name:'Cancel'}).click();await selection.waitFor({state:'hidden'});
  const beforeExit=await page.evaluate(()=>document.querySelectorAll('article p')[24].getBoundingClientRect().top);
  await exit.click();await more.waitFor();
  const restored=await page.evaluate(()=>document.querySelectorAll('article p')[24].getBoundingClientRect().top);
  assert.ok(Math.abs(beforeExit-restored)<=3,`exit moved passage: ${beforeExit} -> ${restored}`);
  assert.equal(readCalls,0,'focus toggle marked an article read');
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  await ctx.close();console.log(width,theme,'focus controls, settings, passage, exit, no external requests passed');
 }
} finally{await browser.close();}
