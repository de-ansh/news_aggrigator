// Actual PDF.js worker / book page, entirely fictional PDF data and a local-only network.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_REFLOW_PLAYWRIGHT||'playwright');
const origin=process.env.READER_REFLOW_ORIGIN||'http://127.0.0.1:43377';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const shot=process.env.READER_REFLOW_SCREENSHOTS;if(shot)await mkdir(shot,{recursive:true});

const escape=text=>text.replace(/[\\()]/g,'\\$&');
const draw=(x,y,text,size=12)=>`BT /F1 ${size} Tf ${x} ${y} Td (${escape(text)}) Tj ET`;
const p1='First page: fictional reading material.';
const p2='The second page preserves the author text.';
const literal='<script>alert(1)</script> is printed text, not script.';
const paragraphs=[
 draw(40,700,p1)+'\n'+draw(40,684,'The wrapped line belongs to the paragraph.')+'\n'+draw(40,642,literal),
 draw(40,700,p2)+'\n'+draw(40,660,'A second paragraph continues the discussion.')+'\n'+Array.from({length:20},(_,i)=>draw(40,620-i*28,'Fictional paragraph '+(i+3)+' provides ample text to test comfortable scrolling.')).join('\n'),
 '0.1 0.1 0.1 rg 40 40 80 80 re f', // image/drawing only, no text
 [draw(40,700,'Left column first.'),draw(40,680,'Left column second.'),draw(320,700,'Right column first.'),draw(320,680,'Right column second.')].join('\n'),
];
const objects=['<< /Type /Catalog /Pages 2 0 R /Outlines 12 0 R /OpenAction << /S /JavaScript /JS (app.alert\\(\\\"fictional\\\"\\)) >> >>',
  '<< /Type /Pages /Count 4 /Kids [3 0 R 5 0 R 7 0 R 9 0 R] >>'];
