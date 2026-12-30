// Synthetic browser qualification; real HTML media playback with short fictional WAV fixtures.
// No private data, publisher requests, external services, or production writes.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_QUEUE_PLAYWRIGHT||'playwright');
const origin=process.env.READER_QUEUE_ORIGIN||'http://127.0.0.1:43247';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_QUEUE_CHROMIUM||undefined,args:['--disable-background-networking']});
const shots=process.env.READER_QUEUE_SCREENSHOTS;if(shots)await mkdir(shots,{recursive:true});
const items=[1,2,3].map(id=>({id,title:'Fixture article '+id,source:'Fictional engineering'}));
const external=[],errors=[];
function wave(seconds=2){
 const n=16000*seconds,b=Buffer.alloc(44+n*2);
 b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
 b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;
}
const profile=async(width,theme,neural=true)=>{
 const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
 const page=await ctx.newPage(),requests=[],articleReads=[],writes=[];
 let order=items,revision=1,scope='a'.repeat(64),fail=false,denied=false;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin){external.push(u.origin);return route.abort();}
  if(!u.pathname.startsWith('/api/'))return route.continue();
  const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  if(u.pathname==='/api/me')return json({email:'owner@example.test',isAdmin:true});
  if(u.pathname==='/api/listen-queue'){if(route.request().method()!=='GET')writes.push(route.request().postData());return json({scope,revision,items:order,unavailable:0});}
  if(u.pathname==='/api/reading/audio/voices')return json({neural});
  if(u.pathname==='/api/reading/audio'){
    const body=route.request().postDataJSON();requests.push(body);
    if(fail&&body.voice==='neural-ljspeech'){fail=false;return json({error:'Natural voice temporarily unavailable'},503);}
    assert.ok(body.authorized);assert.ok(body.parts.length);
    assert.ok(body.parts.join('').length<=(body.voice==='neural-ljspeech'?500:12000));
    return route.fulfill({status:200,contentType:'audio/wav',headers:{'X-Reader-Speech-Offsets':JSON.stringify(body.parts.map((_,i)=>i/body.parts.length))},body:wave()});
  }
  const match=u.pathname.match(/^\/api\/articles\/(\d+)$/);
  if(match){
    const id=Number(match[1]);articleReads.push(id);
    if(denied)return json({error:'Forbidden'},403);
    if(id===2)return json({error:'unavailable'},404);
    return json({id,title:'Fixture article '+id,source_title:'Fictional engineering',plain_text:'Fictional body '+id+'.',clean_html:'<img src="https://forbidden.example/pixel"><p>Do not parse remote HTML.</p>',from_feed:false});
  }
  return json([]);
 });
 await page.goto(origin+'/listen');await page.getByText('Synced across your devices',{exact:true}).waitFor();
 await page.getByRole('button',{name:neural?/Play queue/:/Play with basic voice/}).waitFor();
 return {ctx,page,requests,articleReads,writes,setFailure:()=>{fail=true;},deny:()=>{denied=true;},reorder:()=>{order=[items[2],items[0],items[1]];revision++;},changeAccount:()=>{scope='b'.repeat(64);order=[];revision=0;}};
};
const player=p=>p.getByRole('region',{name:'Queue player'});
const waitAudio=async p=>{await p.waitForFunction(()=>{const a=document.querySelector('main audio');return a&&a.readyState>=1;});};
const play=async p=>{await waitAudio(p);await p.evaluate(()=>{const a=document.querySelector('main audio');if(a.paused)return a.play();});};
try{
 for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[1440,'light']]){
  const {ctx,page,requests,articleReads,writes,reorder}=await profile(width,theme);
  assert.equal(requests.length,0);
  await page.getByRole('button',{name:/Play queue/}).click();await waitAudio(page);
  assert.equal(requests[0].voice,'neural-ljspeech');
  assert.match(requests[0].parts.join(' '),/Fixture article 1/);
  assert.ok(!requests[0].parts.join(' ').includes('Fixture article 3'));
  await player(page).getByRole('heading',{name:'Fixture article 1'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(shots)await page.screenshot({path:shots+`/player-${width}.png`});
  // Refresh the synced list while playing. Session remains immutable.
  reorder();await page.getByRole('button',{name:'Refresh queue'}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll('main section:last-child a[href^="/article/"]')][0]?.textContent==='Fixture article 3');
  await play(page);
  await player(page).getByText('Article unavailable',{exact:true}).waitFor({timeout:10000});
  await player(page).getByRole('heading',{name:'Fixture article 3'}).waitFor({timeout:10000});
  await page.getByText('Listening session finished. Your queue is still saved.',{exact:true}).waitFor({timeout:10000});
  assert.equal(await player(page).count(),0);assert.equal(writes.length,0);
  assert.deepEqual(articleReads,[1,2,3]);assert.ok(requests.every(r=>r.voice==='neural-ljspeech'));
  // Start at a selected article, skip backward, then sign out during playback.
  await page.getByRole('button',{name:'Listen from Fixture article 1'}).click();await waitAudio(page);
  await player(page).getByRole('button',{name:'Previous article'}).click();
  await player(page).getByRole('heading',{name:'Fixture article 3'}).waitFor();
  await waitAudio(page);
  await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));
  await page.getByText('Private session ended',{exact:true}).waitFor();
  assert.equal(await player(page).count(),0);assert.equal(await page.locator('main audio').count(),0);
  await ctx.close();
 }
 const failed=await profile(768,'light');failed.setFailure();
 await failed.page.getByRole('button',{name:/Play queue/}).click();
 await failed.page.getByText('Natural voice temporarily unavailable',{exact:true}).waitFor();
 assert.equal(failed.requests.length,1);
 await failed.page.getByLabel('Background voice',{exact:true}).selectOption('en-us');await failed.page.getByRole('button',{name:'Retry audio'}).click();await waitAudio(failed.page);
 assert.equal(failed.requests[1].voice,'en-us');assert.deepEqual(failed.requests[0].parts,failed.requests[1].parts);
 failed.changeAccount();await failed.page.getByRole('button',{name:'Refresh queue'}).click();
 await failed.page.getByText('Nothing queued yet.',{exact:false}).waitFor();assert.equal(await player(failed.page).count(),0);await failed.ctx.close();
 const denied=await profile(390,'light');denied.deny();await Promise.all([denied.page.waitForResponse(res=>res.url().endsWith('/api/articles/1')&&res.status()===403),denied.page.getByRole('button',{name:/Play queue/}).click()]);
 await denied.page.getByRole('button',{name:/Play queue/}).waitFor();assert.equal(await player(denied.page).count(),0);assert.deepEqual(denied.requests,[]);assert.deepEqual(denied.articleReads,[1]);await denied.ctx.close();
 const basic=await profile(390,'light',false);
 assert.equal(basic.requests.length,0);await basic.page.getByRole('button',{name:/Play with basic voice/}).click();await waitAudio(basic.page);
 assert.equal(basic.requests[0].voice,'en-us');await basic.ctx.close();
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 console.log('Queue player: four responsive widths, actual media continuation, article skip, immutable queue, explicit fallback, sign-out and scope change passed; no external requests.');
}finally{await browser.close();}
