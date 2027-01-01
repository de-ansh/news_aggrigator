import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTempDb } from '../test/temp-db.js';
import { fillPageDetails } from './page-details-backfill.js';

test('articles without a picture get the page’s share image and, when missing, its author; each page is asked once', async () => {
  const { db, cleanup } = createTempDb();
  try {
    const source = await db.source.create({ data: { feedUrl: 'https://feed.example/rss', title: 'Fixtures' } });
    const make = (n: number, content: { leadImage?: string | null; author?: string | null }) => db.article.create({ data: {
      sourceId: source.id, title: 'A' + n, canonicalUrl: `https://pub.example/${n}`, guid: 'g' + n, status: 'extracted', publishedAt: new Date(Date.UTC(2026, 11, n)),
      content: { create: { cleanHtml: '<p>x</p>', plainText: 'x', wordCount: 1, ...content } } } });
    const found = await make(3, { author: null });
    const keepsAuthor = await make(2, { author: 'Existing Author' });
    const gone = await make(1, {});
    const hasImage = await make(4, { leadImage: 'https://pub.example/own.jpg' });
    const asked: string[] = [];
    const get = async (url: string | URL | Request) => {
      asked.push(String(url));
      if (String(url).endsWith('/1')) return new Response('gone', { status: 404 });
      return new Response('<html><head><meta property="og:image" content="/cover.jpg"><meta name="author" content="Page Author"></head><body>' + 'x'.repeat(50) + '</body></html>', { status: 200 });
    };
    assert.deepEqual(await fillPageDetails(db, { limit: 10, get, delayMs: 0 }), { checked: 3, filled: 2 });
    assert.deepEqual(asked, ['https://pub.example/3', 'https://pub.example/2', 'https://pub.example/1']);
    const content = async (id: number) => db.articleContent.findUniqueOrThrow({ where: { articleId: id } });
    assert.equal((await content(found.id)).leadImage, 'https://pub.example/cover.jpg');
    assert.equal((await content(found.id)).author, 'Page Author');
    assert.equal((await content(keepsAuthor.id)).author, 'Existing Author');
    assert.equal((await content(gone.id)).leadImage, ''); // checked, none found: not asked again
    assert.equal((await content(hasImage.id)).leadImage, 'https://pub.example/own.jpg');
    asked.length = 0;
    assert.deepEqual(await fillPageDetails(db, { limit: 10, get, delayMs: 0 }), { checked: 0, filled: 0 });
    assert.equal(asked.length, 0);
  } finally { await cleanup(); }
});
