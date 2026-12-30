// Two isolated browser profiles; real authenticated queue API + disposable SQLite over loopback.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_QUEUE_PLAYWRIGHT||'playwright');
const origin=process.env.READER_QUEUE_ORIGIN||'http://127.0.0.1:43247',fixture='http://127.0.0.1:43248';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_QUEUE_CHROMIUM||undefined,args:['--disable-background-networking']});
const external=[],errors=[],queueWrites=[],shot=process.env.READER_QUEUE_SCREENSHOTS;if(shot)await mkdir(shot,{recursive:true});
const read=async()=>{const res=await fetch(fixture+'/api/listen-queue',{headers:{'x-forwarded-email':'owner@example.test'}});assert.equal(res.status,200);return res.json()};
const assertIds=async ids=>assert.deepEqual((await read()).items.map(x=>x.id),ids);
const profile=async(width,theme,legacy)=>{
 const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
 let queueUnavailable=false;
 if(legacy)await ctx.addInitScript(value=>{if(!localStorage.getItem('reader.listen.queue.v2'))localStorage.setItem('reader.listen.queue',JSON.stringify(value));},legacy);
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin){external.push(u.origin);return route.abort();}
  if(!u.pathname.startsWith('/api/'))return route.continue();
  if(queueUnavailable&&u.pathname==='/api/listen-queue')return route.abort();
  // Explicitly proxy only the synthetic fixture API. No publisher requests.
  const supported=u.pathname==='/api/me'||u.pathname==='/api/listen-queue'||/^\/api\/articles\/\d+(?:\/(?:marks|progress|read))?$/.test(u.pathname)||['/api/explain/status','/api/reading/audio/voices'].includes(u.pathname);
  if(!supported)return route.fulfill({status:200,contentType:'application/json',body:'[]'});
  const headers={'x-forwarded-email':'owner@example.test'},method=route.request().method();
  if(method!=='GET'){headers['Content-Type']='application/json';if(u.pathname==='/api/listen-queue')queueWrites.push(JSON.parse(route.request().postData()));}
  const res=await fetch(fixture+u.pathname+u.search,{method,headers,...(route.request().postData()?{body:route.request().postData()}:{} )});
  return route.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
 });
 return {ctx,page,breakQueue:(value)=>{queueUnavailable=value;}};
};
const synced=async p=>p.getByText('Synced across your devices',{exact:true}).waitFor({timeout:15000});
const local=async p=>p.getByText('On this device · sync pending',{exact:true}).waitFor();
const add=async(p,id)=>{
 await p.goto(origin+'/article/'+id);await p.getByRole('heading',{name:'Fixture article '+id}).waitFor();
 await p.getByLabel('More actions',{exact:true}).click();const q=p.getByRole('button',{name:'Listen later',exact:false});await q.waitFor();await q.click();await p.getByRole('button',{name:'Queued',exact:false}).waitFor();
};
const queue=async p=>{await p.goto(origin+'/listen');await synced(p);};
const refresh=async p=>{await p.getByRole('button',{name:'Refresh queue'}).click();};
const row=(p,id)=>p.getByRole('link',{name:'Fixture article '+id,exact:true});
const waitIds=async(ids)=>{for(let i=0;i<100;i++){if(JSON.stringify((await read()).items.map(x=>x.id))===JSON.stringify(ids))return;await new Promise(r=>setTimeout(r,100));}await assertIds(ids);};
try{
 const {ctx:phone,page:mobile,breakQueue}=await profile(390,'dark');
 const {ctx:laptop,page:desk}=await profile(1440,'light');
 await add(mobile,1);await waitIds([1]);await add(mobile,2);await waitIds([1,2]);await queue(mobile);
 await queue(desk);await row(desk,1).waitFor();await row(desk,2).waitFor();
 await desk.getByRole('button',{name:'Move Fixture article 2 up'}).click();await waitIds([2,1]);await synced(desk);
 await refresh(mobile);await mobile.waitForFunction(()=>[...document.querySelectorAll('main a[href^="/article/"]')].map(x=>x.textContent).join(',')==='Fixture article 2,Fixture article 1');
 if(shot){await mobile.addStyleTag({content:'nextjs-portal{display:none!important}'});await mobile.screenshot({path:shot+'/queue-mobile.png'});await desk.addStyleTag({content:'nextjs-portal{display:none!important}'});await desk.screenshot({path:shot+'/queue-laptop.png'});}
 // Offline phone removes one item. Laptop independently adds a new item. Neither may overwrite the other.
 await phone.setOffline(true);await local(mobile);
 await row(mobile,1).locator('xpath=../..').getByRole('button',{name:'Remove',exact:true}).click();
 await row(mobile,1).waitFor({state:'hidden'});await assertIds([2,1]);
 await add(desk,3);await waitIds([2,1,3]);await queue(desk);
 await phone.setOffline(false);await mobile.getByText('Queue changed on another device',{exact:true}).waitFor({timeout:15000});
 if(shot)await mobile.screenshot({path:shot+'/queue-conflict.png'});
 await assertIds([2,1,3]);await mobile.getByRole('button',{name:'Use synced queue'}).click();await synced(mobile);await row(mobile,1).waitFor();await row(mobile,3).waitFor();
 // Both offline and subsequent online edits survive a page reload; explicit local conflict choice uses newest revision.
 await phone.setOffline(true);await local(mobile);await row(mobile,1).locator('xpath=../..').getByRole('button',{name:'Remove',exact:true}).click();await row(mobile,1).waitFor({state:'hidden'});
 await desk.getByRole('button',{name:'Move Fixture article 3 up'}).click();await waitIds([2,3,1]);await synced(desk);
 await phone.setOffline(false);await mobile.getByText('Queue changed on another device',{exact:true}).waitFor({timeout:15000});
 await mobile.getByRole('button',{name:"Keep this device's queue"}).click();await waitIds([2,3]);await synced(mobile);
 // An unacknowledged local draft survives a reload even when the queue API is unreachable.
 breakQueue(true);await refresh(mobile);await local(mobile);
 await row(mobile,3).locator('xpath=../..').getByRole('button',{name:'Remove',exact:true}).click();await row(mobile,3).waitFor({state:'hidden'});
 await mobile.reload();await local(mobile);await row(mobile,2).waitFor();assert.equal(await row(mobile,3).count(),0);
 await assertIds([2,3]);breakQueue(false);await mobile.getByRole('button',{name:'Retry sync'}).click();await waitIds([2]);await synced(mobile);
 // Older unscoped list is not silently restored over a previously synced queue.
 const {ctx:legacyCtx,page:old}=await profile(768,'light',[{id:4,title:'Fixture article 4',source:'Fictional engineering'}]);
 await old.goto(origin+'/listen');await old.getByText('Queue changed on another device',{exact:true}).waitFor();
 await assertIds([2]);await old.getByRole('button',{name:'Add device entries'}).click();await waitIds([2,4]);await synced(old);
 // Sign-out purges browser-local queue and rejects later local updates, but the private server list remains intact.
 await old.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));await old.getByText('Private session ended',{exact:true}).waitFor();
 assert.equal(await old.evaluate(()=>localStorage.getItem('reader.listen.queue.v2')),null);await assertIds([2,4]);
 await refresh(desk);await row(desk,4).waitFor();await desk.reload();await synced(desk);await row(desk,4).waitFor();
 assert.equal(await desk.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 assert.ok(queueWrites.length>=5);assert.ok(queueWrites.every(b=>Object.keys(b).sort().join(',')==='expectedRevision,ids,scope'));
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 await phone.close();await laptop.close();await legacyCtx.close();
 console.log('Phone/laptop sync, reorder, offline conflicts, both resolutions, legacy import, reload and sign-out passed; real SQLite API; no external requests.');
}finally{await browser.close();}
