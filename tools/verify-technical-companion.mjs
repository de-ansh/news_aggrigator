// Synthetic browser fixture only: no real articles, user data or external requests.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.READER_COMPANION_PLAYWRIGHT || 'playwright');
const origin = process.env.READER_COMPANION_ORIGIN || 'http://127.0.0.1:43281';
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const quote='The cache miss caused a fetch from the origin server.';
const intro='RAG retrieves source material before generating a response.';
const unknown='Zorbulation is a fictional term.';
const paragraphs=[intro,unknown,...Array.from({length:25},(_,i)=>`Fictional section ${i}: the service handles requests in a predictable way.`),quote];
const article={id:1,source_id:1,guid:'fixture',title:'Fictional technical incident',canonical_url:'https://example.test/article',published_at:'2026-12-29T00:00:00Z',created_at:'2026-12-29T00:00:00Z',status:'extracted',lead_image:null,author:'Demo',word_count:900,is_read:0,is_starred:0,source_title:'Fictional Engineering',clean_html:paragraphs.map(p=>`<p>${p}</p>`).join(''),plain_text:paragraphs.join(' '),has_media:false,media_links:[],from_feed:false};
const browser=await chromium.launch({executablePath:process.env.READER_COMPANION_CHROMIUM||undefined,headless:true,args:['--disable-background-networking']});
try{
 for(const [width,height,models] of [[390,850,true],[768,900,false],[1440,900,true]]){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(),external=[],errors=[],asks=[];let lookups=0,marksRead=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin){external.push(u.origin);return route.abort();}
   if(!u.pathname.startsWith('/api/'))return route.continue();
   let data=[];
   if(u.pathname==='/api/articles/1')data=article;
   if(u.pathname==='/api/me')data={email:'reader@example.test',isAdmin:true};
   if(u.pathname==='/api/explain/status')data={enabled:models,simpler:models};
   if(u.pathname==='/api/articles/1/explain')data={mainPoint:[quote],keyTerms:['RAG','Zorbulation'],plain:null,evidence:[quote]};
   if(u.pathname==='/api/articles/1/ask'){
    const body=route.request().postDataJSON();asks.push(body);
    data={scope:body.passage?'passage':'article',refined:false,evidence:/cache miss/i.test(body.question)?[quote]:[]};
   }
   if(u.pathname==='/api/look-up')lookups++;
   if(u.pathname==='/api/articles/1/read')marksRead++;
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(origin+'/article/1');
  await page.getByRole('heading',{name:article.title}).waitFor();
  await page.locator('article p').first().waitFor();
  // Select just a known term, open local glossary, and inspect accessibility.
  const select=async (text, match)=>page.evaluate(({text,match})=>{
    const p=[...document.querySelectorAll('article p')].find(e=>e.textContent===text);
    const r=document.createRange();
    if(match){r.setStart(p.firstChild,0);r.setEnd(p.firstChild,match.length);}
    else r.selectNodeContents(p);
    const s=getSelection();s.removeAllRanges();s.addRange(r);document.dispatchEvent(new Event('selectionchange'));
  },{text,match});
  await select(intro,'RAG');
  const toolbar=page.getByRole('toolbar',{name:'Selected text'});
  await toolbar.getByRole('button',{name:'Define term'}).click();
  const def=page.getByRole('dialog',{name:'RAG'});
  await def.getByText('Retrieval-augmented generation retrieves',{exact:false}).waitFor();
  assert.equal(lookups,0);
  await page.keyboard.press('Escape');await def.waitFor({state:'hidden'});
  await select(unknown,'Zorbulation');
  await toolbar.getByRole('button',{name:'Define term'}).click();
  const unk=page.getByRole('dialog',{name:'Zorbulation'});
  await unk.getByText('No verified local definition',{exact:false}).waitFor();
  await unk.getByRole('button',{name:'Ask about this term in the article'}).click();
  let question=page.getByRole('dialog',{name:'Ask the source'});
  await question.getByLabel('Your question').waitFor();
  assert.match(await question.getByLabel('Your question').inputValue(),/Zorbulation/);
  await question.getByRole('button',{name:'Find evidence'}).click();
  await question.getByRole('heading',{name:'Not enough evidence'}).waitFor();
  await page.keyboard.press('Escape');await question.waitFor({state:'hidden'});
  await select(intro);
  await toolbar.getByRole('button',{name:'Ask about this'}).click();
  question=page.getByRole('dialog',{name:'Ask the source'});
  await question.getByRole('group',{name:'Question scope'}).getByRole('button',{name:'Selection'}).waitFor();
  await question.getByLabel('Your question').fill('What is unknown?');
  await question.getByRole('button',{name:'Find evidence'}).click();
  await question.getByRole('heading',{name:'Not enough evidence'}).waitFor();
  assert.equal(asks.at(-1).passage,intro);
  await question.getByRole('button',{name:'Whole article'}).click();
  await question.getByLabel('Your question').fill('Why did the cache miss?');
  await question.getByRole('button',{name:'Find evidence'}).click();
  await question.getByRole('heading',{name:'Related source evidence'}).waitFor();
  assert.equal(asks.at(-1).passage,undefined);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflow');
  const bounds=await question.boundingBox();
  assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1,'dialog overflow');
  await question.getByRole('button',{name:new RegExp(quote)}).click();
  await question.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Back to where you were'}).waitFor();
  await page.waitForFunction(()=>scrollY>100);
  assert.equal(marksRead,0,'source jump must not mark article read');
  await page.getByRole('button',{name:'Back to where you were'}).click();
  await page.getByRole('button',{name:models?'Explain':'Ask the source',exact:true}).click();
  if(models) await page.getByRole('dialog',{name:'Explain article'}).getByRole('button',{name:'Ask the source'}).click();
  question=page.getByRole('dialog',{name:'Ask the source'});
  await question.getByLabel('Your question').waitFor();
  const dialogButtons=question.getByRole('button');
  await dialogButtons.first().focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await question.evaluate(panel=>panel.contains(document.activeElement)),'keyboard escaped dialog');
  await page.keyboard.press('Escape');
  await question.waitFor({state:'hidden'});
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  assert.equal(lookups,0);
  console.log(width,'local glossary, unknown, source scope, exact jump, no external requests, no overflow passed');
  await ctx.close();
 }
}finally{await browser.close();}
