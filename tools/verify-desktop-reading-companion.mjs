// Fictional article fixture, no production, publisher or user content access.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.READER_DESKTOP_PLAYWRIGHT||'playwright');
const origin=process.env.READER_DESKTOP_ORIGIN||'http://127.0.0.1:43258';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.READER_DESKTOP_CHROMIUM||undefined,args:['--disable-background-networking']});
const shots=process.env.READER_DESKTOP_SCREENSHOTS;if(shots)await mkdir(shots,{recursive:true});
const title='How resilient engineering systems preserve work under changing conditions and recover from interruptions when a routine maintenance task triggers a surprising chain of failures';
const prose='This synthetic example illustrates durable work, well-defined boundaries and a straightforward recovery path. A reader should be able to follow the argument without unnecessary distractions.';
const headings=['Make the boundary explicit','Choose a stable checkpoint','Test the recovery path','Review the tradeoffs'];
const paragraph='<p>'+prose+'</p>';
const article=(outline)=>({id:1,source_id:1,guid:'fixture',title,source_title:'Fictional Engineering',canonical_url:'https://example.test/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:'Fictional author',word_count:1800,is_read:0,is_starred:0,clean_html:paragraph.repeat(4)+(outline?headings.map(h=>'<h2>'+h+'</h2>'+paragraph.repeat(6)).join(''):paragraph.repeat(20)),plain_text:prose.repeat(28),from_feed:false,has_media:false,media_links:[]});
try{
 for(const [width,height,theme,hasOutline] of [[390,850,'light',true],[768,900,'light',true],[1024,850,'light',true],[1280,850,'light',true],[1440,900,'dark',true],[2048,1129,'light',false],[2048,1129,'light',true]]){
  const ctx=await browser.newContext({viewport:{width,height},colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(),external=[],errors=[];let reads=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==origin){external.push(u.origin);return route.abort();}
   if(!u.pathname.startsWith('/api/'))return route.continue();
   const body=u.pathname==='/api/articles/1'?article(hasOutline):u.pathname==='/api/me'?{email:'reader@example.test',isAdmin:true}:u.pathname==='/api/explain/status'?{enabled:true,simpler:true}:u.pathname==='/api/reading/audio/voices'?{neural:true}:u.pathname==='/api/articles/1/read'?(reads++,{ok:true}):[];
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  });
  await page.goto(origin+'/article/1');await page.getByRole('heading',{name:title,exact:true}).waitFor();
  await page.locator('article p').first().waitFor();
  const rail=page.getByRole('complementary',{name:'Reading companion'});
  assert.equal(await rail.isVisible(),width>=1200);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'horizontal overflow');
  if(width>=1200){
    const main=page.locator('main'),canvas=page.locator('article');
    const initial=await main.boundingBox(),side=await rail.boundingBox(),measure=await canvas.boundingBox();
    assert.ok(side.x>=initial.x+initial.width&&side.x+side.width<=width+1,'companion overlaps text or clips');
    assert.ok(measure.width>770&&measure.width<(width>=1600?1380:840),'desktop default should use more width');
    const header=await page.getByRole('heading',{name:title,exact:true}).boundingBox();
    assert.ok(header.height<200,'long article title occupies too much space');
    assert.ok(measure.y<440,'article content should begin in the upper part of the viewport');
    assert.ok(initial.x>0);
    await rail.getByText('Reading progress',{exact:true}).waitFor();
    if(shots)await page.screenshot({path:shots+`/desktop-${width}-${hasOutline?'outline':'plain'}-${theme}.png`});
    if(hasOutline){
      const sections=rail.getByRole('navigation',{name:'Article sections'});await sections.waitFor();
      assert.equal(await sections.getByRole('button').count(),headings.length);
      const before=await page.evaluate(()=>scrollY);
      const target=sections.getByRole('button',{name:headings[1],exact:true});
      await target.click();await page.waitForFunction(h=>{const e=[...document.querySelectorAll('article h2')].find(x=>x.textContent===h);return e&&e.getBoundingClientRect().top<150&&e.getBoundingClientRect().top>=0;},headings[1]);
      await page.waitForFunction(()=>document.querySelector('[aria-label="Article sections"] button[aria-current="location"]')?.textContent==='Choose a stable checkpoint');
      assert.ok((await rail.boundingBox()).y>=60,'rail collided with toolbar');
      assert.equal(reads,0,'outline jump marked article read');
      const back=page.getByRole('group',{name:'Back after a jump'}).getByRole('button',{name:/Back to where you were/});await back.click();
      await page.waitForFunction(y=>Math.abs(scrollY-y)<3,before);
    }else assert.equal(await rail.getByRole('navigation',{name:'Article sections'}).count(),0);
    await rail.getByRole('button',{name:'Open notes and highlights'}).click();await page.getByRole('heading',{name:'Notes & bookmarks'}).waitFor();await page.getByRole('button',{name:'Close notes'}).click();
    const settings=page.getByRole('button',{name:'Reading settings'});await settings.click();
    const panel=page.getByRole('dialog',{name:'Reading settings'});await panel.waitFor();
    await panel.getByRole('group',{name:'Width'}).getByRole('button',{name:'Wide'}).click();
    const wide=await canvas.boundingBox();assert.ok(wide.width>measure.width+(width>=1760?25:65),'width setting ignored');
    assert.ok((await rail.boundingBox()).x>=wide.x+wide.width,'wide setting overlaps companion');
    await panel.getByRole('group',{name:'Width'}).getByRole('button',{name:'Narrow'}).click();
    assert.ok((await canvas.boundingBox()).width<measure.width-200,'narrow width should stay compact');
    await panel.getByRole('group',{name:'Width'}).getByRole('button',{name:'Normal'}).click();await page.keyboard.press('Escape');
    const textMeasure=await canvas.boundingBox();assert.ok(Math.abs(textMeasure.width-measure.width)<2);
    // Enter focus from the existing toolbar; article width and reading measure stay stable.
    await page.getByLabel('More actions').click();await page.locator('details[open]').getByRole('button',{name:'Focus mode',exact:true}).click();
    await page.getByRole('button',{name:'Exit focus mode'}).waitFor();await rail.waitFor({state:'hidden'});
    if(width<1600)assert.ok(Math.abs((await canvas.boundingBox()).width-measure.width)<2);else assert.ok((await canvas.boundingBox()).width<measure.width,'Focus should restore a comfortable centered measure');
    await page.getByRole('button',{name:'Exit focus mode'}).click();await rail.waitFor();
  }
  assert.equal(reads,0);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log(width,theme,hasOutline?'outline':'no outline','rail visibility, text width, no overlap, focus, navigation and private notes passed');
  await ctx.close();
 }
}finally{await browser.close();}
