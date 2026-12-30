// Real owner-scoped SQLite API via an isolated loopback fixture, no external requests.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_QUEUE_PLAYWRIGHT||'playwright');
const origin=process.env.READER_SAVED_ORIGIN||'http://127.0.0.1:43249',fixture='http://127.0.0.1:43250';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_QUEUE_CHROMIUM||undefined,args:['--disable-background-networking']});
const shot=process.env.READER_SAVED_SCREENSHOTS;if(shot)await mkdir(shot,{recursive:true});
const external=[],errors=[],writes=[];
const query=async(body)=>{const res=await fetch(fixture+'/api/saved-articles/search',{method:'POST',headers:{'Content-Type':'application/json','x-forwarded-email':'owner@example.test'},body:JSON.stringify(body)});assert.equal(res.status,200);return res.json();};
const profile=async(width,theme)=>{
 const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 let delayed=false;
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin){external.push(u.origin);return route.abort();}
  if(!u.pathname.startsWith('/api/'))return route.continue();
  if(!/^\/api\/(?:saved-articles(?:\/.*)?|collections(?:\/.*)?|me)$/.test(u.pathname))return route.fulfill({status:200,contentType:'application/json',body:'[]'});
  const method=route.request().method(),body=route.request().postData();
  if(method!=='GET'&&!u.pathname.endsWith('/search'))writes.push({method,path:u.pathname});
  if(delayed&&u.pathname.endsWith('/search'))await new Promise(r=>setTimeout(r,600));
  const response=await fetch(fixture+u.pathname+u.search,{method,headers:{'x-forwarded-email':'owner@example.test',...(body?{'Content-Type':'application/json'}:{})},...(body?{body}:{})});
  try{await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});}catch{}
 });
 await page.goto(origin+'/reading/saved');
 await page.getByText('36 articles',{exact:true}).waitFor();
 return{ctx,page,delay:()=>{delayed=true;}};
};
const row=(p,id)=>p.getByRole('link',{name:`Fixture article ${String(id).padStart(2,'0')}`,exact:true}).locator('xpath=../..');
try{
 for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[1440,'light']]){
  const {ctx,page}=await profile(width,theme);
  assert.equal(await page.locator('main li').count(),30);
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByText('Page 2',{exact:true}).waitFor();await row(page,1).waitFor();
  assert.equal(await page.locator('main li').count(),6);
  await page.getByRole('button',{name:'Previous',exact:true}).click();await row(page,36).waitFor();
  await page.getByLabel('Reading status',{exact:true}).selectOption('unread');await page.getByText('18 articles',{exact:true}).waitFor();
  assert.equal(await page.locator('main li').count(),18);
  await page.getByRole('button',{name:'Clear filters'}).click();await page.getByText('36 articles',{exact:true}).waitFor();
  await page.getByRole('searchbox',{name:'Search'}).fill('Fixture article 36');await page.getByText('1 article',{exact:true}).waitFor();
  await row(page,36).getByRole('button',{name:'Organize'}).click();await row(page,36).getByRole('checkbox',{name:'Systems'}).waitFor();
  assert.equal(await row(page,36).getByRole('checkbox',{name:'Systems'}).isChecked(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(shot)await page.screenshot({path:shot+`/saved-${width}.png`});
  await ctx.close();
 }
 const {ctx,page,delay}=await profile(390,'light');
 await page.getByRole('button',{name:'New collection',exact:true}).click();
 await page.getByLabel('New collection name').fill('Research notes');await page.getByRole('button',{name:'Create',exact:true}).click();
 await page.getByText('Created “Research notes”. Add saved articles with Organize.',{exact:true}).waitFor();
 await page.getByRole('searchbox',{name:'Search'}).fill('Fixture article 35');await page.getByText('1 article',{exact:true}).waitFor();
 await row(page,35).getByRole('button',{name:'Organize'}).click();
 await row(page,35).getByRole('checkbox',{name:'Research notes'}).click();
 await row(page,35).getByRole('button',{name:'Research notes',exact:true}).waitFor();
 const result=await query({q:'Research notes'});assert.equal(result.total,1);const member=result.items[0].collections.find(c=>c.name==='Research notes');assert.ok(member);
 // Collection labels visible in another fresh browser profile and available as search.
 const laptop=await profile(1440,'light');
 await laptop.page.getByRole('searchbox',{name:'Search'}).fill('Research notes');await laptop.page.getByText('1 article',{exact:true}).waitFor();await row(laptop.page,35).waitFor();
 await laptop.ctx.close();
 await row(page,35).getByRole('checkbox',{name:'AI reading'}).click();await row(page,35).getByRole('button',{name:'AI reading',exact:true}).waitFor();
 await page.getByRole('button',{name:'Clear filters'}).click();await page.getByText('36 articles',{exact:true}).waitFor();
 await page.getByLabel('Collection',{exact:true}).selectOption(String(member.id));await page.getByText('1 article',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Rename',exact:true}).click();await page.getByLabel('Rename collection').fill('Architecture');await page.getByRole('button',{name:'Save name'}).click();
 await page.getByRole('heading',{name:'Architecture',exact:true}).waitFor();
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Delete collection'}).click();
 await page.getByText('Collection removed. All books and saved articles are kept.',{exact:true}).waitFor();
 await page.getByText('36 articles',{exact:true}).waitFor();
 assert.equal((await query({q:'Architecture'})).total,0);assert.equal((await query({q:'Fixture article 35'})).total,1);
 // Unfiled excludes saved articles with membership, including those in a book collection.
 await page.getByLabel('Collection',{exact:true}).selectOption('unfiled');await page.getByText('34 articles',{exact:true}).waitFor();
 delay();await page.getByRole('searchbox',{name:'Search'}).fill('Fixture');
 await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));
 await page.getByText('Private session ended. Sign in again',{exact:false}).waitFor();
 await new Promise(r=>setTimeout(r,800));assert.equal(await page.locator('main li').count(),0);assert.equal(await page.getByRole('searchbox').count(),0);
 assert.equal(writes.length,5);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);await ctx.close();
 console.log('Saved articles: phone/tablet/laptop, real private API, pagination, search, create/rename/membership/delete and sign-out passed.');
}finally{await browser.close();}
