import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPublicSearch } from './public-search.js';
import { findMediumFreeVersion } from './medium.js';

const blank = { status: 'unavailable', hits: [] };
const query = 'public title abcdef123456';
const story = 'https://medium.com/@writer/this-is-a-fictional-public-story-abcdef123456';
const hit = { title: 'This is a fictional public story', url: 'https://writer.example.com/story', content: 'Public snippet' };

test('uses documented keyless Tavily search, requests metadata only, and ignores raw content', async () => {
  const search = createPublicSearch({ transport: async (url, init) => {
    assert.equal(url, 'https://api.tavily.com/search');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('X-Tavily-Access-Mode'), 'keyless');
    assert.equal(headers.get('Authorization'), null);
    assert.equal(init?.redirect, 'error');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.query, query);
    for (const field of ['include_raw_content', 'include_answer', 'include_images', 'auto_parameters']) assert.equal(body[field], false);
    assert.equal(body.max_results, 8);
    return Response.json({ results: [{ ...hit, raw_content: 'SENSITIVE_RAW' }, null, {}] });
  } });
  assert.deepEqual(await search(query), { status: 'completed', hits: [{ title: hit.title, url: hit.url, snippet: 'Public snippet' }] });
});

test('uses official Exa Lite with bounded highlights and no raw text; falls back to keyed Tavily if no exact link', async () => {
  const calls: string[] = [];
  const search = createPublicSearch({ exaKey: 'exa-test', tavilyKey: 'tavily-test',
    transport: async (url, init) => {
      calls.push(String(url));
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('X-Tavily-Access-Mode'), null);
      const body = JSON.parse(String(init?.body));
      assert.match(body.query, /this is a fictional public story.*abcdef123456/);
      assert.doesNotMatch(body.query, /private|source=|sk=|https:/);
      if (url === 'https://api.exa.ai/search') {
        assert.equal(headers.get('Authorization'), 'Bearer exa-test');
        assert.deepEqual(body.contents, { text: false, highlights: { maxCharacters: 500 } });
        assert.equal(body.type, 'lite');
        assert.equal(body.numResults, 8);
        return Response.json({ results: [{ ...hit, highlights: ['Public title match'], text: 'DO_NOT_IMPORT' }] });
      }
      assert.equal(url, 'https://api.tavily.com/search');
      assert.equal(headers.get('Authorization'), 'Bearer tavily-test');
      return Response.json({ results: [{ title: hit.title, url: story, content: 'Friend Link: https://medium.com/p/abcdef123456?sk=advertised' }] });
    } });
  const result = await findMediumFreeVersion(story + '?source=private-tracking#private-anchor',
    async () => { throw new Error('publisher blocked'); }, search);
  assert.deepEqual(calls, ['https://api.exa.ai/search', 'https://api.tavily.com/search']);
  assert.equal(result.status, 'indexed');
  assert.equal(result.friendLink, 'https://medium.com/p/abcdef123456?sk=advertised');
  assert.equal(result.candidates.length, 2);
  assert.equal(result.candidates[1].kind, 'title_match');
  assert.doesNotMatch(JSON.stringify(result), /DO_NOT_IMPORT|private-tracking|private-anchor/);
});

test('does not call fallback for an exact indexed Friend Link, never caches access-bearing URLs', async () => {
  let calls = 0;
  const search = createPublicSearch({ exaKey: 'test', transport: async url => {
    assert.equal(url, 'https://api.exa.ai/search'); calls++;
    return Response.json({ results: [{ title: hit.title, url: story + '?sk=advertised', highlights: ['Public link'] }] });
  } });
  for (let i = 0; i < 2; i++) {
    const result = await findMediumFreeVersion(story, async () => ({ html: '<article>Preview</article>' }), search);
    assert.equal(result.status, 'indexed');
    assert.equal(result.friendLink, story + '?sk=advertised');
  }
  assert.equal(calls, 2);
});

test('falls back on rate limits and honors Retry-After across different lookups', async () => {
  let clock = 1000;
  let exaCalls = 0, tavilyCalls = 0;
  const search = createPublicSearch({ exaKey: 'test', now: () => clock, transport: async url => {
    if (url === 'https://api.exa.ai/search') {
      exaCalls++;
      if (exaCalls === 1) return new Response('never expose', { status: 429, headers: { 'Retry-After': '900' } });
      return Response.json({ results: [{ title: hit.title, url: hit.url }] });
    }
    tavilyCalls++;
    return Response.json({ results: [{ ...hit }] });
  } });
  assert.equal((await search(query)).status, 'completed');
  assert.equal((await search(query + '2')).status, 'completed');
  clock += 899000;
  assert.equal((await search(query + '3')).status, 'completed');
  assert.equal(exaCalls, 1);
  assert.equal(tavilyCalls, 3);
  clock += 1001;
  assert.equal((await search(query + '4')).status, 'completed');
  assert.equal(exaCalls, 2);
  assert.equal(tavilyCalls, 3);
});

