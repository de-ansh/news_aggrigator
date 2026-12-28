import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { cbzToEpub, comicPages } from './cbz.ts';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6]);

test('comicPages: pictures in natural order, without hidden files or metadata', () => {
  const names = ['Saga/page10.png', 'Saga/page2.jpg', 'Saga/page1.png', '__MACOSX/Saga/._page1.png', 'Saga/.DS_Store', 'ComicInfo.xml', 'Saga/'];
  assert.deepEqual(comicPages(names), ['Saga/page1.png', 'Saga/page2.jpg', 'Saga/page10.png']);
});

test('cbzToEpub: one page per picture, in order, the first as the cover', async () => {
  const cbz = new JSZip();
  cbz.file('p10.png', PNG).file('p2.jpg', JPG).file('p1.png', PNG).file('ComicInfo.xml', '<ComicInfo/>');
  const epub = await JSZip.loadAsync(await cbzToEpub(await cbz.generateAsync({ type: 'arraybuffer' }), 'Saga #1'));

  assert.equal(Object.keys(epub.files)[0], 'mimetype'); // the EPUB rule: first, and stored
  assert.equal(await epub.file('mimetype')!.async('string'), 'application/epub+zip');
  const opf = await epub.file('OEBPS/content.opf')!.async('string');
  assert.match(opf, /<dc:title>Saga #1<\/dc:title>/);
  const spine = [...opf.matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(spine, ['page1', 'page2', 'page3']);
  assert.match(opf, /id="img1" href="images\/0001\.png" media-type="image\/png" properties="cover-image"/);
  assert.match(opf, /href="images\/0002\.jpg" media-type="image\/jpeg"/);
  assert.deepEqual(await epub.file('OEBPS/images/0002.jpg')!.async('uint8array'), JPG);
  assert.match(await epub.file('OEBPS/page3.xhtml')!.async('string'), /<img src="images\/0003\.png" alt="Page 3"/);
  // Each page carries its number as (visually hidden) text: the reader measures position by text, and a comic has none.
  assert.match(await epub.file('OEBPS/page3.xhtml')!.async('string'), /<p class="page-label">Page 3<\/p>/);
  assert.ok(epub.file('OEBPS/nav.xhtml'));
});

test('cbzToEpub: a zip with no pictures is refused', async () => {
  const zip = new JSZip().file('readme.txt', 'hi');
  await assert.rejects(cbzToEpub(await zip.generateAsync({ type: 'arraybuffer' }), 'x'), /no pictures/);
});
