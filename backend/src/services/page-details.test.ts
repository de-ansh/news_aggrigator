import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { pageDetails } from './page-details.js';

const doc = (head: string) => new JSDOM(`<html><head>${head}</head><body><p>x</p></body></html>`).window.document;
const base = 'https://blog.example/posts/one';

test('the share image and the author come from the page head, resolved to full links', () => {
  assert.deepEqual(pageDetails(doc('<meta property="og:image" content="/img/cover.png"><meta name="author" content="  Ada   Lovelace ">'), base),
    { image: 'https://blog.example/img/cover.png', author: 'Ada Lovelace' });
  assert.equal(pageDetails(doc('<meta name="twitter:image" content="https://cdn.example/t.jpg">'), base).image, 'https://cdn.example/t.jpg');
  assert.equal(pageDetails(doc('<link rel="image_src" href="https://cdn.example/l.jpg">'), base).image, 'https://cdn.example/l.jpg');
});

test('structured data fills what the meta tags leave out', () => {
  const ld = { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebSite' }, { '@type': ['BlogPosting'], image: [{ url: 'https://cdn.example/ld.jpg' }], author: [{ '@type': 'Person', name: 'Grace Hopper' }] }] };
  assert.deepEqual(pageDetails(doc(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`), base), { image: 'https://cdn.example/ld.jpg', author: 'Grace Hopper' });
  assert.deepEqual(pageDetails(doc('<script type="application/ld+json">{"@type":"NewsArticle","image":"https://cdn.example/s.jpg","author":"Linus"}</script>'), base), { image: 'https://cdn.example/s.jpg', author: 'Linus' });
});

test('unsafe or useless values are ignored', () => {
  assert.deepEqual(pageDetails(doc([
    '<meta property="og:image" content="data:image/png;base64,AAAA">',
    '<meta property="og:image" content="javascript:alert(1)">',
    '<meta property="article:author" content="https://facebook.example/someone">',
    '<script type="application/ld+json">{not json</script>',
  ].join('')), base), { image: null, author: null });
  assert.equal(pageDetails(doc(`<meta name="author" content="${'x'.repeat(300)}">`), base).author, null);
});
