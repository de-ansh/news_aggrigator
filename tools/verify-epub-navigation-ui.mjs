// Synthetic EPUB navigation, no publisher content or production requests.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
const require=createRequire(new URL('../frontend/package.json',import.meta.url));
const JSZip=require('jszip');
const {chromium}=await import(process.env.READER_REFLOW_PLAYWRIGHT||'playwright');
const origin=process.env.READER_REFLOW_ORIGIN||'http://127.0.0.1:43377';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const shots=process.env.READER_REFLOW_SCREENSHOTS;if(shots)await mkdir(shots,{recursive:true});
const zip=new JSZip();
zip.file('mimetype','application/epub+zip',{compression:'STORE'});
zip.file('META-INF/container.xml','<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
zip.file('OEBPS/book.opf','<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">fictional-navigation</dc:identifier><dc:title>Fictional EPUB</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-30T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>');
zip.file('OEBPS/nav.xhtml','<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="chapter.xhtml">First chapter</a></li></ol></nav></body></html>');
zip.file('OEBPS/chapter.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>First chapter</title></head><body><h1>First chapter</h1><p>'+('This is fictional reading material. '.repeat(70))+'</p></body></html>');
const bytes=await zip.generateAsync({type:'base64'});
const book={id:3,driveFileId:'fictional-nav-epub',title:'Fictional EPUB',author:'Demo',mimeType:'application/epub+zip',addedAt:'2026-12-30T00:00:00Z',progress:null};
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_REFLOW_CHROMIUM||undefined,args:['--disable-background-networking']});
try{
 for(const width of [320,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(),external=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async r=>{let u=new URL(r.request().url());if(['blob:','data:'].includes(u.protocol))return r.continue();if(u.origin!==origin){external.push(u.origin);return r.abort();}if(!u.pathname.startsWith('/api/'))return r.continue();const body=u.pathname==='/api/me'?{email:'fixture@example.test',isAdmin:false}:u.pathname==='/api/books'?[book]:u.pathname.endsWith('/progress')?{ok:true}:[];return r.fulfill({json:body});});
  await page.goto(origin+'/library');
  await page.evaluate(async b=>{const cache=await caches.open('reader-books-v1');await cache.put('/offline-book/fictional-nav-epub',new Response(Uint8Array.from(atob(b),c=>c.charCodeAt(0))));},bytes);
  await page.goto(origin+'/book/3');
  await page.getByRole('heading',{name:'Fictional EPUB'}).waitFor();
  const trigger=page.getByLabel('Navigate workspace');assert.ok((await trigger.boundingBox()).x<(await page.getByRole('heading',{name:'Fictional EPUB'}).boundingBox()).x);await trigger.click();
  const menu=page.getByRole('navigation',{name:'Workspace destinations'});await menu.waitFor();assert.equal(await menu.getByRole('link',{name:'Book library'}).getAttribute('aria-current'),'page');await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
  if(width<1000)await page.getByRole('button',{name:'Contents',exact:true}).click();
  const outline=page.getByRole('navigation',{name:'Contents',exact:true});await outline.getByRole('button',{name:'First chapter'}).waitFor();
  const box=await outline.boundingBox();assert.ok(box.x>0&&box.x+box.width>=width-2,'EPUB outline should be right');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(shots)await page.screenshot({path:shots+'/epub-contents-right-'+width+'.png'});
  await page.getByRole('button',{name:width<1000?'Close contents':'Hide contents'}).click();await outline.waitFor({state:'hidden'});
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);await ctx.close();console.log(width,'EPUB navigation left and outline right passed');
 }
}finally{await browser.close();}
