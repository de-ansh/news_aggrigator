import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findEpubCover, findComicCover, coverHref } from './epubCover.ts';
import JSZip from 'jszip';

// A range reader over a local file, standing in for Drive's Range requests; counts the bytes fetched.
function fileReader(file: string) {
  const data = readFileSync(file);
  const stats = { fetched: 0 };
  return {
    stats,
    reader: {
      tail: async (n: number) => {
        const bytes = new Uint8Array(data.subarray(Math.max(0, data.length - n)));
        stats.fetched += bytes.length;
        return { bytes, total: data.length };
      },
      range: async (start: number, end: number) => {
        const bytes = new Uint8Array(data.subarray(start, end));
        stats.fetched += bytes.length;
        return bytes;
      },
    },
  };
}

test('finds the cover in EPUB 2 (meta name="cover") and EPUB 3 (properties="cover-image") package files', () => {
  const epub2 = `<package><metadata><meta name="cover" content="img1"/></metadata><manifest>
    <item id="img1" href="images/Cover%20Art.jpg" media-type="image/jpeg"/></manifest></package>`;
  const epub3 = `<package><manifest><item href="c.png" id="x" media-type="image/png" properties="cover-image nav"/></manifest></package>`;
  assert.deepEqual(coverHref(epub2, 'OEBPS/content.opf'), { path: 'OEBPS/images/Cover Art.jpg', mime: 'image/jpeg' });
  assert.deepEqual(coverHref(epub3, 'content.opf'), { path: 'c.png', mime: 'image/png' });
  assert.deepEqual(coverHref(`<item id="cover" href="../img/cover.jpeg" media-type="image/jpeg"/>`, 'a/b/c.opf'), { path: 'a/img/cover.jpeg', mime: 'image/jpeg' });
  assert.equal(coverHref('<package><manifest></manifest></package>', 'c.opf'), null);
});

// Point EPUB_DIRS (colon-separated folders) at real books to run this, e.g. EPUB_DIRS=~/Books node --test …
const dirs = (process.env.EPUB_DIRS ?? '').split(':').filter(Boolean);
const epubs = dirs.flatMap((d) => {
  try {
    return readdirSync(d).filter((f) => f.endsWith('.epub')).map((f) => path.join(d, f));
  } catch {
    return [];
  }
});

test('reads the cover image out of real EPUB files while fetching only a small part of each', { skip: epubs.length === 0 && 'set EPUB_DIRS to run against real books' }, async () => {
  for (const file of epubs) {
    const { reader, stats } = fileReader(file);
    const cover = await findEpubCover(reader);
    assert.ok(cover, `no cover found in ${path.basename(file)}`);
    const jpeg = cover.bytes[0] === 0xff && cover.bytes[1] === 0xd8;
    const png = cover.bytes[0] === 0x89 && cover.bytes[1] === 0x50;
    const gif = cover.bytes[0] === 0x47 && cover.bytes[1] === 0x49;
    assert.ok(jpeg || png || gif, `${path.basename(file)}: cover is not an image (${cover.mime})`);
    const size = readFileSync(file).length;
    console.log(`${path.basename(file).slice(0, 50).padEnd(50)} ${cover.mime.padEnd(10)} fetched ${(stats.fetched / 1024).toFixed(0)} KB of ${(size / 1024 / 1024).toFixed(1)} MB`);
  }
});

test('findComicCover: the first page of a comic, in reading order, read in ranges', async () => {
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]);
  const zip = new JSZip().file('Saga/page10.png', new Uint8Array(40_000)).file('Saga/page1.png', PNG).file('__MACOSX/Saga/._page1.png', 'x');
  const data = new Uint8Array(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
  const reader = { tail: async (n: number) => ({ bytes: data.subarray(Math.max(0, data.length - n)), total: data.length }), range: async (a: number, b: number) => data.subarray(a, b) };
  const cover = await findComicCover(reader);
  assert.deepEqual(cover && [...cover.bytes], [...PNG]);
  assert.equal(cover?.mime, 'image/png');
});
