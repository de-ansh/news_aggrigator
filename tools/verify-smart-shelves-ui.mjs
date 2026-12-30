// Synthetic browser verification only: no real data, external requests, or writes to production.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_SMART_SHELVES_PLAYWRIGHT||'playwright');
const origin=process.env.READER_SMART_SHELVES_ORIGIN||'http://127.0.0.1:43261';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({executablePath:process.env.READER_SMART_SHELVES_CHROMIUM||undefined,headless:true,args:['--disable-background-networking']});
const shots=process.env.READER_SMART_SHELVES_SCREENSHOTS;
if(shots)await mkdir(shots,{recursive:true});
const options=[[320,'light'],[390,'light'],[768,'light'],[1024,'light'],[1440,'light'],[390,'dark'],[1440,'dark']];
const short={id:10,kind:'article',title:'Fictional quick article',source:'Synthetic feed',wordCount:800};
const deep={id:11,kind:'article',title:'Fictional AI deep dive with a long title about distributed language-model evaluation pipelines',source:'Synthetic engineering feed',wordCount:3600};
const highlight={id:12,kind:'article',title:'Fictional highlighted article',source:'Imported item',wordCount:500,highlightCount:2};
const book={id:13,kind:'book',title:'Fictional unfinished book.pdf',source:'Example Writer',percent:42};
try{
 for(const [width, theme] of options){
   const ctx=await browser.newContext({viewport:{width,height:900},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
   const page=await ctx.newPage(),errors=[],outside=[],writes=[];
   let owner='fictional@example.test',fail=false;
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async route=>{
     const url=new URL(route.request().url());
     if(url.origin!==origin){outside.push(url.origin);return route.abort();}
     if(!url.pathname.startsWith('/api/'))return route.continue();
     let data=[],status=200;
     if(url.pathname==='/api/me')data={email:owner,isAdmin:true};
     else if(url.pathname==='/api/smart-shelves'){
       assert.equal(route.request().method(),'GET');
       const view=url.searchParams.get('view');
       if(fail){status=503;data={error:'Synthetic failure'};}
       else if(owner==='other@example.test')data={items:[{...short,id:100,title:'Different synthetic account'}],next:null};
       else if(view==='quick-reads')data=url.searchParams.get('before')?{items:[{...short,id:9,title:'Older quick article'}],next:null}:{items:[short],next:10};
       else data={items:[view==='unfinished-books'?book:view==='ai-deep-dives'?deep:highlight],next:null};
     }
     else if(url.pathname==='/api/listen-queue')data={items:[],revision:1,articleIds:[]};
     else if(url.pathname==='/api/reading-history')data={items:[],hasMore:false};
     else if(url.pathname==='/api/reading-progress'||url.pathname==='/api/articles/progress')data=[];
     if(route.request().method()!=='GET'&&!url.pathname.includes('history'))writes.push(url.pathname);
     return route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
   });
   await page.goto(origin+'/reading/shelves#ai-deep-dives');
   await page.getByRole('link',{name:deep.title,exact:true}).waitFor();
   const choose=async(view,name)=>{if(await page.getByRole('combobox',{name:'Choose smart shelf'}).isVisible())await page.getByRole('combobox',{name:'Choose smart shelf'}).selectOption(view);else await page.getByRole('button',{name}).click();};
   if(width<760)assert.equal(await page.getByRole('combobox',{name:'Choose smart shelf'}).inputValue(),'ai-deep-dives');else assert.equal(await page.getByRole('button',{name:/AI deep dives Unread/}).getAttribute('aria-pressed'),'true');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'no overflow');
   if(shots&&[390,1440].includes(width))await page.screenshot({path:shots+'/smart-shelves-'+width+'-'+theme+'.png',fullPage:true});
   const pins=page.getByRole('button',{name:'Unpin AI deep dives',exact:true});
   await pins.click();
   await page.getByRole('button',{name:'Pin AI deep dives',exact:true}).waitFor();
   await page.reload();
   await page.getByRole('link',{name:deep.title,exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Pin AI deep dives',exact:true}).getAttribute('aria-pressed'),'false');
   await choose('quick-reads',/Quick reads Unread/);
   await page.getByRole('link',{name:short.title,exact:true}).waitFor();
   await page.getByRole('button',{name:'Load more',exact:true}).click();
   await page.getByRole('link',{name:'Older quick article',exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Load more',exact:true}).count(),0);
   await choose('unfinished-books',/Unfinished books Started/);
   await page.getByRole('link',{name:'Fictional unfinished book',exact:true}).waitFor();
   assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'),'42');
   await choose('highlighted-articles',/Highlighted articles Articles/);
   await page.getByText('Imported item · 3 min · 2 highlights',{exact:true}).waitFor();
   fail=true;
   await page.getByRole('button',{name:'Refresh',exact:true}).click();
   await page.getByRole('alert').getByText(/Could not load this shelf/).waitFor();
   fail=false;
   await page.getByRole('button',{name:'Retry',exact:true}).click();
   await page.getByRole('link',{name:highlight.title,exact:true}).waitFor();
   if(width===390&&theme==='light'){
     await page.goto(origin+'/reading');
     await page.getByRole('heading',{name:'Smart shelves',exact:true}).waitFor();
     const section=page.getByRole('region',{name:'Smart shelves'});
     await section.getByRole('link',{name:/Quick reads/}).waitFor();
     assert.equal(await section.getByRole('link',{name:/AI deep dives/}).count(),0);
     await section.getByRole('link',{name:/Quick reads/}).click();
     await page.getByRole('link',{name:short.title,exact:true}).waitFor();
     owner='other@example.test';await page.reload();
     await page.getByRole('link',{name:'Different synthetic account',exact:true}).waitFor();
     assert.equal(await page.getByRole('link',{name:short.title,exact:true}).count(),0);
     await choose('ai-deep-dives',/AI deep dives Unread/);
     assert.equal(await page.getByRole('button',{name:'Unpin AI deep dives',exact:true}).getAttribute('aria-pressed'),'true');
     await page.getByRole('link',{name:'Different synthetic account',exact:true}).waitFor();
     // A sign-out broadcast aborts outstanding work and hides the visible private list.
     await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));
     await page.getByRole('link',{name:'Different synthetic account',exact:true}).waitFor({state:'detached'});
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS',width,theme,'pin persistence, URL selection, paging, all views, retry, no overflow or network egress');
   await ctx.close();
 }
}finally{await browser.close();}
