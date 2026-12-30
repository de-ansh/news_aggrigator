// Actual bounded saved-feed API and disposable SQLite, no publisher requests.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_QUEUE_PLAYWRIGHT||'playwright');
const origin=process.env.READER_SAVED_FEED_ORIGIN||'http://127.0.0.1:43253',fixture='http://127.0.0.1:43254';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_QUEUE_CHROMIUM||undefined,args:['--disable-background-networking']});
const shot=process.env.READER_SAVED_FEED_SCREENSHOTS;if(shot)await mkdir(shot,{recursive:true});
const errors=[],external=[],pages=[];
const profile=async(width,theme)=>{
 const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin){external.push(u.origin);return route.abort();}
  if(!u.pathname.startsWith('/api/'))return route.continue();
  const supported=['/api/me','/api/articles','/api/articles/starred','/api/reading-history/search'].includes(u.pathname)||/^\/api\/articles\/\d+\/star$/.test(u.pathname);
  if(!supported)return route.fulfill({status:200,contentType:'application/json',body:'[]'});
  const method=route.request().method(),body=route.request().postData();
  const result=await fetch(fixture+u.pathname+u.search,{method,headers:{'x-forwarded-email':'owner@example.test',...(body?{'Content-Type':'application/json'}:{})},...(body?{body}:{})});
  const payload=await result.text();const next=result.headers.get('X-Reader-Saved-Cursor');
  if(u.pathname==='/api/articles/starred')pages.push({width,limit:Number(u.searchParams.get('limit')),cursor:u.searchParams.get('cursor'),count:JSON.parse(payload).length,bytes:payload.length,q:u.searchParams.get('q')});
  return route.fulfill({status:result.status,contentType:'application/json',headers:next?{'X-Reader-Saved-Cursor':next}:{},body:payload});
 });
 return {ctx,page};
};
const savedButton=p=>p.getByRole('group',{name:'Article filter'}).getByRole('button',{name:'Saved',exact:true});
const articles=p=>p.locator('main ul').filter({has:p.getByRole('heading',{name:/Fixture saved article/})}).locator('li');
try{
 for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[1440,'light']]){
  const {ctx,page}=await profile(width,theme);
  await page.goto(origin+'/');await savedButton(page).click();
  await page.getByRole('heading',{name:'Fixture saved article 73',exact:true}).first().waitFor();
  assert.equal(await articles(page).count(),50);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(shot)await page.screenshot({path:shot+`/feed-${width}.png`});
  await page.getByRole('button',{name:'Load more articles',exact:true}).click();
  await page.getByRole('heading',{name:'Fixture saved article 01',exact:true}).waitFor();
  assert.equal(await articles(page).count(),73);
  assert.equal(await page.getByRole('button',{name:'Load more articles',exact:true}).count(),0);
  await page.getByLabel('Search articles').fill('Unique search phrase');
  await page.getByRole('heading',{name:'Fixture saved article 01',exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('main ul li').length===1);
  await page.goto(origin+'/reading');await page.getByRole('heading',{name:'My reading',exact:true}).waitFor();
  await page.getByRole('link',{name:'Fixture saved article 73',exact:true}).first().waitFor();
  assert.equal(await page.locator('main a[href^="/article/"]').count(),12);
  await ctx.close();
 }
 // Remove the boundary from the first page. Continuing starts with the next older item, not the shifted offset.
 const {ctx,page}=await profile(390,'light');
 await page.goto(origin+'/');await savedButton(page).click();
 await page.getByRole('heading',{name:'Fixture saved article 24',exact:true}).waitFor();
 const edge=page.getByRole('heading',{name:'Fixture saved article 24',exact:true}).locator('xpath=ancestor::li');
 await edge.getByRole('button',{name:'Remove from saved articles'}).click();
 await edge.waitFor({state:'hidden'});
 await page.getByRole('button',{name:'Load more articles'}).click();
 await page.getByRole('heading',{name:'Fixture saved article 23',exact:true}).waitFor();
 assert.equal(await articles(page).count(),72);
 assert.ok(pages.every(p=>[3,12,50].includes(p.limit)&&p.count<=p.limit));
 assert.ok(pages.some(p=>p.width===1440&&p.limit===3&&p.count===3));
 assert.ok(pages.some(p=>p.limit===12&&p.count===12));
 assert.ok(pages.some(p=>p.limit===50&&p.cursor&&p.count===23));
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 await ctx.close();console.log('Saved feed: 4 responsive widths, real cursor pages, exact preview bounds, body search and removal of the cursor row passed.');
}finally{await browser.close();}
