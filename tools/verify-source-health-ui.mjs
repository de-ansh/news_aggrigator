// Loopback-only fixture: exercises the actual Sources page without contacting publishers.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_HEALTH_PLAYWRIGHT||'playwright');
const origin=process.env.READER_HEALTH_ORIGIN||'http://127.0.0.1:43245';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_HEALTH_CHROMIUM||undefined,args:['--disable-background-networking']});
const before=ms=>new Date(Date.now()-ms).toISOString();
const source=(id,title,extra={})=>({id,title,type:'rss',feedUrl:`https://publisher${id}.example/rss?token=fixture-private-value`,section:'Engineering',createdAt:before(86400000),lastFetchedAt:before(300000),lastAttemptAt:before(300000),lastFetchOutcome:'success',lastAddedCount:0,refreshing:false,refreshBusy:false,retryAfterMs:0,...extra});
const shot=process.env.READER_HEALTH_SCREENSHOTS;if(shot)await mkdir(shot,{recursive:true});
try{
 for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[1440,'light']]){
  const ctx=await browser.newContext({viewport:{width,height:880},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(),external=[],errors=[],posts=[];
  let reads=0,active=false,remaining=0;
  const sources=[source(1,'Healthy systems blog',{lastAddedCount:4}),source(2,'Failing AI newsletter',{lastFetchOutcome:'failure',lastFetchFailure:'Publisher rate limited the request (HTTP 429).',lastFetchedAt:before(86400000),lastAddedCount:0}),source(3,'Stale infrastructure journal',{lastFetchedAt:before(4*3600000),lastAttemptAt:before(4*3600000)}),source(4,'New database feed',{lastFetchedAt:null,lastAttemptAt:null,lastFetchOutcome:null,lastAddedCount:null}),source(5,'Imported reading',{type:'manual',lastFetchedAt:null,lastAttemptAt:null,lastFetchOutcome:null,section:''}),source(6,'Interrupted blog',{lastFetchOutcome:'running',lastAddedCount:null})];
  const mutes=[{id:1,kind:'source',value:'3'}];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url()),method=route.request().method(),path=u.pathname;
   if(u.origin!==origin){external.push(u.origin);return route.abort();}
   if(!path.startsWith('/api/'))return route.continue();
   let data=[],status=200;
   if(path==='/api/me')data={email:'fixture@example.test',isAdmin:true};
   else if(path==='/api/sources'&&method==='GET'){
     reads++;
     if(active&&remaining--<=0){active=false;const s=sources[1];s.lastFetchOutcome='success';s.lastFetchFailure=null;s.lastFetchedAt=before(0);s.lastAttemptAt=before(0);s.lastAddedCount=2;s.retryAfterMs=60000;}
     data=sources.map(s=>({...s,refreshBusy:active,refreshing:active&&s.id===2}));
   }else if(path==='/api/sources/2/refresh'&&method==='POST'){
     posts.push({method,path,body:route.request().postDataJSON()});active=true;remaining=1;status=202;data={accepted:true};
   }else if(path==='/api/sources/2/section'&&method==='PATCH'){
     const {section}=route.request().postDataJSON();sources[1].section=section;data={section};
   }else if(path==='/api/mutes'&&method==='GET')data=mutes;
   else if(path==='/api/mutes'&&method==='POST'){const body=route.request().postDataJSON();const m={id:mutes.length+1,...body};mutes.push(m);data=m;}
   else if(path==='/api/sources/find'&&method==='POST')data={title:'Fixture new source',feed_url:'https://new.example/rss',type:'rss'};
   else if(path==='/api/sources'&&method==='POST'){const body=route.request().postDataJSON();sources.push(source(7,body.title,{feedUrl:body.feed_url,lastFetchedAt:null,lastAttemptAt:null,lastFetchOutcome:null,lastAddedCount:null}));data={success:true};}
   else if(path==='/api/sources/opml'&&method==='POST'){sources.push(source(8,'Fixture OPML source'));data={added:1,skipped:0};}
   return route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(origin+'/sources');await page.getByRole('heading',{name:'Subscriptions',exact:true}).waitFor();
  const row=name=>page.getByRole('article',{name,exact:true});
  await row('Healthy systems blog').waitFor();
  assert.equal(await page.getByRole('article').count(),6);
  assert.ok(!(await page.locator('main').innerText()).includes('fixture-private-value'));
  assert.equal(await row('Imported reading').getByRole('button',{name:/Check/}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(shot){await page.addStyleTag({content:'nextjs-portal{display:none!important}'});await page.screenshot({path:`${shot}/sources-${width}-${theme}.png`,fullPage:true});}
  await page.getByRole('button',{name:/Needs attention/}).click();assert.equal(await page.getByRole('article').count(),3);
  await row('Failing AI newsletter').getByText('Publisher rate limited the request (HTTP 429).').waitFor();
  await row('Interrupted blog').getByText('Interrupted',{exact:true}).waitFor();
  await page.getByRole('button',{name:/All sources/}).click();
  const search=page.getByRole('searchbox',{name:'Search sources'});await search.fill('database');assert.equal(await page.getByRole('article').count(),1);await search.fill('');
  await page.getByRole('button',{name:/Muted 1/}).click();assert.equal(await page.getByRole('article').count(),1);await page.getByRole('button',{name:/All sources/}).click();
  const oldReads=reads;await page.getByRole('button',{name:'Refresh status'}).click();await page.waitForFunction(()=>!document.querySelector('[role="alert"]'));assert.deepEqual(posts,[]);assert.ok(reads>=oldReads);
  await row('Failing AI newsletter').getByRole('button',{name:'Check Failing AI newsletter'}).click();
  await row('Failing AI newsletter').getByText('Checking',{exact:true}).waitFor();
  assert.equal(await row('Healthy systems blog').getByRole('button',{name:'Check Healthy systems blog'}).isDisabled(),true);
  await row('Failing AI newsletter').getByText('2 new entries',{exact:true}).waitFor({timeout:15000});
  await page.getByText('Failing AI newsletter: check succeeded. New entries saved: 2.',{exact:true}).waitFor();
  assert.equal((await row('Failing AI newsletter').getByRole('button',{name:'Check Failing AI newsletter'}).innerText()).startsWith('Wait'),true);
  assert.deepEqual(posts,[{method:'POST',path:'/api/sources/2/refresh',body:{}}]);
  const manage=row('Failing AI newsletter').getByLabel('Manage Failing AI newsletter');await manage.click();
  const panel=row('Failing AI newsletter').getByLabel('Section',{exact:true});
  assert.equal(await panel.evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;}),true,'manage popup clipped');
  await panel.fill('AI & ML');await row('Failing AI newsletter').getByRole('button',{name:'Save',exact:true}).click();
  await page.getByRole('region',{name:'AI & ML'}).getByRole('article',{name:'Failing AI newsletter'}).waitFor();
  await row('Failing AI newsletter').getByLabel('Manage Failing AI newsletter').click();await row('Failing AI newsletter').getByRole('button',{name:'Mute source'}).click();await row('Failing AI newsletter').getByText('Muted',{exact:true}).waitFor();
  await page.getByText('Add source or import subscriptions',{exact:true}).click();
  await page.getByLabel('Website or feed address').fill('new.example');await page.getByRole('button',{name:'Add source',exact:true}).click();await row('Fixture new source').waitFor();
  await page.locator('input[type=file]').setInputFiles({name:'fixture.opml',mimeType:'text/xml',buffer:Buffer.from('<opml><body/></opml>')});await row('Fixture OPML source').waitFor();
  await page.getByText('Muted words (0)',{exact:true}).click();await page.getByRole('textbox',{name:'Word to mute'}).fill('fixture word');await page.getByRole('button',{name:'Mute',exact:true}).click();await page.getByRole('button',{name:'Unmute fixture word'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));await page.getByText('Sign in as the owner to manage sources.').waitFor();assert.equal(await page.getByRole('article').count(),0);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  await ctx.close();console.log(width,theme,'health, filter, one-source retry, cooldown, management and sign-out passed');
 }
}finally{await browser.close();}
