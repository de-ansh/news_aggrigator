import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mediumUrl, isPublicIPv4, parseMediumPage, readMediumPage, findAdvertisedFriendLink, freeVersionSearch, findMediumFreeVersion, matchPublicResults } from './medium.js';

const URL = 'https://medium.com/@example/a-story-012345abc678';
const PUBLICATION_URL = 'https://levelup.gitconnected.com/ai-agent-system-design-how-to-build-an-agent-as-a-distributed-system-ec6463cc4ac0';
const words = Array.from({length: 120}, (_, i) => 'testword' + i).join(' ');
const page = (extra = '', body = words) => `<html><head><title>Example</title>${extra}</head><body><article><h1>Example</h1><p>${body}</p><pre><code>const value = 1;</code></pre><figure><img data-src="https://images.example/photo.png"><figcaption>Sample</figcaption></figure></article></body></html>`;

test('Medium URLs stay on the exact publisher and strip tokens from the canonical link', () => {
  const parsed = mediumUrl(URL + '?sk=authorized&source=rss#anchor');
  assert.equal(parsed.canonical, URL);
  assert.equal(parsed.url.href, URL + '?sk=authorized');
  for (const bad of [
    'http://medium.com/p/012345abc678', 'https://medium.com.evil.test/p/012345abc678',
    'https://user@medium.com/p/012345abc678', 'https://medium.com:9000/p/012345abc678',
    'https://levelup.gitconnected.com.evil.test/p/012345abc678', 'https://evil.levelup.gitconnected.com/p/012345abc678', 'https://levelup.gitconnected.com:8443/p/012345abc678',
    'https://127.0.0.1/p/012345abc678', 'https://medium.com/signin', 'https://medium.com@evil.test/p/012345abc678',
  ]) assert.throws(() => mediumUrl(bad));
  assert.equal(mediumUrl('https://publication.medium.com/p/012345abc678').id, '012345abc678');
});

test('network destinations must be globally routable IPv4', () => {
  for (const ip of ['127.0.0.1','10.0.0.1','0.0.0.0','169.254.169.254','192.168.1.1','172.16.0.1','100.64.0.1','198.18.0.1','192.0.2.1','203.0.113.1','224.0.0.1','::1','::ffff:127.0.0.1']) assert.equal(isPublicIPv4(ip), false, ip);
  assert.equal(isPublicIPv4('8.8.8.8'), true);
});

test('open article keeps ordinary body, code and images', () => {
  const result = parseMediumPage(page('<script type="application/ld+json">{"@type":"Article","isAccessibleForFree":true}</script>'), URL);
  assert.match(result.content, /testword119/);
  assert.match(result.content, /const value = 1/);
  assert.match(result.content, /https:\/\/images.example\/photo.png/);
});

test('member-only pages, sign-in pages and hidden text are not extracted', () => {
  assert.throws(() => parseMediumPage(page('<script type="application/ld+json">{"@graph":[{"isAccessibleForFree":false}]}</script>'), URL), /requires access/);
  assert.throws(() => parseMediumPage(page('', 'Member-only story. ' + words), URL), /requires access/);
  assert.throws(() => parseMediumPage('<html><body>Sign in to continue reading</body></html>', URL), /incomplete/);
  const r = parseMediumPage(page('', words + '<span hidden>SECRET_HIDDEN</span><script>SECRET_SCRIPT</script>'), URL);
  assert.doesNotMatch(r.content, /SECRET_HIDDEN|SECRET_SCRIPT/);
});

test('redirects cannot leave Medium or change the story, and friend-token is only in the request', async () => {
  const seen: string[] = [];
  const r = await readMediumPage(URL + '?sk=access', async u => {
    seen.push(u.href);
    return { html: page() };
  });
  assert.equal(seen[0], URL + '?sk=access');
  assert.equal(r.canonical, URL);
  for (const redirect of ['https://evil.test/p/012345abc678','https://medium.com/p/111111111111','http://medium.com/p/012345abc678']) {
    let calls = 0;
    await assert.rejects(readMediumPage(URL, async () => { calls++; return { redirect }; }));
    assert.equal(calls, 1);
  }
});


test('only visibly advertised same-story Friend Links are returned, not guesses, unrelated links or mirrors', () => {
  const url = URL;
  const html = '<article><p>Non Members can read <a href="https://medium.com/p/012345abc678?sk=author-key">here for free</a></p></article>';
  assert.equal(findAdvertisedFriendLink(html, url), 'https://medium.com/p/012345abc678?sk=author-key');
  for (const bad of [
    '<article><p>Read for free <a href="https://medium.com/p/111111111111?sk=key">here</a></p></article>',
    '<article><p>Read for free <a href="https://freedium.example/p/012345abc678?sk=key">here</a></p></article>',
    '<article><p hidden>Read for free <a href="https://medium.com/p/012345abc678?sk=hidden">here</a></p></article>',
    '<article><p>Related <a href="https://medium.com/p/012345abc678?sk=unadvertised">link</a></p></article>',
  ]) assert.equal(findAdvertisedFriendLink(bad,url),null);
  assert.doesNotMatch(freeVersionSearch(url+'?sk=private-key'),/private-key|sk=/);
});

