// Fictional data only; no external network or private account. The real readers render local PDF/EPUB bytes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_VISIT_PLAYWRIGHT||'playwright');
const origin=process.env.READER_VISIT_ORIGIN||'http://127.0.0.1:43244';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const folder=process.env.READER_VISIT_FIXTURES;
assert.ok(folder,'Set READER_VISIT_FIXTURES to the fictional fixture directory');
const pdf=(await readFile(folder+'/fixture.pdf')).toString('base64'),epub=(await readFile(folder+'/fixture.epub')).toString('base64');
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_VISIT_CHROMIUM||undefined,args:['--disable-background-networking']});
const quote='The queue preserves ordering across retries.';
const paragraphs=Array.from({length:55},(_,i)=>i===45?quote:`Fictional paragraph ${i+1}. Reliable services keep checkpoints, handle retries and preserve user choices. This is synthetic text used to verify reading across screen sizes.`);
const html=paragraphs.map(p=>'<p>'+p+'</p>').join('');
const article={id:1,source_id:1,guid:'fixture',title:'Fictional article',source_title:'Fictional engineering',canonical_url:'https://example.test/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:'Fictional author',word_count:1600,is_read:0,is_starred:0,clean_html:html,plain_text:paragraphs.join('\n'),from_feed:false,has_media:false,media_links:[]};
const at=paragraphs.slice(0,45).join('').length;
const mark=(id,position,excerpt=quote,kind='highlight')=>({id,kind,position,excerpt,note:'Fixture note',color:'yellow',createdAt:'2026-12-30T00:00:00Z'});
const marks=[mark(17,`${at}-${at+quote.length}`),mark(18,'0-5'),mark(19,'0-5','The changed text is no longer in this article.')];
const pdfMarks=[mark(21,`3:0-${quote.length}`),mark(22,'3','Page 3','bookmark'),mark(23,'3:0-5','The changed text is not in this book.')];
const epubMarks=[mark(31,`epubcfi(/6/4!/4/2,/1:0,/1:${quote.length})`),mark(32,'epubcfi(/6/4!/4/2,/1:0,/1:5)','Wrong text')];
const now='2026-12-30T00:00:00Z';
const books=[{id:2,driveFileId:'fixture-pdf',title:'Fictional PDF',author:'',mimeType:'application/pdf',addedAt:now,progress:{position:'1',percent:.333,finished:false,updatedAt:now}},{id:3,driveFileId:'fixture-epub',title:'Fictional EPUB',author:'',mimeType:'application/epub+zip',addedAt:now,progress:{position:'epubcfi(/6/2!/4/2/1:0)',percent:.1,finished:false,updatedAt:now}}];
const item={key:'a17',id:1,kind:'article',type:'highlight',title:article.title,source:article.source_title,excerpt:quote,note:'Fixture note',position:marks[0].position,tags:[],date:now};
try{
 for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[1440,'light']]){
  const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage();const external=[],errors=[],writes=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async r=>{
   const url=new URL(r.request().url());
   if(url.protocol==='blob:'||url.protocol==='data:')return r.continue();
   if(url.origin!==origin){external.push(url.origin);return r.abort();}
   if(!url.pathname.startsWith('/api/'))return r.continue();
   const path=url.pathname,method=r.request().method();
   if((path.endsWith('/progress')&&method!=='GET')||path.endsWith('/read'))writes.push([path,method]);
   let data=path==='/api/articles/1'?article:path==='/api/me'?{email:'fictional@example.test',isAdmin:true}:path==='/api/explain/status'?{enabled:false,simpler:false}:path==='/api/reading/audio/voices'?{neural:false}:path==='/api/articles/1/marks'?marks:path==='/api/books/2/marks'?pdfMarks:path==='/api/books/3/marks'?epubMarks:path==='/api/books'?books:path==='/api/articles/1/progress'?{scope:'a'.repeat(64),progress:{fraction:.15,anchor:null,contentHash:null,revision:1,updatedAt:now}}:path==='/api/vault/search'?{items:[item],hasMore:false,page:1}:path==='/api/vault/review'?{items:[item]}:[];
   return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(origin+'/vault');
  const link=page.getByRole('link',{name:article.title,exact:true}).first();
  await link.waitFor();assert.equal(await link.getAttribute('href'),'/article/1#mark-17');await link.click();
  const banner=page.getByRole('complementary',{name:'Saved passage visit'});
  await banner.getByText('Revisiting a saved passage',{exact:true}).waitFor({timeout:20000});
  assert.equal(await page.evaluate(()=>{const p=[...document.querySelectorAll('article p')].find(p=>p.textContent==='The queue preserves ordering across retries.');const r=p.getBoundingClientRect();return r.top>120&&r.bottom<innerHeight;}),true,'exact article passage should be visible');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'overflow');
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));await page.waitForTimeout(2200);
  assert.deepEqual(writes,[]);assert.equal(await page.evaluate(()=>localStorage.getItem('reader.article.positions')),null);
  await page.goto(origin+'/article/1#mark-18');await banner.getByText('Revisiting a saved passage',{exact:true}).waitFor();
  await page.goto(origin+'/article/1#mark-19');await banner.getByText('The source has changed',{exact:false}).waitFor();
  await page.goto(origin+'/article/1#mark-999');await banner.getByText('This saved passage is no longer available.',{exact:true}).waitFor();
  // Reopen a valid highlight, then resume an unchanged server cursor.
  await page.goto(origin+'/article/1#mark-17');await banner.getByText('Revisiting a saved passage',{exact:true}).waitFor();
  await banner.getByRole('button',{name:'Resume reading'}).click();await page.waitForURL(origin+'/article/1');await banner.waitFor({state:'hidden'});
  await page.getByText('Continued where you left off',{exact:false}).waitFor();assert.deepEqual(writes,[]);
  // Cache only fictional book bytes for real renderer entry points, not Google Drive credentials.
  await page.evaluate(async({pdf,epub})=>{
   const cache=await caches.open('reader-books-v1');
   for(const [id,base] of [['fixture-pdf',pdf],['fixture-epub',epub]])await cache.put('/offline-book/'+id,new Response(Uint8Array.from(atob(base),s=>s.charCodeAt(0))));
  },{pdf,epub});
  await page.goto(origin+'/book/2#mark-21');await banner.getByText('Revisiting a saved passage',{exact:true}).waitFor({timeout:30000});
  assert.equal(await page.locator('[data-page="3"] .textLayer').innerText(),quote);
  await page.waitForTimeout(2300);assert.deepEqual(writes,[]);assert.equal(await page.evaluate(()=>localStorage.getItem('reader.pendingProgress.2')),null);
  await page.goto(origin+'/book/2#mark-22');await banner.getByText('Revisiting a saved passage',{exact:true}).waitFor();
  await page.goto(origin+'/book/2#mark-23');await banner.getByText('The source has changed',{exact:false}).waitFor();
  await banner.getByRole('button',{name:'Resume reading'}).click();await page.waitForURL(origin+'/book/2');await page.locator('[data-page="1"] .textLayer').waitFor();assert.deepEqual(writes,[]);
  await page.goto(origin+'/book/3#mark-31');await banner.getByText('Revisiting a saved passage',{exact:true}).waitFor({timeout:30000});
  await page.waitForTimeout(2300);assert.deepEqual(writes,[]);assert.equal(await page.evaluate(()=>localStorage.getItem('reader.pendingProgress.3')),null);
  await page.goto(origin+'/book/3#mark-32');await banner.getByText('The source has changed',{exact:false}).waitFor();
  await banner.getByRole('button',{name:'Resume reading'}).click();await page.waitForURL(origin+'/book/3');await page.frameLocator('iframe').first().getByText('First page is the saved reading position.').waitFor();
  assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  await ctx.close();console.log(width,theme,'Vault links, exact/shifted/missing article, resume, real PDF and EPUB, no progress writes or external requests passed');
 }
}finally{await browser.close();}
