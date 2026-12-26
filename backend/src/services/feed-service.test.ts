import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTddEdition } from './feed-service.js';

test('parseTddEdition splits an edition page into its stories', () => {
  const html = `<html><body>
    <article class="story" data-title="Story one" data-url="https://a.example/1"></article>
    <article class="story" data-title="Story &amp; two" data-url="https://b.example/2"></article>
    <article class="other"></article>
  </body></html>`;
  const date = 'Fri, 25 Dec 2026 00:00:00 GMT';

  assert.deepEqual(parseTddEdition(html, date), [
    { guid: 'https://a.example/1', title: 'Story one', url: 'https://a.example/1', publishedAt: date },
    { guid: 'https://b.example/2', title: 'Story & two', url: 'https://b.example/2', publishedAt: date },
  ]);
  assert.throws(() => parseTddEdition('<html></html>', date), /No stories/);
});
