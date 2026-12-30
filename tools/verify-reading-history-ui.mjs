// Local frontend + real owner-only Fastify and disposable SQLite. All external origin requests are blocked.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_HISTORY_PLAYWRIGHT||'playwright');
const origin=process.env.READER_HISTORY_ORIGIN||'http://127.0.0.1:43249',api='http://127.0.0.1:43250';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_HISTORY_CHROMIUM||undefined,args:['--disable-background-networking']});
const shot=process.env.READER_HISTORY_SCREENSHOTS;if(shot)await mkdir(shot,{recursive:true});
const headers={'x-forwarded-email':'owner@example.test'};
const markRead=async id=>{const r=await fetch(api+`/api/articles/${id}/read`,{method:'POST',headers});assert.equal(r.status,200);};
const state=async id=>(await fetch(api+`/fixture/read-state/${id}`,{headers})).json();
try{
 for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[1440,'light']]){
  // Reset the two fictional marks used by this run, back to read without touching any real user data.
  await markRead(2);await markRead(3);
  const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,timezoneId:'Asia/Kolkata',serviceWorkers:'block'});
  const page=await ctx.newPage(),external=[],errors=[],mutations=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin){external.push(u.origin);return route.abort();}
   if(!u.pathname.startsWith('/api/'))return route.continue();
   if(!['/api/me','/api/books','/api/articles/starred','/api/reading-progress','/api/reading-history/search'].includes(u.pathname)&&!/^\/api\/articles\/\d+\/unread$/.test(u.pathname))return route.fulfill({status:200,contentType:'application/json',body:'[]'});
   const method=route.request().method(),h={...headers};
   const body=route.request().postData();
   if(body)h['Content-Type']='application/json';
   if(u.pathname.endsWith('/unread'))mutations.push({path:u.pathname,body:JSON.parse(body)});
   const r=await fetch(api+u.pathname+u.search,{method,headers:h,...(body?{body}:{})});
   return route.fulfill({status:r.status,contentType:'application/json',body:await r.text()});
  });
  await page.goto(origin+'/reading');const preview=page.getByRole('region',{name:'Recently marked read'});
  await preview.getByRole('article').first().waitFor();assert.equal(await preview.getByRole('article').count(),3);
  await preview.getByRole('link',{name:'View history'}).click();
  await page.getByRole('heading',{name:'Reading history',exact:true}).waitFor();
  const results=page.getByRole('region',{name:'History results'});
  await results.getByRole('article').first().waitFor();assert.equal(await results.getByRole('article').count(),30);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'history overflow');
  if(shot){await page.addStyleTag({content:'nextjs-portal{display:none!important}'});await page.screenshot({path:`${shot}/history-${width}-${theme}.png`});}
  await results.getByRole('button',{name:'Load more history'}).click();
  await results.getByRole('heading',{name:'Date unavailable',exact:true}).waitFor();
  assert.equal(await results.getByRole('article').count(),36);
  assert.equal(await results.getByRole('article',{name:'Fixture article 38'}).count(),0,'another user must never appear');
  assert.equal(await results.getByRole('article',{name:'Fixture article 37'}).count(),0,'unread must never appear');
  assert.equal(new Set(await results.getByRole('article').evaluateAll(els=>els.map(e=>e.getAttribute('aria-label')))).size,36);
  const input=page.getByRole('searchbox',{name:'Find previously read articles'});
  await input.fill('fixture special');await page.getByRole('button',{name:'Search',exact:true}).click();
  const special=results.getByRole('article',{name:'Fixture special saved article'});
  await special.waitFor();assert.equal(await results.getByRole('article').count(),1);
  assert.equal(new URL(page.url()).search,'','private search must not enter URL');
  const savedResponse=page.waitForResponse(r=>r.url().endsWith('/api/reading-history/search')&&r.request().postDataJSON()?.savedOnly===true);
  await page.getByRole('button',{name:'Saved only'}).click();await savedResponse;await special.waitFor();await page.waitForFunction(()=>!document.querySelector('button[aria-label="Mark unread: Fixture special saved article"]')?.disabled);
  // Another device marks it read later: the stale action must not undo that action.
  await markRead(2);
  await special.getByRole('button',{name:'Mark unread: Fixture special saved article'}).click();
  await page.getByText('This article changed on another device. Refreshing history.',{exact:true}).waitFor();
  await special.waitFor();assert.equal((await state(2)).isRead,true);
  await special.getByRole('button',{name:'Mark unread: Fixture special saved article'}).click();
  await special.waitFor({state:'hidden'});
  await page.getByRole('status').getByText(/reading position are unchanged/).waitFor();
  assert.deepEqual(await state(2),{isRead:false,isStarred:true,notesPreserved:true});
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  await results.getByRole('article').first().waitFor();assert.equal(await results.getByRole('article').count(),30);
  await input.fill('AI systems');await page.getByRole('button',{name:'Search',exact:true}).click();await results.getByRole('article').first().waitFor();
  assert.equal(await results.getByRole('article').count(),30);
  await page.getByRole('button',{name:'Clear',exact:true}).click();
  await results.getByRole('article').first().waitFor();
  assert.equal(await page.getByRole('button',{name:'All marked read'}).getAttribute('aria-pressed'),'true');
  await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));
  await page.getByText('Private session ended. Sign in again to see your history.').waitFor();
  assert.equal(await page.getByRole('article').count(),0);assert.equal(await page.getByRole('searchbox').count(),0);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  assert.ok(mutations.every(x=>Object.keys(x.body).join()==='expectedReadAt'));
  await ctx.close();console.log(width,theme,'real history, pagination, filters, conflict/retry, mark unread and private clear passed');
 }
}finally{await browser.close();}
