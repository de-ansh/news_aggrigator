// Synthetic loopback-only browser regression: real media seek thresholds, no private data.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.READER_CONTINUITY_PLAYWRIGHT||'playwright');
const origin=process.env.READER_CONTINUITY_ORIGIN||'http://127.0.0.1:43271';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_CONTINUITY_CHROMIUM||undefined,args:['--disable-background-networking']});
const paragraphs=Array.from({length:55},(_,i)=>`Fictional paragraph ${i+1}. The design keeps private data within the reader, checks assumptions, and recovers gracefully after a retry.`);
const article={id:1,source_id:1,guid:'fixture',title:'A practical guide to reliable services',source_title:'Fictional Engineering',canonical_url:'https://example.test/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:'Fictional author',word_count:1250,is_read:0,is_starred:0,clean_html:paragraphs.map(p=>'<p>'+p+'</p>').join(''),plain_text:paragraphs.join('\n'),from_feed:false,has_media:false,media_links:[]};
function wave(seconds=20){const n=16000*seconds,b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;}
const scope='a'.repeat(64);
const pause=async p=>{await p.getByRole('button',{name:'Pause',exact:true}).click();await p.getByRole('button',{name:'Play',exact:true}).waitFor();};
const marked=page=>page.locator('article [data-reader-narrating="true"]');
async function align(page,idx){
  await page.evaluate(idx=>{
    const p=document.querySelectorAll('article p')[idx],line=Math.max(document.querySelector('[class*="readerChrome"]').getBoundingClientRect().bottom+18,Math.min(innerHeight*.25,innerHeight-32));
    scrollBy({top:p.getBoundingClientRect().top-line+4,behavior:'instant'});
  },idx);
}
try{
  for(const [width,height,theme] of [[320,640,'light'],[390,850,'dark'],[768,900,'light'],[1440,900,'light'],[2048,1080,'light']]){
    const context=await browser.newContext({viewport:{width,height},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
    const page=await context.newPage(),requests=[],writes=[],external=[],errors=[];
    let progress=null,revision=0,readWrites=0;
    await page.addInitScript(()=>{
      const actualPlay=HTMLMediaElement.prototype.play;
      let first=true;
      HTMLMediaElement.prototype.play=function(){
        if(first){first=false;return Promise.reject(new DOMException('Synthetic blocked autoplay','NotAllowedError'));}
        return actualPlay.call(this);
      };
    });
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url());if(u.origin!==origin){external.push(u.origin);return route.abort();}
      if(!u.pathname.startsWith('/api/'))return route.continue();
      const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
      if(u.pathname==='/api/me')return json({email:'owner@example.test',isAdmin:true});
      if(u.pathname==='/api/articles/1')return json(article);
      if(u.pathname==='/api/articles/1/progress'){
        if(route.request().method()==='PUT'){
          const body=route.request().postDataJSON();writes.push(body);
          assert.deepEqual(Object.keys(body).sort(),['anchor','contentHash','expectedRevision','fraction','scope'].sort());
          assert.equal(body.scope,scope);
          if(body.expectedRevision!==revision)return json({scope,progress},409);
          progress={fraction:body.fraction,anchor:body.anchor,contentHash:body.contentHash,revision:++revision,updatedAt:new Date().toISOString()};
        }
        return json({scope,progress});
      }
      if(u.pathname.includes('/read')&&!u.pathname.includes('/reading/'))readWrites++;
      if(u.pathname==='/api/explain/status')return json({enabled:true,simpler:true});
      if(u.pathname==='/api/reading/audio/voices')return json({neural:true});
      if(u.pathname==='/api/reading/audio'){
        const body=route.request().postDataJSON();requests.push(body);
        assert.equal(body.authorized,true);
        return route.fulfill({status:200,contentType:'audio/wav',headers:{'X-Reader-Speech-Offsets':JSON.stringify(body.parts.map((_,i)=>i*2))},body:wave()});
      }
      return json([]);
    });
    await page.goto(origin+'/article/1');
    await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
    const listen=page.getByRole('button',{name:'Listen',exact:true});
    await listen.waitFor();
    await align(page,12);await page.waitForTimeout(500);
    const startY=await page.evaluate(()=>scrollY);
    await listen.click();
    const player=page.getByRole('region',{name:'Background playback'});
    await player.waitFor();
    await page.waitForFunction(()=>document.querySelector('[aria-label="Background playback"] audio')?.readyState>=1);
    await player.getByRole('button',{name:'Play',exact:true}).waitFor();
    assert.equal(await marked(page).count(),0,'preparation must not look like actual narration');
    assert.ok(requests[0].parts[0].startsWith('Fictional paragraph 13.'),`began at wrong block: ${requests[0].parts[0]}`);
    const compact=await player.boundingBox();
    if(width>=1760){const articleBox=await page.locator('article').boundingBox();assert.ok(compact.x+compact.width<=articleBox.x-12&&compact.width<260&&compact.y>=70,'desktop audio dock overlaps article');}
    else assert.ok(compact.height<=108);
    await player.getByRole('button',{name:'Play',exact:true}).click();
    await marked(page).waitFor();assert.match(await marked(page).textContent(),/^Fictional paragraph 13\./);
    assert.ok(Math.abs(await page.evaluate(()=>scrollY)-startY)<4,'did not opt into following');
    await pause(player);
    await player.getByRole('button',{name:'Expand now playing'}).click();
    const expanded=player.getByRole('group',{name:'Now playing'});
    await expanded.waitFor();
    if(width>=1760){
      const dock=await player.boundingBox();const articleBox=await page.locator('article').boundingBox();assert.ok(dock.x+dock.width<articleBox.x-12,'expanded dock overlaps article');
      await player.locator('audio').evaluate(a=>{window.__dockAudio=a;});
      await page.setViewportSize({width:1280,height});await page.waitForFunction(()=>document.querySelector('[aria-label="Background playback"]').getBoundingClientRect().width>300);
      assert.equal(await player.locator('audio').evaluate(a=>a===window.__dockAudio),true,'resize replaced active audio');
      await page.setViewportSize({width,height});await page.waitForFunction(()=>document.querySelector('[aria-label="Background playback"]').getBoundingClientRect().width<260);
      assert.equal(await player.locator('audio').evaluate(a=>a===window.__dockAudio),true);
    }

    const follow=expanded.getByRole('button',{name:'Follow audio',exact:true});
    assert.equal(await follow.getAttribute('aria-pressed'),'false');
    await follow.click();
    await expanded.getByRole('button',{name:'Following audio'}).waitFor();
    const seek=(seconds)=>player.locator('audio').evaluate((a,t)=>{a.currentTime=t;},seconds);
    await seek(2.25);
    await page.waitForFunction(()=>document.querySelector('article [data-reader-narrating="true"]')?.textContent.startsWith('Fictional paragraph 14.'));
    assert.equal(await marked(page).count(),1);
    // Manual scrolling (including a wheel outside the player) hands the viewport back to reading.
    await page.mouse.move(15,Math.min(height*.4,230));
    await page.mouse.wheel(0,-700);
    await expanded.getByRole('button',{name:'Follow audio',exact:true}).waitFor();
    await page.waitForTimeout(400);
    const independentY=await page.evaluate(()=>scrollY);
    await seek(4.25);
    await page.waitForFunction(()=>document.querySelector('article [data-reader-narrating="true"]')?.textContent.startsWith('Fictional paragraph 15.'));
    assert.ok(Math.abs(await page.evaluate(()=>scrollY)-independentY)<4,'manual scroll must not snap back');
    await expanded.getByRole('button',{name:'Read from here'}).click();
    await player.waitFor({state:'hidden'});
    assert.equal(await marked(page).count(),0);
    const target=await page.locator('article p').nth(14).boundingBox();
    const line=await page.evaluate(()=>Math.max(document.querySelector('[class*="readerChrome"]').getBoundingClientRect().bottom+18,Math.min(innerHeight*.25,innerHeight-32)));
    assert.ok(target.y>=line-4&&target.y<=line+4,`read here alignment ${target.y} versus ${line}`);
    assert.equal(await page.evaluate(()=>document.activeElement?.tagName),'ARTICLE');
    await page.waitForTimeout(1500);
    assert.ok(writes.some(w=>w.anchor===paragraphs.slice(0,14).join('').length&&/^[a-f0-9]{64}$/.test(w.contentHash)), 'private offset saved from audible paragraph');
    await listen.click();
    await page.waitForFunction(()=>document.querySelector('[aria-label="Background playback"] audio')?.readyState>=1);
    await page.waitForTimeout(200);
    assert.ok(requests.some((r,i)=>i>0&&r.parts[0].startsWith('Fictional paragraph 15.')),'return to listening starts at same paragraph');
    await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));
    await player.waitFor({state:'hidden'});
    assert.equal(await marked(page).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.equal(readWrites,0,'audio jumps must not mark article as read');
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.log(width,theme,'actual offsets, paused seek, opt-in following, manual scroll, exact resume, compact player and sign-out passed');
    await context.close();
  }

  // Installed-device speech is mocked to separate source selection from actual onstart.
  const ctx=await browser.newContext({viewport:{width:390,height:850},serviceWorkers:'block'});
  const page=await ctx.newPage(),requests=[],external=[],errors=[];
  await page.addInitScript(()=>{
    class MockUtterance{constructor(text){this.text=text;}}
    const voice={voiceURI:'fictional-local',name:'Fictional local voice',lang:'en-US',localService:true,default:true};
    const speech=new EventTarget();
    speech.getVoices=()=>[voice];
    speech.speak=(utterance)=>{if(utterance.text)window.__readerTestUtterance=utterance;};
    speech.cancel=()=>{window.__readerTestUtterance=null;};
    Object.defineProperty(window,'speechSynthesis',{value:speech,configurable:true});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:MockUtterance,configurable:true});
  });
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());if(u.origin!==origin){external.push(u.origin);return route.abort();}
    if(!u.pathname.startsWith('/api/'))return route.continue();
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(u.pathname==='/api/me')return json({email:'owner@example.test',isAdmin:true});
    if(u.pathname==='/api/articles/1')return json(article);
    if(u.pathname==='/api/articles/1/progress')return json({scope,progress:null});
    if(u.pathname==='/api/explain/status')return json({enabled:true,simpler:true});
    if(u.pathname==='/api/reading/audio/voices')return json({neural:true});
    if(u.pathname==='/api/reading/audio'){
      const body=route.request().postDataJSON();requests.push(body);
      return route.fulfill({status:200,contentType:'audio/wav',headers:{'X-Reader-Speech-Offsets':JSON.stringify(body.parts.map((_,i)=>i*.05))},body:wave()});
    }
    return json([]);
  });
  await page.goto(origin+'/article/1');await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
  await align(page,7);
  const deviceY=await page.evaluate(()=>scrollY);
  await page.getByLabel('More actions',{exact:true}).click();
  await page.getByRole('button',{name:'Use device voice'}).click();
  const device=page.getByRole('region',{name:'Read aloud'});
  await device.waitFor();
  await page.waitForFunction(()=>window.__readerTestUtterance?.text.startsWith('Fictional paragraph 8.'));
  assert.equal(await marked(page).count(),0);
  await page.evaluate(()=>window.__readerTestUtterance.onstart?.());
  await marked(page).waitFor();
  assert.match(await marked(page).textContent(),/^Fictional paragraph 8\./);
  assert.ok(Math.abs(await page.evaluate(()=>scrollY)-deviceY)<4);
  // Finish the first utterance, then announce the next one; alignment remains paragraph-granular.
  await page.evaluate(()=>window.__readerTestUtterance.onend?.());
  await page.waitForFunction(()=>window.__readerTestUtterance?.text.startsWith('Fictional paragraph 9.'));
  await page.evaluate(()=>window.__readerTestUtterance.onstart?.());
  await page.waitForFunction(()=>document.querySelector('article [data-reader-narrating="true"]')?.textContent.startsWith('Fictional paragraph 9.'));
  await device.getByRole('button',{name:'Voice settings'}).click();
  await device.getByRole('button',{name:'Background playback'}).click();
  const bg=page.getByRole('region',{name:'Background playback'});
  await bg.waitFor();
  await bg.getByRole('button',{name:'Prepare background audio'}).click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="Background playback"] audio')?.readyState>=1);
  assert.ok(requests[0].parts[0].startsWith('Fictional paragraph 9.'),'device to server must carry current narrated paragraph, not visible one');
  await bg.getByRole('button',{name:'Stop background playback'}).click();await bg.waitFor({state:'hidden'});
  assert.equal(await marked(page).count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Device voice starts only on actual utterance; switch to background preserves narrated paragraph');
  await ctx.close();
}finally{await browser.close();}