test('returns a distinct limit status when neither index can complete and retains unverified candidates', async () => {
  const search = createPublicSearch({ exaKey: 'test', transport: async url => url === 'https://api.exa.ai/search'
    ? Response.json({ results: [{ title: hit.title, url: hit.url }] })
    : new Response('secret response', { status: 429 }) });
  const result = await findMediumFreeVersion(story, async () => { throw new Error('blocked'); }, search);
  assert.equal(result.status, 'candidates');
  assert.equal(result.searchStatus, 'rate_limited');
  assert.equal(result.friendLink, null);
  assert.equal(result.candidates[0].kind, 'title_match');
  assert.doesNotMatch(JSON.stringify(result), /secret response/);
});

test('caches ordinary hits and empty results briefly; deduplicates concurrent lookups', async () => {
  let clock = 0, calls = 0;
  const search = createPublicSearch({ mode: 'tavily', now: () => clock, transport: async (_, init) => {
    calls++;
    const body = JSON.parse(String(init?.body));
    await new Promise(resolve => setTimeout(resolve, 5));
    return Response.json({ results: body.query === 'empty' ? [] : [hit] });
  } });
  const same = await Promise.all([search(query), search(query), search(query)]);
  assert.equal(calls, 1);
  assert.deepEqual(same[0], same[1]);
  await search(query);
  assert.equal(calls, 1);
  await search('empty');
  await search('empty');
  assert.equal(calls, 2);
  clock += 121000;
  await search('empty');
  await search(query);
  assert.equal(calls, 3);
  clock += 15 * 60000;
  await search(query);
  assert.equal(calls, 4);
});

test('limits provider calls to six per minute and two concurrent requests', async () => {
  let clock = 0, calls = 0;
  const search = createPublicSearch({ mode: 'tavily', now: () => clock, transport: async () => {
    calls++;
    await new Promise(resolve => setTimeout(resolve, 5));
    return Response.json({ results: [] });
  } });
  const simultaneous = await Promise.all([search('1'), search('2'), search('3')]);
  assert.equal(simultaneous.filter(r => r.status === 'rate_limited').length, 1);
  for (let i = 4; i <= 7; i++) assert.equal((await search(String(i))).status, 'completed');
  assert.equal((await search('8')).status, 'rate_limited');
  assert.equal(calls, 6);
  clock = 60001;
  assert.equal((await search('8')).status, 'completed');
  assert.equal(calls, 7);
});

test('explicit provider selection and invalid configuration fail closed; malformed and oversized responses are unavailable', async () => {
  for (const mode of ['off', 'unknown', 'exa']) {
    const search = createPublicSearch({ mode, transport: async () => { assert.fail('no provider request'); } });
    assert.deepEqual(await search(query), blank);
  }
  for (const body of ['not JSON', JSON.stringify({ results: 'wrong' }), 'x'.repeat(256001)]) {
    const search = createPublicSearch({ mode: 'tavily', transport: async () => new Response(body) });
    assert.deepEqual(await search(query), blank);
  }
  const keyed = createPublicSearch({ mode: 'tavily', tavilyKey: 'synthetic-key', transport: async (url, init) => {
    assert.equal(url, 'https://api.tavily.com/search');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer synthetic-key');
    return new Response('do not expose provider response', { status: 429 });
  } });
  assert.deepEqual(await keyed(query), { status: 'rate_limited', hits: [] });
});

test('primary and secondary snippets from same source survive fallback and retain matching provenance', async () => {
  const search = createPublicSearch({ exaKey: 'test', transport: async url => Response.json({
    results: [{ title: hit.title, url: story,
      ...(url === 'https://api.exa.ai/search' ? { highlights: ['No matching link'] } :
        { content: 'Friend Link: https://medium.com/p/abcdef123456?sk=example' }) }],
  }) });
  const result = await findMediumFreeVersion(story, async () => { throw new Error('403'); }, search);
  assert.equal(result.friendLink, 'https://medium.com/p/abcdef123456?sk=example');
  assert.equal(result.status, 'indexed');
});
