// Synthetic only: all publisher/media traffic is intercepted and fulfilled in memory.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.READER_TRANSCRIPT_PLAYWRIGHT||'playwright');
const origin=process.env.READER_TRANSCRIPT_ORIGIN||'http://127.0.0.1:43281';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_TRANSCRIPT_CHROMIUM||undefined,args:['--disable-background-networking']});
const audio='https://audio.fixture.example/episode.wav',caption='https://audio.fixture.example/captions.vtt';
const prose='Fictional show notes for a synthetic engineering episode.';
const article={id:1,source_id:1,guid:'fixture',title:'Synthetic listening example',source_title:'Fictional Engineering',canonical_url:'https://example.test/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:'Fictional author',word_count:80,is_read:0,is_starred:0,clean_html:'<p>'+prose+'</p>',plain_text:prose,from_feed:false,has_media:true,media_links:[{kind:'audio',url:audio,label:'Publisher audio',transcript:{url:caption,type:'text/vtt'}}]};
const cues=[{start:0,end:4,text:'First fictional caption'},{start:5,end:13,text:'Second fictional caption'},{start:14,end:19,text:'Third fictional caption'}];
function wave(){const n=16000*20,b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;}
try{
 for(const width of [320,390,768,1440,2048]){
  const ctx=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(),errors=[],unexpected=[];let audioRequests=0,captionRequests=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.href===audio){audioRequests++;return route.fulfill({status:200,contentType:'audio/wav',headers:{'Access-Control-Allow-Origin':'*'},body:wave()});}
   if(url.origin!==origin){unexpected.push(url.href);return route.abort();}
   if(!url.pathname.startsWith('/api/'))return route.continue();
   const json=(b,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(b)});
   if(url.pathname==='/api/me')return json({email:'owner@example.test',isAdmin:true});
   if(url.pathname==='/api/articles/1')return json(article);
   if(url.pathname==='/api/articles/1/transcript'){captionRequests++;const body=route.request().postDataJSON();assert.equal(body.audioUrl,audio);assert.equal(body.transcript,undefined);return json({source:body.upload?'file':'publisher',cues});}
   if(url.pathname==='/api/explain/status')return json({enabled:true,simpler:true});
   return json([]);
  });
  await page.goto(origin+'/article/1');await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
  const toggle=page.getByRole('button',{name:/Episode transcript/});await toggle.waitFor();
  assert.equal(audioRequests,0);assert.equal(captionRequests,0);
  await toggle.click();await page.getByRole('button',{name:'Load publisher captions'}).click();
  const second=page.getByRole('button',{name:/0:05 Second fictional caption/});await second.waitFor();
  assert.equal(captionRequests,1);assert.equal(audioRequests,0);
  await second.click();
  await page.waitForFunction(()=>{const a=document.querySelector('audio[src]');return a&&a.currentTime>=5&&!a.paused;});
  await page.waitForFunction(()=>document.querySelector('[aria-label="Timed episode captions"] [aria-current=true]')?.textContent?.includes('Second fictional'));
  assert.ok(audioRequests>0);
  if(width>=1760){
    const player=page.getByRole('region',{name:'Podcast player'});const box=await player.boundingBox();const content=await page.locator('main').boundingBox();assert.ok(box.width<260&&box.x+box.width<content.x,'podcast dock overlaps article');
    await player.getByRole('button',{name:'Expand podcast details'}).click();const expanded=await player.boundingBox();assert.ok(expanded.x+expanded.width<content.x,'expanded podcast dock overlaps article');
    await player.getByRole('button',{name:'Collapse podcast details'}).click();
  }

  const follow=page.getByRole('button',{name:'Following audio'});assert.equal(await follow.getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'Following audio'}).click();
  assert.equal(await page.getByRole('button',{name:'Follow audio'}).getAttribute('aria-pressed'),'false');
  await page.getByRole('button',{name:/0:14 Third fictional caption/}).click();
  await page.waitForFunction(()=>document.querySelector('audio[src]')?.currentTime>=14);
  await page.getByRole('button',{name:'Follow audio'}).click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="Timed episode captions"] [aria-current=true]')?.textContent?.includes('Third fictional'));
  const file=page.getByLabel('Choose authorized transcript file');
  await file.setInputFiles({name:'authorized.vtt',mimeType:'text/vtt',buffer:Buffer.from('WEBVTT\n\n00:00.000 --> 00:04.000\nLocal fixture')});
  await page.getByText(/Your caption file/).waitFor();
  assert.equal(captionRequests,2);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'horizontal overflow');
  await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));
  await page.getByRole('button',{name:/Episode transcript/}).waitFor();
  assert.equal(await page.getByRole('button',{name:/Episode transcript/}).getAttribute('aria-expanded'),'false');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log(width,'explicit load, real audio timestamp seek/cue highlight, file, follow and private clear passed');
  await ctx.close();
 }
}finally{await browser.close();}
