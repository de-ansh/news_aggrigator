// Synthetic app-wide navigation and podcast smoke. No actual publisher or user content is read.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_WORKSPACE_PLAYWRIGHT||'playwright');
const origin=process.env.READER_WORKSPACE_ORIGIN||'http://127.0.0.1:43258';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_WORKSPACE_CHROMIUM||undefined,args:['--disable-background-networking']});
const shots=process.env.READER_WORKSPACE_SCREENSHOTS;if(shots)await mkdir(shots,{recursive:true});
const audioUrl='https://example.com/fictional-podcast.wav';
const article={id:1,source_id:1,guid:'fixture',title:'Reliable engineering: the fictional podcast edition',source_title:'Fictional Engineering',canonical_url:'https://example.com/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:'Fictional author',word_count:250,is_read:0,is_starred:0,clean_html:'<p>Fictional article text for navigation and media tests.</p><h2>Design</h2><p>A technical example.</p><h2>Outcome</h2><p>No real data.</p>',plain_text:'Fictional article text for navigation and media tests. Design A technical example. Outcome No real data.',from_feed:false,has_media:true,media_links:[{url:audioUrl,kind:'audio',label:'Fictional podcast'}]};
const books=[{id:10,driveFileId:'fixture',title:'Fictional book.epub',author:'Demo',mimeType:'application/epub+zip',addedAt:'2026-12-29T00:00:00Z',progress:null}];
const routes=[['/','Articles'],['/edition','Daily edition'],['/inbox','Articles'],['/grouped','Articles'],['/reading','My reading'],['/reading/history','My reading'],['/reading/saved','My reading'],['/reading/downloads','My reading'],['/library','Library'],['/listen','Listen'],['/vault','My reading'],['/semantic','My reading'],['/stats',null],['/save',null],['/sources',null]];
const scope='a'.repeat(64);
const fakeWave=()=>{const n=16000*50,b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;};
const wave=fakeWave();
function response(path,admin=true,neural=true){
 if(path==='/api/me')return {email:'owner@example.test',isAdmin:admin};
 if(path==='/api/articles/1')return article;
 if(path==='/api/articles'||path==='/api/articles/starred')return [article];
 if(path==='/api/books')return books;
 if(path==='/api/reading-edition')return {sections:[],count:0,sourceCount:0,matched:0,generatedAt:'2026-12-29T00:00:00Z',hours:48,candidates:0,limited:false};
 if(path==='/api/reading-inbox')return {groups:[],brief:[],sources:[],count:0,limited:false,window:24};
 if(path==='/api/reading-stats')return {articlesRead:0,wordsRead:0,recentReads:[],bookDays:[],books:{reading:0,finished:[]},highlights:0};
 if(path.startsWith('/api/vault/'))return {items:[],hasMore:false};
 if(path==='/api/saved-articles/collections')return {items:[],hasMore:false};
 if(path==='/api/saved-articles/search')return {items:[],total:0,page:1,hasMore:false};
 if(path==='/api/reading-history/search')return {items:[],next:null};
 if(path==='/api/drive/status')return {configured:false};
 if(path==='/api/listen-queue')return {scope,revision:1,items:[],unavailable:0};
 if(path==='/api/explain/status')return {enabled:true,simpler:true};
 if(path==='/api/semantic/status')return {enabled:false};
 if(path==='/api/reading/audio/voices')return {neural};
 return [];
}
async function profile(width,theme='light',admin=true,neural=true,device=false){
 const ctx=await browser.newContext({viewport:{width,height:850},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
 if(device)await ctx.addInitScript(()=>{
  const onDevice={localService:true,voiceURI:'fixture-local',lang:'en-US',default:true,name:'Fictional local voice'};
  const remote={localService:false,voiceURI:'fixture-remote',lang:'en-US',default:false,name:'Fictional remote voice'};
  class SyntheticUtterance{constructor(text){this.text=text;this.voice=null;this.onend=null;this.onerror=null;}}
  const mock=new EventTarget();let timer;
  window.__voicesUsed=[];
  mock.getVoices=()=>[onDevice,remote];
  mock.speak=u=>{window.__voicesUsed.push(u.voice?.voiceURI);clearTimeout(timer);timer=setTimeout(()=>u.onend?.(),1500);};
  mock.cancel=()=>clearTimeout(timer);
  Object.defineProperty(window,'speechSynthesis',{value:mock});Object.defineProperty(window,'SpeechSynthesisUtterance',{value:SyntheticUtterance});
 });
 const page=await ctx.newPage(),external=[],errors=[],media=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.href===audioUrl){
   media.push(u.href);const range=r.request().headers()['range'];const match=range?.match(/^bytes=(\d+)-(\d*)$/);
   const headers={'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store','Accept-Ranges':'bytes'};
   if(match){const start=Number(match[1]),end=Math.min(match[2]?Number(match[2]):wave.length-1,wave.length-1);
     return r.fulfill({status:206,contentType:'audio/wav',headers:{...headers,'Content-Range':`bytes ${start}-${end}/${wave.length}`},body:wave.subarray(start,end+1)});
   }
   return r.fulfill({status:200,contentType:'audio/wav',headers,body:wave});
  }
  if(u.origin!==origin){external.push(u.origin);return r.abort();}
  if(!u.pathname.startsWith('/api/'))return r.continue();
  return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(response(u.pathname,admin,neural))});
 });
 return {ctx,page,external,errors,media};
}
try{
 for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[1024,'light'],[1440,'dark']]){
  const {ctx,page,external,errors}=await profile(width,theme);
  const targets=width===390||width===1440?routes:routes.filter((_,i)=>[0,1,4,7,8,9,12,14].includes(i));
  for(const [path,active] of targets){
   await page.goto(origin+path);const title=page.locator('h1').first();await title.waitFor();
   const nav=page.getByRole('navigation',{name:'Reading tabs'});
   if(width<=860){
    await nav.waitFor();
    const rect=await nav.boundingBox();assert.ok(rect.y>=0&&rect.y+rect.height<=850+1);
    if(active)assert.equal(await nav.getByRole('link',{name:active,exact:true}).getAttribute('aria-current'),'page',path);
    const targets=await nav.getByRole('link').all();assert.equal(targets.length,5);
    for(const link of targets){const r=await link.boundingBox();assert.ok(r.width>=43&&r.height>=43,path+' tab target too small');}
   }else assert.equal(await nav.isVisible(),false);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,width+' '+path+' overflow');
   assert.match(await title.evaluate(e=>getComputedStyle(e).fontFamily),/Georgia/,path+' missing editorial title');
   if(shots&&width===390&&['/','/reading','/library','/listen','/vault','/sources'].includes(path))await page.screenshot({path:shots+'/workspace-'+(path.replaceAll('/','-')||'home')+'.png'});
   if(path!=='/'){
    const bar=page.getByRole('banner',{name:'Clean Reader navigation'});await bar.waitFor();
    const trigger=bar.getByLabel('Navigate workspace');assert.ok((await trigger.boundingBox()).x<(await bar.getByLabel('Clean Reader articles').boundingBox()).x,path+' workspace trigger should be left');await trigger.click();
    const menu=bar.getByRole('navigation',{name:'Workspace destinations'});await menu.waitFor();
    await menu.getByRole('link',{name:'Manage sources',exact:true}).waitFor();if(shots&&path==='/reading')await page.screenshot({path:shots+'/workspace-navigation-'+width+'-'+theme+'.png'});
    assert.ok(await menu.getByRole('link',{name:'Downloads',exact:true}).isVisible());
    await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
   }
  }
  await page.goto(origin+'/article/1');await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
  assert.equal(await page.getByRole('navigation',{name:'Reading tabs'}).isVisible(),false);
  await page.goto(origin+'/book/10');await page.getByRole('heading',{name:'Fictional book',exact:true}).waitFor();
  assert.equal(await page.getByRole('navigation',{name:'Reading tabs'}).isVisible(),false);
  await page.goto(origin+'/about');assert.equal(await page.getByRole('navigation',{name:'Reading tabs'}).count(),0);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log(width,theme,targets.length,'workspace pages, navigation, editorial typography and immersive reader/public boundaries passed');
  await ctx.close();
 }
 for(const width of [320,390,768,1440]){
  const {ctx,page,external,errors,media}=await profile(width,'dark');
  await page.goto(origin+'/article/1');await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
  const play=page.getByRole('button',{name:'Play episode in background'});await play.waitFor();assert.equal(media.length,0);
  await play.click();const player=page.getByRole('region',{name:'Podcast player'});await player.waitFor();
  await page.waitForFunction(()=>{const a=document.querySelector('audio[hidden]');return a&&!a.paused&&a.currentTime>0.2&&a.duration>0;});
  assert.ok(media.length>=1);
  assert.ok((await player.boundingBox()).height<=108,'mini podcast too tall');
  await player.getByRole('button',{name:'Expand podcast details'}).click();
  const details=player.getByRole('group',{name:'Podcast details'});await details.waitFor();await details.getByRole('heading',{name:article.title}).waitFor();
  await details.getByRole('button',{name:'Skip forward 15 seconds'}).click();
  await page.waitForFunction(()=>{const a=document.querySelector('audio[hidden]');return a&&!a.seeking&&a.currentTime>=14.9;});
  await details.getByRole('button',{name:'Skip back 15 seconds'}).click();
  await player.getByLabel('Podcast speed',{exact:true}).selectOption('1.5');
  assert.equal(await page.evaluate(()=>document.querySelector('audio[hidden]').playbackRate),1.5);
  if(shots&&width===390)await page.screenshot({path:shots+'/podcast-expanded.png'});
  await details.getByRole('button',{name:'Collapse podcast details'}).click();await details.waitFor({state:'hidden'});
  const before=await page.evaluate(()=>document.querySelector('audio[hidden]').currentTime);
  await page.getByRole('button',{name:'Back to the article list'}).click();await page.waitForURL(origin+'/');
  await page.waitForFunction(t=>{const a=document.querySelector('audio[hidden]');return a&&!a.paused&&a.currentTime>t;},before);
  if(width<=860){const nav=page.getByRole('navigation',{name:'Reading tabs'});await nav.waitFor();assert.ok((await player.boundingBox()).y+(await player.boundingBox()).height<=(await nav.boundingBox()).y+1,'podcast overlaps tabs');await nav.getByRole('link',{name:'My reading'}).click();await page.waitForURL(origin+'/reading');}
  assert.ok(await player.isVisible());
  if(shots&&width===390)await page.screenshot({path:shots+'/podcast-mini-workspace.png'});
  await player.getByRole('button',{name:'Pause podcast'}).click();assert.equal(await page.evaluate(()=>document.querySelector('audio[hidden]').paused),true);
  await player.getByRole('button',{name:'Play podcast'}).click();await page.waitForFunction(()=>!document.querySelector('audio[hidden]').paused);
  await page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));await player.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>document.querySelector('audio[hidden]').hasAttribute('src')),false);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log(width,'podcast mini and expanded view, seeking, speed, client navigation, no tabs overlap, pause/play, sign-out passed');
  await ctx.close();
 }
 const nonadmin=await profile(390,'light',false);
 await nonadmin.page.goto(origin+'/reading');await nonadmin.page.getByLabel('Navigate workspace').click();
 const nav=nonadmin.page.getByRole('navigation',{name:'Workspace destinations'});await nav.waitFor();
 await nonadmin.page.waitForTimeout(200);assert.equal(await nav.getByRole('link',{name:'Manage sources',exact:true}).count(),0);assert.equal(await nav.getByRole('link',{name:'Add article',exact:true}).count(),0);
 await nonadmin.ctx.close();console.log('Non-admin navigation excludes management actions.');
 const d=await profile(390,'light',true,false,true);
 await d.page.goto(origin+'/article/1');await d.page.getByRole('button',{name:'Listen',exact:true}).click();
 const device=d.page.getByRole('region',{name:'Read aloud'});await device.waitFor();
 assert.ok((await device.boundingBox()).height<=100);
 await device.getByRole('button',{name:'Voice settings'}).click();await device.getByRole('group',{name:'Device voice settings'}).waitFor();
 assert.equal(await device.getByLabel('Voice',{exact:true}).locator('option').count(),2); // placeholder and local voice only
 await device.getByRole('button',{name:'Preview voice'}).click();await d.page.waitForFunction(()=>window.__voicesUsed.length>0);
 assert.ok((await d.page.evaluate(()=>window.__voicesUsed)).every(v=>v==='fixture-local'));
 await d.page.evaluate(()=>window.dispatchEvent(new Event('reader:private-cleared')));await device.waitFor({state:'hidden'});
 assert.deepEqual(d.external,[]);assert.deepEqual(d.errors,[]);await d.ctx.close();
 console.log('Device voice options and preview remain strictly local; sign-out closes narration.');
} finally{await browser.close();}
