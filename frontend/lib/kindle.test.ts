import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { kindleEpub, kindleFileName } from './kindle.ts';

const a = { title: 'Tom & Jerry <3', source: 'Fictional Blog', author: 'A. Writer', url: 'https://blog.example/post?a=1&b=2', html: '<p>First body</p>' };
const b = { title: 'Second story', source: 'Other Example', author: null, url: '', html: '<p>Second body</p>' };
const keep = (html: string) => html; // the browser turns the article's HTML into XHTML; here it is already well formed

test('kindleEpub: one chapter per article, in order, with a title page of contents', async () => {
  const epub = await JSZip.loadAsync(await kindleEpub('Reading list', [a, b], keep));
  assert.equal(Object.keys(epub.files)[0], 'mimetype');
  const opf = await epub.file('OEBPS/content.opf')!.async('string');
  assert.match(opf, /<dc:title>Reading list<\/dc:title>/);
  assert.deepEqual([...opf.matchAll(/<itemref idref="([^"]+)"/g)].map(m => m[1]), ['article1', 'article2']);
  const nav = await epub.file('OEBPS/nav.xhtml')!.async('string');
  assert.match(nav, /<a href="article1\.xhtml">Tom &amp; Jerry &lt;3<\/a>.*<a href="article2\.xhtml">Second story<\/a>/);
});

test('kindleEpub: each chapter is XHTML with the title, byline, original address and body', async () => {
  const epub = await JSZip.loadAsync(await kindleEpub('x', [a, b], keep));
  const one = await epub.file('OEBPS/article1.xhtml')!.async('string');
  assert.match(one, /^<\?xml version="1\.0" encoding="utf-8"\?>/);
  assert.match(one, /<html xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/);
  assert.match(one, /<h1>Tom &amp; Jerry &lt;3<\/h1>/);
  assert.match(one, /Fictional Blog · A\. Writer/);
  assert.match(one, /https:\/\/blog\.example\/post\?a=1&amp;b=2/);
  assert.match(one, /<p>First body<\/p>/);
  const two = await epub.file('OEBPS/article2.xhtml')!.async('string');
  assert.doesNotMatch(two, /Original:/); // no address, no line for it
});

test('kindleEpub: a single article is titled by the article; nothing at all is refused', async () => {
  const epub = await JSZip.loadAsync(await kindleEpub(null, [a], keep));
  assert.match(await epub.file('OEBPS/content.opf')!.async('string'), /<dc:title>Tom &amp; Jerry &lt;3<\/dc:title>[\s\S]*<dc:creator>A\. Writer<\/dc:creator>/);
  await assert.rejects(kindleEpub('x', [], keep), /No articles/);
});

test('kindleFileName: safe, readable, .epub', () => {
  assert.equal(kindleFileName('Tom & Jerry: <the/return>?'), 'Tom Jerry the return.epub');
  assert.equal(kindleFileName('   '), 'Clean Reader.epub');
  assert.equal(kindleFileName('x'.repeat(200)).length, 80 + '.epub'.length);
});
