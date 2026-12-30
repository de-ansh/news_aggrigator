// Loopback-only synthetic article and WAV. No private content or publisher requests.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_COMPACT_PLAYWRIGHT||'playwright');
const origin=process.env.READER_COMPACT_ORIGIN||'http://127.0.0.1:43258';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_COMPACT_CHROMIUM||undefined,args:['--disable-background-networking']});
const shots=process.env.READER_COMPACT_SCREENSHOTS;if(shots)await mkdir(shots,{recursive:true});
const paragraphs=Array.from({length:35},(_,i)=>'Fictional paragraph '+(i+1)+'. Reliable services preserve user choices, maintain checkpoints and handle retries. This synthetic passage verifies the reader experience.');
const article={id:1,source_id:1,guid:'fixture',title:'Designing reliable systems',source_title:'Fictional Engineering',canonical_url:'https://example.test/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:'Fictional author',word_count:800,is_read:0,is_starred:0,clean_html:paragraphs.map(p=>'<p>'+p+'</p>').join(''),plain_text:paragraphs.join('\n'),from_feed:false,has_media:false,media_links:[]};
function wave(seconds=12){const n=16000*seconds,b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;}
const setup=async(width,theme,fail=false,height=850)=>{
  const ctx=await browser.newContext({viewport:{width,height},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(),requests=[],external=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());if(u.origin!==origin){external.push(u.origin);return route.abort();}
    if(!u.pathname.startsWith('/api/'))return route.continue();
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(u.pathname==='/api/me')return json({email:'owner@example.test',isAdmin:true});
    if(u.pathname==='/api/articles/1')return json(article);
    if(u.pathname==='/api/explain/status')return json({enabled:true,simpler:true});
    if(u.pathname==='/api/reading/audio/voices')return json({neural:true});
    if(u.pathname==='/api/reading/audio'){
      const body=route.request().postDataJSON();requests.push(body);assert.equal(body.authorized,true);
      if(fail){fail=false;return json({error:'Natural voice temporarily unavailable'},503);}
      return route.fulfill({status:200,contentType:'audio/wav',headers:{'X-Reader-Speech-Offsets':JSON.stringify(body.parts.map((_,i)=>i/body.parts.length))},body:wave()});
    }
    return json([]);
  });
  await page.goto(origin+'/article/1');await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
  const button=page.getByRole('button',{name:'Listen',exact:true});await button.waitFor();
  assert.equal(requests.length,0);await button.click();
  const player=page.getByRole('region',{name:'Background playback'});await player.waitFor();
  return {ctx,page,player,requests,external,errors};
};
const ready=async p=>{await p.waitForFunction(()=>{const a=document.querySelector('[aria-label="Background playback"] audio');return a&&a.readyState>=1;});};
try{
 for(const [width,theme,height] of [[320,'light',568],[390,'dark',850],[768,'light',900],[1440,'light',900],[1440,'dark',900]]){
  const {ctx,page,player,requests,external,errors}=await setup(width,theme,false,height);
  await ready(page);
  assert.equal(requests[0].voice,'neural-ljspeech');
  assert.equal(await player.getByText(/No third-party service/).count(),0);
  const collapsed=await player.boundingBox();assert.ok(collapsed.height<=108,'collapsed player too tall: '+collapsed.height);
  assert.ok(collapsed.x>=0&&collapsed.x+collapsed.width<=width+1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  const play=player.getByRole('button',{name:'Play',exact:true}),pause=player.getByRole('button',{name:'Pause',exact:true});
  if(await play.isVisible())await play.click();
  await pause.waitFor();
  await page.waitForFunction(()=>document.querySelector('[aria-label="Background playback"] audio').currentTime>0.2);
  const originalSrc=await player.locator('audio').getAttribute('src');
  await player.getByRole('button',{name:'Expand now playing'}).click();
  const expanded=player.getByRole('group',{name:'Now playing'});await expanded.waitFor();
  await expanded.getByRole('heading',{name:article.title,exact:true}).waitFor();
  assert.equal(await player.locator('audio').getAttribute('src'),originalSrc);
  if(width===390){
    await expanded.getByRole('button',{name:'Skip forward 30 seconds'}).click();
    await page.waitForFunction(src=>{const a=document.querySelector('[aria-label="Background playback"] audio');return a&&a.getAttribute('src')!==src&&!a.paused&&a.readyState>=1;},originalSrc,{timeout:10000});
    assert.ok(requests.length>=2);await pause.waitFor();
    if(shots)await page.screenshot({path:shots+'/article-now-playing.png'});
  }
  await expanded.getByRole('button',{name:'Collapse now playing'}).click();await expanded.waitFor({state:'hidden'});
  await pause.click();await play.waitFor();assert.equal(await player.locator('audio').evaluate(a=>a.paused),true);
  await player.getByLabel('Background speed',{exact:true}).selectOption('1.5');assert.equal(await player.locator('audio').evaluate(a=>a.playbackRate),1.5);
  const seek=player.getByRole('slider',{name:'Seek within listening section'});await seek.focus();await page.keyboard.press('Home');await page.keyboard.press('ArrowRight');
  assert.ok(await player.locator('audio').evaluate(a=>a.currentTime>=0.09));
  const settings=player.getByRole('button',{name:'Listening settings'});await settings.click();
  await player.getByText(/No third-party service/).waitFor();
  assert.equal(await player.getByLabel('Background voice').isDisabled(),true);
  await player.getByRole('checkbox',{name:'Continue automatically'}).uncheck();
  await settings.click();assert.equal(await player.getByText(/No third-party service/).count(),0);
  const after=await player.boundingBox();assert.ok(after.height<=108);
  if(shots)await page.screenshot({path:shots+'/compact-'+width+'-'+theme+'.png'});
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  const bottom=await page.locator('article p').last().boundingBox();const bar=await player.boundingBox();
  assert.ok(bottom.y+bottom.height<=bar.y+2,'last paragraph obscured by audio bar');
  await play.click();await pause.waitFor();
  await player.getByRole('button',{name:'Stop background playback'}).click();await player.waitFor({state:'hidden'});
  assert.equal(await page.locator('[aria-label="Background playback"] audio').count(),0);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log(width,theme,'collapsed height',Math.round(collapsed.height),'px; playback, pause, speed, seek, settings, reading bottom and stop passed');
  await ctx.close();
 }
 const failed=await setup(390,'dark',true);
 await failed.player.getByRole('alert').waitFor();
 assert.equal(failed.requests.length,1);
 await failed.player.getByRole('button',{name:'Listening settings'}).click();
 await failed.player.getByLabel('Background voice').selectOption('en-us');
 await failed.player.getByRole('button',{name:'Listening settings'}).click();
 await failed.player.getByRole('button',{name:'Retry audio'}).click();
 await ready(failed.page);assert.equal(failed.requests[1].voice,'en-us');
 assert.deepEqual(failed.requests[0].parts,failed.requests[1].parts);
 await failed.page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));
 await failed.player.waitFor({state:'hidden'});
 assert.deepEqual(failed.external,[]);assert.deepEqual(failed.errors,[]);
 await failed.ctx.close();
 console.log('Explicit basic fallback, identical retry section, sign-out and no external requests passed.');
}finally{await browser.close();}
