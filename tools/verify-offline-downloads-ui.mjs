// Actual production service worker, real CacheStorage, full offline document loads, fictional articles only.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_QUEUE_PLAYWRIGHT||'playwright');
const origin=process.env.READER_OFFLINE_ORIGIN||'http://127.0.0.1:43251';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_QUEUE_CHROMIUM||undefined,args:['--disable-background-networking']});
const shot=process.env.READER_OFFLINE_SCREENSHOTS;if(shot)await mkdir(shot,{recursive:true});
const external=[],errors=[];
try{
 for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[1440,'light']]){
  const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,reducedMotion:'reduce'});
  await ctx.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin){external.push(u.origin);return route.abort();}return route.continue();});
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/article/1');await page.getByRole('heading',{name:'Offline fixture article 1',exact:true}).waitFor();
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await page.getByLabel('More actions',{exact:true}).click();
  await page.getByRole('button',{name:'Download offline',exact:true}).click();
  await page.getByText('Article text downloaded. Find it in Downloads',{exact:false}).waitFor({timeout:30000});
  assert.equal(await page.evaluate(async()=>!!await caches.match('/reading/downloads',{cacheName:'reader-pages-v2'})),true);
  // User has never visited the downloads page online.
  await ctx.setOffline(true);
  await page.getByRole('link',{name:'Open downloads',exact:true}).click();
  await page.waitForURL(origin+'/reading/downloads');
  await page.getByRole('link',{name:'Offline fixture article 1',exact:true}).waitFor({timeout:20000});
  await page.getByText('Offline',{exact:true}).waitFor();await page.getByText('1 article available',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.waitForFunction(()=>document.querySelector('header img')?.naturalWidth>0);
  if(shot)await page.screenshot({path:shot+`/downloads-${width}.png`});
  await page.getByRole('searchbox',{name:'Find a download'}).fill('Absent');await page.getByText('No downloads match your search.',{exact:true}).waitFor();
  await page.getByRole('searchbox',{name:'Find a download'}).fill('Fictional publisher');
  await page.getByRole('link',{name:'Offline fixture article 1',exact:true}).click();
  await page.waitForURL(origin+'/article/1');await page.getByRole('heading',{name:'Offline fixture article 1',exact:true}).waitFor();
  await page.getByText('Fictional offline text, available without the network.',{exact:true}).first().waitFor();
  await page.getByLabel('More actions',{exact:true}).click();await page.getByRole('link',{name:'Open downloads',exact:true}).click();
  await page.getByRole('button',{name:'Remove download for Offline fixture article 1'}).click();
  await page.getByText('0 articles available',{exact:true}).waitFor();
  assert.equal(await page.evaluate(async()=>!!await caches.match('/api/articles/1',{cacheName:'reader-saved-v1'})),false);
  assert.equal(await page.evaluate(async()=>!!await caches.match('/article/1',{cacheName:'reader-saved-v1'})),false);
  // Old interrupted downloads are not presented as ready, but can be removed without a network.
  await page.evaluate(async()=>{const c=await caches.open('reader-saved-v1');await c.put('/api/articles/2',new Response(JSON.stringify({id:2,title:'Incomplete article',source_title:'Fixture'}),{headers:{'Content-Type':'application/json'}}));});
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await page.getByRole('heading',{name:'Incomplete copies (1)'}).waitFor();
  await page.getByRole('button',{name:'Remove incomplete download 2'}).click();
  await page.getByRole('heading',{name:'Incomplete copies (1)'}).waitFor({state:'hidden'});
  // Reconnect and prepare another real copy, then confirm the worker's sign-out purge still dismantles the private shelf.
  await ctx.setOffline(false);await page.goto(origin+'/article/2');await page.getByRole('heading',{name:'Offline fixture article 2',exact:true}).waitFor();
  await page.getByLabel('More actions',{exact:true}).click();await page.getByRole('button',{name:'Download offline',exact:true}).click();
  await page.getByText('Article text downloaded. Find it in Downloads',{exact:false}).waitFor();
  await page.getByRole('link',{name:'Open downloads',exact:true}).click();await page.getByRole('link',{name:'Offline fixture article 2',exact:true}).waitFor();
  await page.evaluate(()=>navigator.serviceWorker.controller.postMessage({type:'clear-private'}));
  await page.getByText('Private reading session ended.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Offline fixture article 2',exact:true}).count(),0);
  assert.equal(await page.evaluate(async()=>await caches.has('reader-saved-v1')),false);
  await ctx.close();
 }
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 console.log('Four real browser widths: explicit download primes unvisited shelf; offline full reload, search, open, remove, incomplete cleanup and worker sign-out passed.');
}finally{await browser.close();}