test('a blocked publisher runs public search and returns a manual fallback if no match', async () => {
  let calls = 0;
  let searched = 0;
  const result = await findMediumFreeVersion(URL, async () => {calls++; throw new Error('403');}, async () => {searched++; return {status:'completed',hits:[]};});
  assert.equal(searched,1);
  assert.equal(result.searchStatus,'completed');
  assert.equal(result.status,'unavailable');
  assert.equal(result.friendLink,null);
  assert.equal(calls,1);
  assert.match(result.searchUrl,/https:\/\/www.google.com\/search\?q=/);
});

test('Level Up Coding URLs and same-story publisher redirects are supported without relaxing access checks', async () => {
  assert.equal(mediumUrl(PUBLICATION_URL + '?sk=key#section').canonical, PUBLICATION_URL);
  assert.equal(mediumUrl(PUBLICATION_URL + '?sk=key').id, 'ec6463cc4ac0');
  const main = 'https://medium.com/gitconnected/ai-agent-system-design-how-to-build-an-agent-as-a-distributed-system-ec6463cc4ac0';
  const seen: string[] = [];
  const parsed = await readMediumPage(main, async u => {
    seen.push(u.href);
    return u.hostname === 'medium.com' ? {redirect: PUBLICATION_URL} : {html: page()};
  });
  assert.deepEqual(seen, [main, PUBLICATION_URL]);
  assert.equal(parsed.canonical, PUBLICATION_URL);
  const result = await findMediumFreeVersion(PUBLICATION_URL, async () => ({html: '<article><p>Non Members can read <a href="https://medium.com/p/ec6463cc4ac0?sk=author-key">here for free</a></p></article>'}));
  assert.equal(result.status, 'found');
  assert.equal(result.friendLink, 'https://medium.com/p/ec6463cc4ac0?sk=author-key');
  assert.doesNotMatch(result.searchUrl, /author-key/);
  await assert.rejects(readMediumPage(PUBLICATION_URL, async () => ({html:page('', 'Member-only story. ' + words)})), /requires access/);
  let calls = 0;
  await assert.rejects(readMediumPage(PUBLICATION_URL, async () => {calls++; return {redirect:'https://levelup.gitconnected.com.evil.test/p/ec6463cc4ac0'};}));
  assert.equal(calls, 1);
});

test('automatically discovers an indexed same-story Friend Link and exact-title possible copy from public results', async () => {
  let searched = 0;
  const title = 'AI Agent System Design: How to Build an Agent as a Distributed System';
  const r = await findMediumFreeVersion(PUBLICATION_URL + '?source=private-tracking#private-anchor',
    async () => {throw new Error('403');}, async q => {
      searched++;
      assert.match(q,/ai agent system design.*ec6463cc4ac0/);
      assert.doesNotMatch(q,/private|https:|source=|sk=/);
      return {status:'completed',hits:[
        {title,url:PUBLICATION_URL,snippet:'Non Members can read here for free: [Friend Link](https://medium.com/@author/ec6463cc4ac0?sk=public-example)'},
        {title,url:'https://author.example.com/article?tracking=secret',snippet:'Public cross-post candidate'},
        {title,url:'https://freedium.example.com/story',snippet:'Mirror'},
        {title,url:'https://127.0.0.1/article',snippet:'Internal'},
        {title,url:'https://medium.com/p/111111111111?sk=bad',snippet:'Unrelated'},
        {title:'Something else',url:'https://author.example.com/other',snippet:'Different title'},
      ]};
    });
  assert.equal(searched,1);
  assert.equal(r.status,'indexed');
  assert.equal(r.friendLink,'https://medium.com/@author/ec6463cc4ac0?sk=public-example');
  assert.equal(r.candidates.length,2);
  assert.equal(r.candidates[1].url,'https://author.example.com/article');
  assert.equal(r.candidates[1].kind,'title_match');
  assert.doesNotMatch(JSON.stringify(r),/private|tracking|freedium|127.0.0.1|sk=bad/);
});

test('never guesses a Friend Link or trusts excerpts from unknown sources as author evidence', async () => {
  const title = 'AI Agent System Design: How to Build an Agent as a Distributed System';
  const r = matchPublicResults(PUBLICATION_URL, [
    {title,url:PUBLICATION_URL,snippet:'Non Members can read here for free (no URL)'},
    {title,url:PUBLICATION_URL,snippet:'Read for free https://medium.com/p/111111111111?sk=wrong'},
    {title,url:PUBLICATION_URL,snippet:'Read for free https://evil.example.com/p/ec6463cc4ac0?sk=bad'},
    {title,url:'https://third-party.example.com/author-post',snippet:'Read for free https://medium.com/p/ec6463cc4ac0?sk=untrusted'},
  ]);
  assert.equal(r.length,1);
  assert.equal(r[0].kind,'title_match');
  assert.doesNotMatch(JSON.stringify(r),/sk=/);
});

test('provided Friend Links do not leave the browser flow or invoke a search; rate limit is distinct from no match', async () => {
  const direct = await findMediumFreeVersion(PUBLICATION_URL+'?sk=private', async () => {assert.fail('publisher fetched');}, async () => {assert.fail('search called');});
  assert.equal(direct.status,'provided'); assert.equal(direct.searchStatus,'not_needed');
  assert.doesNotMatch(direct.searchUrl,/private/);
  const r = await findMediumFreeVersion(PUBLICATION_URL, async () => {throw new Error('blocked');}, async () => ({status:'rate_limited',hits:[]}));
  assert.equal(r.searchStatus,'rate_limited'); assert.equal(r.friendLink,null);
});
