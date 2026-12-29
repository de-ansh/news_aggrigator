import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleMedia, decodeMedia, encodeMedia, mediaFromHtml, mediaUrl } from './article-media.js';
import { feedParser, rssEntry } from './feed-service.js';
const base = 'https://publisher.example/story';

test('publisher HTML preserves relative audio sources, lazy podcast embeds, anchors, and explicit metadata', () => {
  const html = `<html><head><meta property="og:audio" content="https://cdn.example/metadata.mp3">
    <script type="application/ld+json">{"@type":"PodcastEpisode","name":"Interview","associatedMedia":{"contentUrl":"https://cdn.example/structured.m4a","encodingFormat":"audio/mp4"}}</script>
    </head><body><nav><a href="https://open.spotify.com/show/NAV">Podcast</a></nav><article>
    <audio controls><source src="/ep.mp3" type="audio/mpeg"></audio>
    <iframe src="about:blank" data-src="https://open.spotify.com/embed/episode/ABC"></iframe>
    <iframe src="https://embed.podcasts.apple.com/us/podcast/podcast-name/id123?i=456"></iframe>
    <a href="https://another.example/episodes/42">Listen to episode 42</a>
    <a href="https://publisher.example/ep.mp3">Same audio</a><iframe src="https://www.youtube-nocookie.com/embed/abcdefghijk"></iframe>
    <iframe src="https://evil.example/player"></iframe><script>alert(1)</script></article></body></html>`;
  const links = mediaFromHtml(html, base);
  assert.deepEqual(links.map(m=>m.url), [
    'https://publisher.example/ep.mp3','https://open.spotify.com/episode/ABC','https://podcasts.apple.com/us/podcast/podcast-name/id123?i=456',
    'https://www.youtube.com/watch?v=abcdefghijk','https://another.example/episodes/42','https://cdn.example/metadata.mp3','https://cdn.example/structured.m4a',
  ]);
  assert.deepEqual(decodeMedia(encodeMedia(links)), links);
});

test('unsafe and token-bearing media links are rejected without loading anything', () => {
  for(const url of ['javascript:alert(1)','data:audio/mpeg;base64,A','file:///tmp/audio.mp3',
    'http://127.0.0.1/audio.mp3','http://[::1]/audio.mp3','https://localhost/a.mp3','https://foo.internal/a.mp3',
    'https://user:password@public.example/a.mp3','https://public.example:444/a.mp3','https://public.example/a.mp3?access_token=private',
    'https://public.example/a.mp3?X-Amz-Signature=private','https://public.example./a.mp3']) assert.equal(mediaUrl(url,base),null,url);
  const raw=`<article><audio src="http://127.0.0.1/a.mp3"></audio><iframe src="https://open.spotify.com.evil.example/embed/episode/X"></iframe>
    <audio src="https://example.com/a.mp3?token=private"></audio><a href="javascript:alert(1)">Listen</a>
    <a hidden href="https://example.com/secret.mp3">hidden</a><iframe src="https://w.soundcloud.com/player/?url=http%3A%2F%2F127.0.0.1%2Fx"></iframe></article>`;
  assert.deepEqual(mediaFromHtml(raw,base),[]);
  assert.deepEqual(decodeMedia('[{"url":"javascript:alert(1)","kind":"audio","label":"bad"}]'),[]);
  assert.equal(mediaUrl('https://cdn.example/a.mp3?episode=2#access_token=secret')?.href,'https://cdn.example/a.mp3?episode=2');
  const many='<article>'+Array.from({length:30},(_,i)=>`<audio src="https://cdn.example/${i}.mp3"></audio>`).join('')+'</article>';
  assert.equal(mediaFromHtml(many,base).length,12);
});

test('recover older feed and clean HTML links using existing stored copies, no request to the publisher', () => {
  const old={canonicalUrl:base,feedHtml:'<audio src="/old.mp3"></audio>',content:{cleanHtml:'<p>Existing text <a href="https://open.spotify.com/episode/XYZ">Podcast</a>.</p>'}};
  assert.deepEqual(articleMedia(old).map(m=>m.url),['https://publisher.example/old.mp3','https://open.spotify.com/episode/XYZ']);
  assert.match(old.content.cleanHtml,/Existing text/);
});

test('real RSS parser keeps multiple enclosures and enclosure-only items without treating an audio URL as a page', async () => {
  const feed=await feedParser.parseString(`<rss version="2.0"><channel><title>Podcast</title><link>https://publisher.example</link><description>Fixture</description>
    <item><title>Article with audio</title><guid>stable-guid</guid><link>https://publisher.example/article</link><description><![CDATA[<p>Show notes.</p>]]></description>
      <enclosure url="https://cdn.example/stream" type="audio/mpeg" length="123"/><enclosure url="https://cdn.example/alternate.m4a" type="audio/mp4" length="456"/></item>
    <item><title>Audio only</title><guid>audio-only</guid><enclosure url="https://cdn.example/second" type="audio/mpeg" length="321"/></item>
    <item><title>Signed</title><guid>signed</guid><enclosure url="https://cdn.example/secret.mp3?token=private" type="audio/mpeg" length="321"/></item></channel></rss>`);
  const rich=rssEntry({...feed.items[0]},'https://publisher.example/rss')!;
  assert.equal(rich.guid,'stable-guid');assert.equal(rich.ready,undefined);
  assert.deepEqual(rich.mediaLinks?.map(m=>m.url),['https://cdn.example/stream','https://cdn.example/alternate.m4a']);
  const direct=rssEntry({...feed.items[1]},'https://publisher.example/rss')!;
  assert.equal(direct.url,'https://cdn.example/second');assert.equal(direct.ready,true);
  assert.equal(rssEntry({...feed.items[2]},'https://publisher.example/rss'),null);
});

test('Atom alternate link keeps existing guid, enclosure-only Atom remains metadata-only', async () => {
  const feed=await feedParser.parseString(`<feed xmlns="http://www.w3.org/2005/Atom"><title>Fixture</title><id>urn:f</id>
    <entry><title>Article</title><id>urn:e1</id><link rel="alternate" href="https://publisher.example/1"/><link rel="enclosure" href="https://cdn.example/episode" type="audio/mpeg"/></entry>
    <entry><title>Episode</title><id>urn:e2</id><link rel="enclosure" href="https://cdn.example/second" type="audio/mpeg"/></entry>
    <entry><title>Private episode</title><id>urn:e3</id><link rel="enclosure" href="https://cdn.example/private?token=secret" type="audio/mpeg"/></entry></feed>`);
  const entries=feed.items.map(i=>rssEntry({...i},'https://publisher.example/atom'));
  assert.equal(entries[0]?.guid,'https://publisher.example/1');
  assert.equal(entries[0]?.mediaLinks?.[0].url,'https://cdn.example/episode');
  assert.equal(entries[1]?.ready,true);
  assert.equal(entries[2],null);
});

test('ART19 player becomes an inert exact provider page; lookalikes and arbitrary frames stay out',()=>{
  const id='f1234567-1234-4321-9876-123456789abc';
  const html=`<article><figure><iframe src="https://art19.com/shows/a-fictional-show/episodes/${id}/embed?theme=light&amp;primary_color=%23fff"></iframe></figure>
    <iframe src="https://art19.com.evil.example/shows/a-fictional-show/episodes/${id}/embed"></iframe><iframe src="https://art19.com/unrelated"></iframe></article>`;
  assert.deepEqual(mediaFromHtml(html,base),[{kind:'episode',label:'ART19 episode',url:`https://art19.com/shows/a-fictional-show/episodes/${id}`}]);
});
