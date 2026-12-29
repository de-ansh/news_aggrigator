import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findFeed, opmlFor, sourcesInOpml } from './find-feed.js';

const rss = (title: string) => `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title><item><title>Post</title><link>https://example.com/p</link></item></channel></rss>`;
const site = (pages: Record<string, { body: string; type?: string }>) => {
  const asked: string[] = [];
  const get = async (url: string) => {
    asked.push(url);
    const p = pages[url];
    return p ? new Response(p.body, { headers: { 'content-type': p.type ?? 'text/html' } }) : new Response('nope', { status: 404 });
  };
  return { get, asked };
};

test('finding a feed from a site’s address: the page’s own feed link first', async () => {
  const { get } = site({
    'https://stripe.com/blog': { body: '<html><head><link rel="alternate" type="application/rss+xml" title="Stripe Blog" href="/blog/feed.rss"></head></html>' },
    'https://stripe.com/blog/feed.rss': { body: rss('Stripe Blog'), type: 'application/rss+xml' },
  });
  assert.deepEqual(await findFeed('stripe.com/blog', get), { feed_url: 'https://stripe.com/blog/feed.rss', title: 'Stripe Blog' });
});

test('finding a feed: an address that already is one, or the usual paths when the page names none', async () => {
  const direct = site({ 'https://example.com/rss.xml': { body: rss('Example'), type: 'application/xml' } });
  assert.deepEqual(await findFeed('https://example.com/rss.xml', direct.get), { feed_url: 'https://example.com/rss.xml', title: 'Example' });
  const guessed = site({ 'https://blog.example.org/': { body: '<html><title>Blog</title></html>' }, 'https://blog.example.org/feed': { body: rss('Example Blog'), type: 'text/xml' } });
  assert.deepEqual(await findFeed('https://blog.example.org', guessed.get), { feed_url: 'https://blog.example.org/feed', title: 'Example Blog' });
  const under = site({ 'https://shop.example.com/blog': { body: '<html></html>' }, 'https://shop.example.com/blog/feed.rss': { body: rss('Shop Blog'), type: 'application/rss+xml' } });
  assert.deepEqual(await findFeed('shop.example.com/blog/', under.get), { feed_url: 'https://shop.example.com/blog/feed.rss', title: 'Shop Blog' });
});

test('finding a feed: nothing found, or a private address, is said plainly', async () => {
  await assert.rejects(findFeed('https://plain.example.com', site({ 'https://plain.example.com/': { body: '<html></html>' } }).get), /couldn’t find a feed/i);
  const none = site({});
  for (const a of ['localhost:3000', 'http://192.168.1.1', 'https://nas.local']) await assert.rejects(findFeed(a, none.get), /public/i, a);
  assert.equal(none.asked.length, 0);
});

test('OPML: subscriptions out, and back in (nested folders, no duplicates, only web feeds)', () => {
  const xml = opmlFor([{ title: 'A & B', feedUrl: 'https://a.example.com/feed?x=1&y=2', section: 'AI & ML' }, { title: 'C', feedUrl: 'https://c.example.com/rss', section: '' }]);
  assert.match(xml, /<outline text="AI &amp; ML" title="AI &amp; ML">\s*<outline type="rss" text="A &amp; B"/); // sections are folders
  assert.deepEqual(sourcesInOpml(xml), [{ title: 'A & B', feed_url: 'https://a.example.com/feed?x=1&y=2', section: 'AI & ML' }, { title: 'C', feed_url: 'https://c.example.com/rss', section: '' }]);
  const other = `<opml><body><outline text="Tech"><outline text="Sub"><outline text="D" xmlUrl="https://d.example.com/atom"/></outline><outline title="E" xmlUrl="https://e.example.com/rss"/></outline><outline text="Dup" xmlUrl="https://d.example.com/atom"/><outline text="Bad" xmlUrl="javascript:alert(1)"/></body></opml>`;
  // A feed's section is the folder it sits in, the nearest one when folders nest.
  assert.deepEqual(sourcesInOpml(other), [{ title: 'D', feed_url: 'https://d.example.com/atom', section: 'Sub' }, { title: 'E', feed_url: 'https://e.example.com/rss', section: 'Tech' }]);
  assert.throws(() => sourcesInOpml('not xml at all'), /OPML/);
});

test('official Scale Engineer index is selectable without guessing or fetching unrelated feeds',async()=>{
  const none=site({});
  for(const address of ['scaleengineer.com/blog','https://scaleengineer.com/blog/','https://scaleengineer.com'])assert.deepEqual(await findFeed(address,none.get),{feed_url:'https://scaleengineer.com/blog',title:'Scale Engineer',type:'scale-engineer'});
  assert.equal(none.asked.length,0);
});

test('source discovery limits alternate-feed probes and skips unsafe addresses',async()=>{
  const {get,asked}=site({'https://publisher.com/blog':{body:'<html><head>'+Array.from({length:50},(_,i)=>`<link rel="alternate" type="application/rss+xml" href="https://publisher.com/feed${i}">`).join('')+'</head></html>'}});
  await assert.rejects(findFeed('https://publisher.com/blog',get),/find a feed/i);assert.ok(asked.length<=17);
  const xml='<opml><body><outline text="Bad" xmlUrl="http://2130706433/feed"/><outline text="Bad 2" xmlUrl="https://internal.local/feed"/><outline text="Bad 3" xmlUrl="https://publisher.com:8080/feed"/><outline text="Good" xmlUrl="https://publisher.com/rss"/></body></opml>';
  assert.deepEqual(sourcesInOpml(xml),[{title:'Good',feed_url:'https://publisher.com/rss',section:''}]);
});
