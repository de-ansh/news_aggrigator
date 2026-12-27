import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Exercise EPUB.js's real archive reader, XML parser and OPF parser with
// generated test-only contents, not a book from a user's library.
const require = createRequire(import.meta.url);
const Archive = require('epubjs/lib/archive').default;
const Container = require('epubjs/lib/container').default;
const Packaging = require('epubjs/lib/packaging').default;

test('EPUB container, metadata, spine and XHTML survive the patched XML parser', async () => {
  const fixture = new Archive();
  fixture.zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  fixture.zip.file('META-INF/container.xml', '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  fixture.zip.file('OPS/package.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">synthetic-1</dc:identifier><dc:title>Sample &amp; notes</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-28T00:00:00Z</meta></metadata><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine><itemref idref="chapter"/></spine></package>');
  fixture.zip.file('OPS/chapter.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter</title></head><body><p>A fictional chapter for local regression testing.</p></body></html>');
  fixture.zip.file('OPS/nav.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Contents</title></head><body><nav><ol><li><a href="chapter.xhtml">Chapter</a></li></ol></nav></body></html>');
  const archive = new Archive();
  await archive.open(await fixture.zip.generateAsync({ type: 'uint8array' }));
  // Archive.request uses window.decodeURIComponent; in the Node regression
  // test, unzip the same entries and use the actual Archive response parser,
  // which exercises EPUB.js's @xmldom fallback rather than a browser DOM.
  const xml = async (file: string, type = 'xml') => archive.handleResponse(await archive.zip.file(file).async('string'), type);
  const container = new Container(await xml('META-INF/container.xml'));
  assert.equal(container.packagePath, 'OPS/package.opf');
  const book = new Packaging(await xml(container.packagePath));
  assert.equal(book.metadata.title, 'Sample & notes');
  assert.equal(book.metadata.language, 'en');
  assert.equal(book.spine[0].idref, 'chapter');
  assert.equal(book.manifest.chapter.href, 'chapter.xhtml');
  assert.equal(book.navPath, 'nav.xhtml');
  const chapter = await xml('OPS/chapter.xhtml', 'xhtml');
  assert.match(chapter.getElementsByTagName('p')[0].textContent, /fictional chapter/);
});
