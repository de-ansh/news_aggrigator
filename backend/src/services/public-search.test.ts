import {test} from 'node:test';
import assert from 'node:assert/strict';
import {searchPublicWeb} from './public-search.js';

test('uses documented keyless search, requests metadata only, and never returns raw content', async () => {
  const result = await searchPublicWeb('public title abcdef123456', async (url, init) => {
    assert.equal(url,'https://api.tavily.com/search');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('X-Tavily-Access-Mode'),'keyless');
    assert.equal(headers.get('Authorization'),null);
    assert.equal(init?.redirect,'error');
    const body=JSON.parse(String(init?.body));
    assert.equal(body.query,'public title abcdef123456');
    for(const field of ['include_raw_content','include_answer','include_images','auto_parameters']) assert.equal(body[field],false);
    assert.equal(body.max_results,8);
    return Response.json({results:[{title:'Title',url:'https://example.com/story',content:'Public snippet',raw_content:'SENSITIVE_RAW'},null,{}]});
  },'');
  assert.deepEqual(result,{status:'completed',hits:[{title:'Title',url:'https://example.com/story',snippet:'Public snippet'}]});
});

test('keyed mode uses only authorization, rate limits and bad responses fail closed', async () => {
  const rate = await searchPublicWeb('title', async (_, init) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('Authorization'),'Bearer synthetic-key');
    assert.equal(headers.get('X-Tavily-Access-Mode'),null);
    return new Response('do not expose vendor message',{status:429});
  },'synthetic-key');
  assert.deepEqual(rate,{status:'rate_limited',hits:[]});
  for (const body of ['not JSON',JSON.stringify({results:'wrong'}),'x'.repeat(256001)]) {
    const r = await searchPublicWeb('title',async () => new Response(body),'');
    assert.deepEqual(r,{status:'unavailable',hits:[]});
  }
});
