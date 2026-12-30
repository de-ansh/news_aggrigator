/** Two real browser contexts, disposable SQLite/Fastify progress fixture, zero production requests. */
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.READER_PROGRESS_PLAYWRIGHT||'playwright');
const origin=process.env.READER_PROGRESS_ORIGIN||'http://127.0.0.1:43230';
const api=process.env.READER_PROGRESS_API||'http://127.0.0.1:43231';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);assert.match(api,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({executablePath:process.env.READER_PROGRESS_CHROMIUM||undefined,headless:true,args:['--disable-background-networking']});
function scrollFraction(page,f){return page.evaluate(f=>{const a=document.querySelector('article'),b=a.getBoundingClientRect();window.scrollTo({top:window.scrollY+b.top+f*b.height-window.innerHeight,behavior:'instant'});},f);}
async function progress(page){const response=await page.request.get(origin+'/api/articles/1/progress');assert.ok(response.ok());return (await response.json()).progress;}
async function awaitFraction(page,target){for(let i=0;i<60;i++){const p=await progress(page);if(p&&Math.abs(p.fraction-target)<.035)return p;await page.waitForTimeout(250);}throw Error('Progress did not reach '+target+': '+JSON.stringify(await progress(page)));}
try{
 const desktop=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 const mobile=await browser.newContext({viewport:{width:390,height:850},serviceWorkers:'block',reducedMotion:'reduce'});
 const external=[],errors=[];
 for(const context of [desktop,mobile])await context.route('**/*',r=>{if(r.request().url().startsWith(origin+'/'))return r.continue();external.push(r.request().url());return r.abort();});
 const a=await desktop.newPage(),b=await mobile.newPage();
 for(const page of [a,b])page.on('pageerror',e=>errors.push(e.message));
 await a.goto(origin+'/article/1');await a.getByRole('heading',{name:'How reliable systems remember progress'}).waitFor();await a.waitForTimeout(1000);assert.equal(await progress(a),null);
 await scrollFraction(a,.42);const first=await awaitFraction(a,.42);assert.ok(first.anchor!==null&&/^[a-f0-9]{64}$/.test(first.contentHash));
 // Focus and typography reflows must never write a different server cursor, even on pagehide after suppression expires.
 await a.getByLabel('More actions',{exact:true}).click();await a.locator('details[open]').getByRole('button',{name:'Focus mode',exact:true}).click();
 const exit=a.getByRole('button',{name:'Exit focus mode'});await exit.waitFor();
 await a.getByRole('button',{name:'Reading settings'}).click();const settings=a.getByRole('dialog',{name:'Reading settings'});await settings.waitFor();
 await settings.getByRole('group',{name:'Width'}).getByRole('button',{name:'Wide'}).click();
 await settings.getByRole('group',{name:'Spacing'}).getByRole('button',{name:'Loose'}).click();
 await a.keyboard.press('Escape');await settings.waitFor({state:'hidden'});
 await a.waitForTimeout(2200);await a.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await a.waitForTimeout(500);
 assert.equal((await progress(a)).revision,first.revision,'layout change must not create a server revision');
 await a.getByRole('button',{name:'Reading settings'}).click();await settings.waitFor();
 await settings.getByRole('group',{name:'Width'}).getByRole('button',{name:'Normal'}).click();
 await settings.getByRole('group',{name:'Spacing'}).getByRole('button',{name:'Normal'}).click();await a.keyboard.press('Escape');await exit.click();
 await a.waitForTimeout(2200);await a.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await a.waitForTimeout(500);
 assert.equal((await progress(a)).revision,first.revision,'leaving Focus must not create a server revision');
 // Another browser uses the real synced home card.
 await b.goto(origin+'/');const card=b.getByRole('region',{name:'Continue reading'});await card.waitFor();
 assert.equal(await card.getByText('How reliable systems remember progress').isVisible(),true);
 assert.equal(await card.getByText('42% read',{exact:false}).isVisible(),true);await card.getByRole('link',{name:'Resume',exact:false}).click();await b.waitForURL(origin+'/article/1');await b.waitForFunction(()=>scrollY>100);await b.waitForTimeout(2200);
 assert.equal((await progress(b)).revision,first.revision,'opening a saved cursor must not write over it');
 await scrollFraction(b,.7);const second=await awaitFraction(b,.7);assert.ok(second.revision>first.revision);
 await a.evaluate(()=>window.dispatchEvent(new Event('focus')));await a.getByText('Reading position changed on another device',{exact:false}).waitFor();await a.getByRole('button',{name:'Go there'}).click();await a.waitForTimeout(2200);
 assert.equal((await progress(b)).revision,second.revision);
 await desktop.setOffline(true);await scrollFraction(a,.25);await a.waitForTimeout(1800);
 const journal=await a.evaluate(()=>JSON.parse(localStorage.getItem('reader.articleProgress.v1')));const entry=journal.entries.find(x=>x.id===1);assert.ok(entry.dirty&&Math.abs(entry.position.fraction-.25)<.035);
 await scrollFraction(b,.8);const third=await awaitFraction(b,.8);await desktop.setOffline(false);
 await a.getByText('Reading position changed on another device',{exact:false}).waitFor();assert.ok(Math.abs((await progress(b)).fraction-.8)<.035);
 await a.getByRole('button',{name:'Keep this spot'}).click();const fourth=await awaitFraction(b,.25);assert.ok(fourth.revision>third.revision);
 await a.getByRole('button',{name:/Start over/}).click();const reset=await awaitFraction(b,0);assert.ok(reset.revision>fourth.revision);
 await b.goto(origin+'/');await b.getByRole('heading',{name:'Latest articles'}).waitFor();await b.waitForTimeout(1000);assert.equal(await b.getByRole('region',{name:'Continue reading'}).isVisible(),false);
 await a.getByRole('button',{name:/^Contents/}).click();const outline=a.getByRole('dialog',{name:'In this article'});await outline.waitFor();await outline.getByRole('button',{name:'Conclusion'}).click();await a.waitForTimeout(2500);
 assert.equal((await progress(a)).revision,reset.revision);assert.equal((await progress(a)).fraction,0);
 assert.equal((await(await a.request.get(api+'/__fixture/read-calls')).json()).readCalls,0);
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);console.log('Real two-device resume, focus/typography non-writing, offline CAS, conflict choice, restart and source jump passed.');
}finally{await browser.close();}