for(let i=0;i<paragraphs.length;i++){
 const stream=paragraphs[i];
 objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 11 0 R >> >> /Contents ${4+i*2} 0 R >>`);
 objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
}
objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
objects.push('<< /Type /Outlines /First 13 0 R /Last 13 0 R /Count 1 >>','<< /Title (First chapter) /Parent 12 0 R /Dest [3 0 R /Fit] >>');
let data='%PDF-1.4\n',offsets=[0];
for(let i=0;i<objects.length;i++){
 offsets.push(Buffer.byteLength(data));data+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;
}
const xref=Buffer.byteLength(data);
data+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n`+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
data+=`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
const bytes=Buffer.from(data).toString('base64');
const now='2026-12-30T00:00:00Z';
const book={id:2,driveFileId:'fictional-reflow-pdf',title:'Fictional PDF',author:'',mimeType:'application/pdf',addedAt:now,progress:{position:'1',percent:.25,finished:false,updatedAt:now}};
const mark={id:21,kind:'highlight',position:'2:0-39',excerpt:p2,note:'Fictional note',color:'yellow',createdAt:now};
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_REFLOW_CHROMIUM||undefined,args:['--disable-background-networking']});
try {
 for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[1440,'light']]){
  const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(), external=[],errors=[],dialogs=[],writes=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{dialogs.push(d.message());void d.dismiss();});
  await page.route('**/*',async r=>{
   const url=new URL(r.request().url()); if(url.protocol==='blob:'||url.protocol==='data:')return r.continue();
   if(url.origin!==origin){external.push(url.origin);return r.abort();}
   if(!url.pathname.startsWith('/api/'))return r.continue();
   const path=url.pathname,method=r.request().method();
   if(method!=='GET')writes.push({path,method,body:r.request().postDataJSON()});
   const body=path==='/api/me'?{email:'fictional@example.test',isAdmin:true}:path==='/api/books'?[book]:path==='/api/books/2/marks'?[mark]:path.endsWith('/progress')?{ok:true}:path==='/api/reading/audio/voices'?{neural:false}:[];
   return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  });
  // Cache the original fictional document exactly as the existing private offline reader does.
  await page.goto(origin+'/library');
  await page.evaluate(async bytes=>{const cache=await caches.open('reader-books-v1');await cache.put('/offline-book/fictional-reflow-pdf',new Response(Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))));},bytes);
  await page.goto(origin+'/book/2');
  const canvas=page.locator('[data-page="1"] canvas');await canvas.waitFor({timeout:30000});
  const outline=page.getByRole('navigation',{name:'Contents',exact:true});
  if(width<1000){await page.getByRole('button',{name:'Contents',exact:true}).click();}
  await outline.getByRole('button',{name:'First chapter',exact:true}).waitFor();
  const box=await outline.boundingBox();assert.ok(box.x>0&&box.x+box.width>=width-2,'PDF outline must be on right');
  if(shot)await page.screenshot({path:shot+'/pdf-contents-right-'+width+'.png'});
  await page.getByRole('button',{name:width<1000?'Close contents':'Hide contents',exact:true}).click();
  const openText=page.getByRole('button',{name:'Open text reading view'});
  await openText.click();
  const region=page.getByRole('region',{name:'Reflowed page text'});
  await region.getByText(literal,{exact:true}).waitFor();
  assert.equal(await region.locator('script,img').count(),0,'printed code is text, not DOM markup');
  assert.deepEqual(await region.locator('article p').allTextContents(),[p1+' The wrapped line belongs to the paragraph.',literal]);
  assert.equal(await canvas.count(),0,'text mode releases canvas drawings');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  const font=await region.locator('article').evaluate(el=>getComputedStyle(el).fontSize);
  await page.getByRole('button',{name:'Increase text size'}).click();
  assert.ok(parseFloat(await region.locator('article').evaluate(el=>getComputedStyle(el).fontSize))>parseFloat(font));
  const wider=page.getByRole('button',{name:'Wider',exact:true});await wider.click();
  assert.equal(await page.getByRole('button',{name:'Narrower',exact:true}).getAttribute('aria-pressed'),'true');
  if(shot)await page.screenshot({path:shot+`/pdf-reflow-${width}.png`});
  // Display-only changes don't write cursor or marks.
  await page.waitForTimeout(2100);assert.deepEqual(writes,[]);
  await page.getByRole('button',{name:'Next page →'}).click();await region.getByText(p2,{exact:true}).waitFor();
  // PageDown should scroll text, not turn a PDF page.
  await region.focus();await page.keyboard.press('PageDown');
  await page.waitForFunction(()=>document.querySelector('[aria-label="Reflowed page text"]')?.scrollTop>0);
  await page.getByText('Page 2 of 4',{exact:true}).first().waitFor();
  await page.getByRole('button',{name:'Show original PDF'}).click();await page.locator('[data-page="2"] canvas').waitFor();
  // Keep exact page cursor and width choice across mode switches.
  await openText.click();await region.getByText(p2,{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Narrower',exact:true}).getAttribute('aria-pressed'),'true');
  await page.waitForTimeout(2100);assert.equal(writes.length,1);assert.equal(writes[0].path,'/api/books/2/progress');assert.equal(writes[0].body.position,'2');assert.equal(writes[0].body.percent,.5);
  await page.getByRole('button',{name:'Next page →'}).click();await region.getByText(/little or no usable text/).waitFor();
  await region.getByRole('button',{name:'Open original page'}).click();await page.locator('[data-page="3"] canvas').waitFor();
  await openText.click();await region.getByText(/little or no usable text/).waitFor();
  await page.getByRole('button',{name:'Next page →'}).click();await region.getByText(/complex layout/).waitFor();
  assert.equal(await region.locator('article').count(),0);
  await region.getByRole('button',{name:'Open original page'}).click();await page.locator('[data-page="4"] canvas').waitFor();
  // Existing marks stay reachable in the original PDF; no mutations to highlights.
  await openText.click();await region.getByText(/complex layout/).waitFor();
  await page.getByRole('button',{name:'Notes',exact:true}).click();await page.getByRole('button',{name:p2,exact:false}).click();
  await page.locator('[data-page="2"] canvas').waitFor();
  assert.ok(writes.every(w=>w.path==='/api/books/2/progress'),'only the existing cursor may be written');
  assert.equal(await page.evaluate(async()=>{
    const cache=await caches.open('reader-books-v1'),res=await cache.match('/offline-book/fictional-reflow-pdf');
    return btoa(String.fromCharCode(...new Uint8Array(await res.arrayBuffer())));
  }),bytes,'original PDF bytes unchanged');
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);
  await ctx.close();console.log(width,theme,'reflow typography, exact page return and progress, scanned/complex fallback, inert printed code, no external requests passed');
 }
}finally{await browser.close();}
