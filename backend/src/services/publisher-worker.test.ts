import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {workerParseRss,workerReadPage,workerClean,stopPublisherWorker,runPublisherTask,PublisherWorkerError} from './publisher-worker-client.js';
import {ENGINEERING_SECTION} from '../sources/engineering-2026.js';
after(stopPublisherWorker);

test('real worker parses a large publisher archive with the cap before media parsing; API event loop stays responsive',async()=>{
  const n=1492;
  const xml='<?xml version="1.0"?><rss version="2.0"><channel><title>Fixture</title><link>https://example.com</link><description>Fixture</description>'+
    Array.from({length:n},(_,i)=>`<item><title>Engineering ${i}</title><link>https://example.com/${i}</link><guid>fixture-${i}</guid><pubDate>${new Date(1700000000000+i*3600000).toUTCString()}</pubDate><description>&lt;p&gt;Fixture article &lt;img src="/image.png"&gt;&lt;/p&gt;</description></item>`).join('')+'</channel></rss>';
  let ticks=0,maxDelay=0,last=performance.now();
  const ticker=setInterval(()=>{const now=performance.now();maxDelay=Math.max(maxDelay,now-last);last=now;ticks++},20);
  try{
    const entries=await workerParseRss(xml,'https://example.com/rss',ENGINEERING_SECTION);
    assert.equal(entries.length,30);assert.equal(entries[0].guid,'fixture-1491');assert.equal(entries.at(-1)?.guid,'fixture-1462');
    assert.ok(ticks>=3,'worker must yield to the API event loop');
    // Use a generous machine-independent ceiling, far below the five-second production probe timeout.
    assert.ok(maxDelay<1500,`event-loop delay ${maxDelay}ms`);
    console.log('Worker heartbeat ticks',ticks,'max delay ms',Math.round(maxDelay));
  }finally{clearInterval(ticker)}
});
test('worker keeps SSRF and sanitization behavior identical',async()=>{
  for(const url of ['http://127.0.0.1/healthz','http://2130706433/api','http://169.254.169.254/latest/meta-data']){
    await assert.rejects(workerReadPage(url),/Unsafe publisher address/);
  }
  const content=await workerClean('<p>This is a public sample.</p><script>alert(1)</script><img src="/pic.png">','https://example.com/post');
  assert.equal(content.leadImage,'https://example.com/pic.png');
  assert.ok(!content.cleanHtml.includes('<script'));
  assert.match((await workerReadPage('https://example.com/test.mp3')).mediaLinks??'',/test\.mp3/);
});

test('worker deadline recycles the worker; the following task succeeds',async()=>{
  stopPublisherWorker();
  await assert.rejects(runPublisherTask({kind:'clean',html:'<p>fixture</p>',url:'https://example.com'},1),PublisherWorkerError);
  const next=await workerClean('<p>next item</p>','https://example.com');assert.equal(next.plainText,'next item');
});
