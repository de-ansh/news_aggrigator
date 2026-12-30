// Synthetic loopback browser tests. No real Drive files, credentials, notes, or external requests.
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_SHELVES_PLAYWRIGHT||'playwright');
const origin=process.env.READER_SHELVES_ORIGIN||'http://127.0.0.1:43243';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({executablePath:process.env.READER_SHELVES_CHROMIUM||undefined,headless:true,args:['--disable-background-networking']});
const date='2026-12-29T00:00:00Z';
const books=[
 {id:1,driveFileId:'fake-book-a',title:'Designing Reliable Systems.epub',author:'Fictional Author',mimeType:'application/epub+zip',addedAt:date,progress:{position:'chapter 3',percent:.42,finished:false,updatedAt:date}},
 {id:2,driveFileId:'fake-book-b',title:'Database Transactions.pdf',author:'Demo Writer',mimeType:'application/pdf',addedAt:date,progress:null},
 {id:3,driveFileId:'fake-book-c',title:'Practical Interfaces.epub',author:'Example Editor',mimeType:'application/epub+zip',addedAt:date,progress:{position:'chapter 9',percent:1,finished:true,updatedAt:date}},
 {id:4,driveFileId:'fake-book-d',title:'A Very Long Fictional Book About Indexing, Data Structures, and Distributed Systems.pdf',author:'Demo Writer',mimeType:'application/pdf',addedAt:date,progress:null},
];
const item=(key,kind,title,note='',excerpt='',position='')=>({key,kind,id:kind==='article'?5:2,title,source:'Fictional source',type:key[0]==='n'?'note':key[0]==='b'?'book':key[0]==='s'?'saved article':'highlight',excerpt,note,position,tags:kind==='book'?['Engineering']:[],date});
const highlight=item('a1','article','Fictional article about checkpoints','A private fictional note about reliable retries.','Save a checkpoint before accepting the next batch.','25-60');
const notes=[highlight,item('n1','article','Another fictional architecture article','A different synthetic note.')];
const byCategory={highlights:[highlight],notes,books:[item('b2','book','Database Transactions.pdf')],articles:[item('s5','article','A saved fictional system design article')]};
const screenshots=process.env.READER_SHELVES_SCREENSHOTS;if(screenshots)await mkdir(screenshots,{recursive:true});
try{
 for(const [width,theme] of [[320,'light'],[390,'light'],[768,'light'],[1440,'light'],[390,'dark'],[1440,'dark']]){
  const ctx=await browser.newContext({viewport:{width,height:900},colorScheme:theme,serviceWorkers:'block',acceptDownloads:true,reducedMotion:'reduce'});
  const page=await ctx.newPage(),outside=[],errors=[],requests=[];let deletionFails=true,partialFail=false;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin){outside.push(u.origin);return r.abort();}
   if(!u.pathname.startsWith('/api/'))return r.continue();let data=[],status=200;
   if(u.pathname==='/api/me')data={email:'fictional@example.test',isAdmin:true};
   else if(u.pathname==='/api/books')data=books;
   else if(u.pathname==='/api/collections')data=[{id:1,name:'Engineering',bookIds:[1,2]}];
   else if(u.pathname==='/api/collections/1'&&r.request().method()==='DELETE'){status=deletionFails?500:200;data={error:'Fixture failed'};}
   else if(u.pathname==='/api/drive/status')data={configured:true,connected:false};
   else if(u.pathname==='/api/vault/review')data={items:[highlight]};
   else if(u.pathname==='/api/vault/search'){const body=r.request().postDataJSON();requests.push(body);if(partialFail&&body.kind==='notes'){status=503;data={error:'fixture unavailable'};}else data={items:byCategory[body.kind]||[],hasMore:false,page:Number(body.page)};}
   return r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(origin+'/library');await page.getByRole('heading',{name:'Library',exact:true}).waitFor();
  const statuses=page.getByRole('group',{name:'Reading status'});await statuses.waitFor();
  const search=page.getByRole('searchbox',{name:'Search your books by title or author'});
  assert.equal(await statuses.getByRole('button',{name:'All books 4'}).isVisible(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(screenshots&&width===1440&&theme==='light'){await page.addStyleTag({content:'nextjs-portal{display:none!important}'});await page.screenshot({path:screenshots+'/library-covers-desktop.png'});}
  await page.getByRole('button',{name:'List view'}).click();await page.reload();await statuses.waitFor();assert.equal(await page.getByRole('button',{name:'List view'}).getAttribute('aria-pressed'),'true');
  await statuses.getByRole('button',{name:'Finished 1'}).click();
  assert.equal(await page.getByRole('link',{name:'Practical Interfaces',exact:true}).isVisible(),true);
  assert.equal(await page.getByRole('link',{name:'Database Transactions',exact:true}).isVisible(),false);
  await statuses.getByRole('button',{name:'All books 4'}).click();
  await search.fill('Demo Writer');assert.equal(await page.getByRole('heading',{name:/Search results/}).isVisible(),true);
  assert.equal(await page.getByRole('link',{name:'Database Transactions',exact:true}).isVisible(),true);
  assert.equal(await page.getByRole('link',{name:'Practical Interfaces',exact:true}).isVisible(),false);
  const menu=page.getByRole('button',{name:'More for Database Transactions',exact:true});await menu.click();const actions=page.getByRole('group',{name:'Actions for Database Transactions'});await actions.waitFor();
  assert.equal(await actions.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1;}),true);await page.keyboard.press('Escape');await actions.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  // Offline-only book status: Cache Storage receives a fictional local copy, no Drive network.
  await page.evaluate(async()=>{const c=await caches.open('reader-books-v1');await c.put('/offline-book/fake-book-b',new Response('fictional bytes'));});
  await page.reload();await statuses.getByRole('button',{name:'Offline 1'}).waitFor();await statuses.getByRole('button',{name:'Offline 1'}).click();assert.equal(await page.getByRole('link',{name:'Database Transactions',exact:true}).isVisible(),true);
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  if(!await page.getByLabel('Collection',{exact:true}).isVisible())await page.getByRole('button',{name:/Format, collection & sort/}).click();await page.getByLabel('Collection',{exact:true}).selectOption('1');assert.equal(await statuses.getByRole('button',{name:'All books 2'}).isVisible(),true);
  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Delete',exact:true}).click();await page.getByRole('alert').getByText('Could not delete the collection.').waitFor();assert.equal(await page.getByLabel('Collection',{exact:true}).inputValue(),'1');await page.getByRole('button',{name:'Dismiss library error'}).click();
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  const filtersToggle=page.getByRole('button',{name:/Format, collection & sort/});if(await filtersToggle.isVisible()&&await filtersToggle.getAttribute('aria-expanded')==='true')await filtersToggle.click();
  if(screenshots&&width===390&&theme==='light'){await page.addStyleTag({content:'nextjs-portal{display:none!important}'});await page.screenshot({path:screenshots+'/library-list-mobile.png'});}
  await page.getByRole('link',{name:'Knowledge Vault',exact:true}).last().click();await page.waitForURL(origin+'/vault');await page.getByRole('heading',{name:'Knowledge Vault',exact:true}).waitFor();
  const vaultSearch=page.getByRole('searchbox',{name:'Search everything in your vault'});
  await page.getByRole('heading',{name:'Highlights',exact:true}).waitFor();await page.getByRole('link',{name:'Open article: Fictional article about checkpoints',exact:true}).waitFor();
  await vaultSearch.fill('fictional');const searchButton=page.getByRole('button',{name:'Search',exact:true});await searchButton.hover();assert.notEqual(await searchButton.evaluate(e=>getComputedStyle(e).color),await searchButton.evaluate(e=>getComputedStyle(e).backgroundColor),'search button remains readable on hover');await searchButton.click();
  const results=page.getByRole('region',{name:'Vault results'});await results.getByRole('heading',{name:'Search results',exact:true}).waitFor();
  await results.getByRole('link',{name:'Open book: Database Transactions.pdf',exact:true}).waitFor();
  assert.equal(await results.getByRole('link',{name:'Open article: Fictional article about checkpoints',exact:true}).count(),1,'duplicate note/highlight collapsed');
  assert.equal(await results.getByRole('link',{name:'Open article: Another fictional architecture article',exact:true}).isVisible(),true);
  assert.ok(['highlights','notes','books','articles'].every(k=>requests.some(x=>x.kind===k&&x.q==='fictional')));
  const overflow=await page.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,cls:typeof e.className==='string'?e.className:'',right:e.getBoundingClientRect().right,left:e.getBoundingClientRect().left})).filter(x=>x.right>innerWidth+1||x.left< -1).slice(0,15));if(overflow.length)console.log('vault overflow',width,overflow);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(screenshots&&width===1440&&theme==='light'){await page.addStyleTag({content:'nextjs-portal{display:none!important}'});await page.screenshot({path:screenshots+'/vault-search-desktop.png'});}
  const download=page.waitForEvent('download');await results.getByRole('button',{name:'Export shown · Markdown'}).click();const file=await download;assert.equal(file.suggestedFilename(),'clean-reader-vault.md');
  const markdown=await readFile(await file.path(),'utf8');assert.ok(markdown.includes('Database Transactions\\.pdf')&&markdown.includes('Fictional article about checkpoints'));
  partialFail=true;await vaultSearch.fill('checkpoint');await page.getByRole('button',{name:'Search',exact:true}).click();await results.getByText("Couldn't search this category.",{exact:false}).waitFor();assert.equal(await results.getByRole('link',{name:'Open book: Database Transactions.pdf'}).isVisible(),true);
  partialFail=false;await results.getByRole('button',{name:'Retry',exact:true}).click();await results.getByRole('link',{name:'Open article: Another fictional architecture article'}).waitFor();
  const categories=page.getByRole('group',{name:'Vault categories'});await categories.getByRole('button',{name:'Notes',exact:true}).click();await results.getByRole('link',{name:'Open article: Another fictional architecture article'}).waitFor();
  await page.getByRole('button',{name:'Clear',exact:true}).click();await page.getByRole('heading',{name:'Highlights',exact:true}).waitFor();
  if(screenshots&&width===390&&theme==='light'){await page.addStyleTag({content:'nextjs-portal{display:none!important}'});await page.screenshot({path:screenshots+'/vault-mobile.png'});}
  await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));await page.waitForTimeout(200);assert.equal(await results.getByRole('link',{name:'Open article: Fictional article about checkpoints'}).isVisible(),false);assert.equal(await results.getByRole('button',{name:'Export shown · Markdown'}).isDisabled(),true);
  if(width===390&&theme==='light'){await page.goto(origin+'/library');await page.getByRole('link',{name:'Designing Reliable Systems',exact:true}).waitFor();await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));await page.getByRole('link',{name:'Designing Reliable Systems',exact:true}).waitFor({state:'hidden'});assert.equal(await page.getByRole('group',{name:'Reading status'}).isVisible(),false);}
  assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);await ctx.close();console.log(width,theme,'shelves, search/filter/layout, bounded menu, collection failure, cross-category vault, export, partial results and clear passed');
 }
}finally{await browser.close();}
