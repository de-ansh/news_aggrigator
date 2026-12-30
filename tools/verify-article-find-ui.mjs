// Synthetic long article and mocked owner progress; browser cannot contact any external origin.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_FIND_PLAYWRIGHT||'playwright');
const origin=process.env.READER_FIND_ORIGIN||'http://127.0.0.1:43246';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_FIND_CHROMIUM||undefined,args:['--disable-background-networking']});
const paragraphs=Array.from({length:70},(_,i)=>`Fictional paragraph ${i+1}. Reliable services checkpoint state and use stable identifiers. This synthetic explanation keeps enough context to test returning to the original reading passage across screen sizes.`);
const html=paragraphs.map((p,i)=>`<p data-fixture="${i}">${p}${i===4?' A Retry <em>queue</em> preserves work.':i===45?' A retry <strong>queue</strong> can be durable.':i===68?' A RETRY QUEUE can recover after crashes.':i===34?' C++ [a.b] are literal terms.':i===50?' '+('needle '.repeat(310)):''}</p>`).join('')+'<span hidden>hidden-only-secret</span>';
const article={id:1,source_id:1,guid:'fixture',title:'Designing reliable systems for long technical reading',source_title:'Fictional Engineering',canonical_url:'https://example.test/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:'Fixture author',word_count:2400,is_read:0,is_starred:0,clean_html:html,plain_text:paragraphs.join('\n'),from_feed:false,has_media:false,media_links:[]};
const scope='a'.repeat(64);
const screenshots=process.env.READER_FIND_SCREENSHOTS;if(screenshots)await mkdir(screenshots,{recursive:true});
try{
 for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[1440,'light']]){
  const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(),external=[],errors=[],writes=[],apiRequests=[];let progress=null,reads=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==origin){external.push(u.origin);return route.abort();}
   if(!u.pathname.startsWith('/api/'))return route.continue();
   const method=route.request().method(),path=u.pathname;
   apiRequests.push({path:u.pathname+u.search,method,body:route.request().postData()});
   let data=[];
   if(path==='/api/me')data={email:'owner@example.test',isAdmin:true};
   else if(path==='/api/articles/1')data=article;
   else if(path==='/api/articles/1/marks')data=[{id:1,kind:'highlight',position:'0-21',excerpt:paragraphs[0].slice(0,21),note:'Fixture note',color:'yellow',createdAt:'2026-12-29T00:00:00Z'}];
   else if(path==='/api/explain/status')data={enabled:true,simpler:true};
   else if(path==='/api/reading/audio/voices')data={neural:false};
   else if(path==='/api/articles/1/progress'){
    if(method==='PUT'){const body=route.request().postDataJSON();writes.push(body);progress={fraction:body.fraction,anchor:body.anchor,contentHash:body.contentHash,revision:(progress?.revision??0)+1,updatedAt:new Date().toISOString()};}
    data={scope,progress};
   }else if(path==='/api/articles/1/read'){reads++;data={ok:true};}
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(origin+'/article/1');
  await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
  await page.getByRole('button',{name:'Explain',exact:true}).waitFor();
  const find=page.getByRole('button',{name:'Find in article',exact:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'reader toolbar overflow');
  await page.waitForTimeout(300);
  // Record an ordinary genuine reading position before search.
  await page.locator('article [data-fixture="22"]').evaluate(el=>scrollBy(0,el.getBoundingClientRect().top-210));
  await page.waitForTimeout(2100);assert.ok(writes.length>=1,'baseline reading cursor must save');assert.equal(reads,0);
  const baseline=writes.length,original=await page.evaluate(()=>scrollY);
  const journal=await page.evaluate(()=>localStorage.getItem('reader.articleProgress.v1'));
  const savedCss=await page.evaluate(()=>CSS.highlights.has('reader-mark-yellow'));assert.equal(savedCss,true);
  await find.click();
  const panel=page.getByRole('search',{name:'Find in article'}),input=panel.getByRole('searchbox',{name:'Find text in this article'});
  await input.waitFor();assert.ok(await input.evaluate(el=>document.activeElement===el));
  await input.fill('retry queue');await panel.getByRole('status').getByText('2 of 3',{exact:true}).waitFor();
  const visible=async()=>page.evaluate(()=>{const r=[...CSS.highlights.get('reader-find-current')][0].getBoundingClientRect();const c=document.querySelector('[role="search"]').getBoundingClientRect();return r.top>c.bottom&&r.bottom<innerHeight;});
  assert.equal(await visible(),true,'active match obscured by sticky toolbar');
  assert.equal(await page.evaluate(()=>CSS.highlights.get('reader-find-all').size),3);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'search overflow');
  if(screenshots){await page.addStyleTag({content:'nextjs-portal{display:none!important}'});await page.screenshot({path:`${screenshots}/find-${width}-${theme}.png`});}
  await panel.getByRole('button',{name:'Next match'}).click();await panel.getByRole('status').getByText('3 of 3',{exact:true}).waitFor();await page.waitForTimeout(2300);
  assert.equal(await visible(),true);assert.equal(reads,0);assert.equal(writes.length,baseline);
  await panel.getByRole('button',{name:'Next match'}).click();await panel.getByRole('status').getByText('1 of 3',{exact:true}).waitFor();
  await input.press('Shift+Enter');await panel.getByRole('status').getByText('3 of 3',{exact:true}).waitFor();
  await input.press('Enter');await panel.getByRole('status').getByText('1 of 3',{exact:true}).waitFor();
  await input.fill('C++ [a.b]');await panel.getByRole('status').getByText('1 of 1',{exact:true}).waitFor();
  await input.fill('hidden-only-secret');await panel.getByRole('status').getByText('No matches',{exact:true}).waitFor();
  assert.equal(await panel.getByRole('button',{name:'Next match'}).isDisabled(),true);
  assert.equal(await page.evaluate(()=>CSS.highlights.has('reader-find-current')),false);
  await input.fill('needle');await panel.getByRole('status').getByText(/of 300\+/).waitFor();
  assert.equal(await page.evaluate(()=>CSS.highlights.get('reader-find-all').size),300);
  await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForTimeout(2300);
  assert.equal(reads,0);assert.equal(writes.length,baseline);assert.equal(await page.evaluate(()=>localStorage.getItem('reader.articleProgress.v1')),journal);
  await panel.getByRole('button',{name:'Back to reading spot'}).click();await panel.waitFor({state:'hidden'});await page.waitForTimeout(100);
  assert.ok(Math.abs(await page.evaluate(()=>scrollY)-original)<=4,'reading spot did not restore');
  assert.equal(await find.evaluate(el=>document.activeElement===el),true);
  assert.equal(await page.evaluate(()=>CSS.highlights.has('reader-find-all')),false);
  assert.equal(await page.evaluate(()=>CSS.highlights.has('reader-mark-yellow')),true,'saved highlights removed');
  // Keyboard opens find, Read here retains the chosen view but not a new persisted cursor.
  await page.keyboard.press('Control+f');await input.waitFor();await input.fill('retry queue');await panel.getByRole('status').getByText('2 of 3',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'Read here'}).click();await panel.waitFor({state:'hidden'});
  assert.equal(await page.locator('article [data-fixture="45"]').evaluate(el=>{const r=el.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight;}),true);
  await page.waitForTimeout(2200);assert.equal(writes.length,baseline);assert.equal(reads,0);
  // Ordinary reading after exiting search is still saved.
  await page.evaluate(()=>scrollBy(0,250));await page.waitForTimeout(2100);assert.ok(writes.length>baseline);
  // Focus mode retains the Find button; Escape closes search before leaving focus.
  await page.getByLabel('More actions',{exact:true}).click();await page.locator('details[open]').getByRole('button',{name:'Focus mode',exact:true}).click();
  await page.getByRole('button',{name:'Exit focus mode'}).waitFor();await find.click();await input.waitFor();await input.fill('retry queue');await panel.getByRole('status').getByText(/of 3/).waitFor();
  await input.press('Escape');await panel.waitFor({state:'hidden'});assert.equal(await page.getByRole('button',{name:'Exit focus mode'}).isVisible(),true);
  await find.click();await input.fill('needle');await panel.getByRole('status').getByText(/of 300\+/).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));await panel.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>CSS.highlights.has('reader-find-all')),false);
  assert.ok(!JSON.stringify(apiRequests).includes('retry queue'));assert.ok(!JSON.stringify(apiRequests).includes('C++ [a.b]'));
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  await ctx.close();console.log(width,theme,'literal matches, range highlighting, keyboard, focus, bounded results, resume, no search-driven progress writes passed');
 }
 // A slow initial remote cursor cannot pull the reader away from a search result.
 const ctx=await browser.newContext({viewport:{width:390,height:850},serviceWorkers:'block',reducedMotion:'reduce'});
 const page=await ctx.newPage();let releaseProgress;let requested=false;const writes=[];const external=[];
 await page.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin){external.push(u.origin);return r.abort();}
   if(!u.pathname.startsWith('/api/'))return r.continue();
   let data=[];
   if(u.pathname==='/api/me')data={email:'owner@example.test',isAdmin:true};
   else if(u.pathname==='/api/articles/1')data=article;
   else if(u.pathname==='/api/articles/1/progress'){
     if(r.request().method()==='GET'&&!requested){requested=true;await new Promise(resolve=>{releaseProgress=resolve;});}
     if(r.request().method()!=='GET')writes.push(r.request().method());
     data={scope,progress:{fraction:.37,anchor:null,contentHash:null,revision:1,updatedAt:'2026-12-29T00:00:00Z'}};
   }else if(u.pathname==='/api/articles/1/read')writes.push('read');
   else if(u.pathname==='/api/explain/status')data={enabled:false,simpler:false};
   else if(u.pathname==='/api/reading/audio/voices')data={neural:false};
   return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.goto(origin+'/article/1');await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
 await page.getByRole('button',{name:'Find in article',exact:true}).click();const panel=page.getByRole('search',{name:'Find in article'});await panel.getByRole('searchbox').fill('retry queue');
 await panel.getByRole('status').getByText('1 of 3',{exact:true}).waitFor();await page.waitForFunction(()=>CSS.highlights.has('reader-find-current'));
 const before=await page.evaluate(()=>scrollY);assert.ok(releaseProgress);releaseProgress();
 await page.waitForTimeout(800);assert.ok(Math.abs(await page.evaluate(()=>scrollY)-before)<=3,'slow remote cursor interrupted search');
 await panel.getByRole('button',{name:'Back to reading spot'}).click();await panel.waitFor({state:'hidden'});
 await page.getByText('Continued where you left off',{exact:false}).waitFor();
 assert.ok(await page.evaluate(()=>scrollY)>before);assert.deepEqual(writes,[]);assert.deepEqual(external,[]);
 await ctx.close();console.log('Slow initial cursor deferred until returning from find; no progress writes.');

}finally{await browser.close();}
