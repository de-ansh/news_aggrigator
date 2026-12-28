import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { mobiToEpub, palmDocDecompress } from './mobi.ts';

const enc = new TextEncoder();
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const be32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const concat = (parts: ArrayLike<number>[]) => Uint8Array.from(parts.flatMap((p) => Array.from(p)));
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9]);

// The simplest valid PalmDOC: 0x09-0x7f (and 0) as themselves, anything else as a run of one.
const palmDocCompress = (b: Uint8Array) => Uint8Array.from([...b].flatMap((c) => (c === 0 || (c >= 0x09 && c <= 0x7f) ? [c] : [0x01, c])));

type Opts = { html: string; compression?: 1 | 2 | 17480; encryption?: number; version?: number; extraFlags?: number; images?: Uint8Array[]; exth?: [number, Uint8Array][] };

/** A MOBI7 file: PDB header, record 0 (PalmDOC + MOBI header + EXTH + name), text records, then pictures. */
function makeMobi({ html, compression = 2, encryption = 0, version = 6, extraFlags = 0, images = [], exth = [] }: Opts): ArrayBuffer {
  const text = enc.encode(html);
  const textRecs: Uint8Array[] = [];
  for (let i = 0; i < text.length; i += 4096) {
    let rec = text.subarray(i, i + 4096);
    if (compression === 2) rec = palmDocCompress(rec);
    // Trailing entries: a multibyte byte (0x00: just itself), then a 3-byte entry sized by its last byte (0x83).
    if (extraFlags) rec = concat([rec, [0x00], [0xaa, 0xbb, 0x83]]);
    textRecs.push(rec);
  }
  const exthRecs = exth.map(([type, data]) => concat([be32(type), be32(data.length + 8), data]));
  const exthBlock = exth.length ? concat([enc.encode('EXTH'), be32(12 + exthRecs.reduce((n, r) => n + r.length, 0)), be32(exth.length), ...exthRecs]) : new Uint8Array();
  const headerLen = 0xe8;
  const name = enc.encode('Full Name From Header');
  const r0 = new Uint8Array(16 + headerLen + exthBlock.length + name.length + 4);
  r0.set([...be16(compression), 0, 0, ...be32(text.length), ...be16(textRecs.length), ...be16(4096), ...be16(encryption), 0, 0], 0);
  r0.set(enc.encode('MOBI'), 16);
  r0.set(be32(headerLen), 20);
  r0.set(be32(2), 24);
  r0.set(be32(65001), 28); // UTF-8
  r0.set(be32(version), 36);
  r0.set(be32(16 + headerLen + exthBlock.length), 84); // full name offset
  r0.set(be32(name.length), 88);
  r0.set(be32(1 + textRecs.length), 108); // first image record
  r0.set(be32(exth.length ? 0x40 : 0), 128);
  r0.set(be16(extraFlags), 0xf2);
  r0.set(exthBlock, 16 + headerLen);
  r0.set(name, 16 + headerLen + exthBlock.length);
  const records = [r0, ...textRecs, ...images];
  const headerSize = 78 + records.length * 8 + 2;
  const pdb = new Uint8Array(headerSize + records.reduce((n, r) => n + r.length, 0));
  pdb.set(enc.encode('Test'), 0);
  pdb.set(enc.encode('BOOKMOBI'), 60);
  pdb.set(be16(records.length), 76);
  let at = headerSize;
  records.forEach((r, i) => {
    pdb.set(be32(at), 78 + i * 8);
    pdb.set(r, at);
    at += r.length;
  });
  return pdb.buffer;
}

/** A book whose link points at the byte where part two starts, as MOBI's filepos does. */
function linkedHtml() {
  const draft = (pos: string) =>
    `<html><head><guide><reference type="toc" title="Contents" filepos=0000000000 /></guide></head><body><h1>Chapter One</h1><p>Café first <a filepos=${pos}>to two</a></p><p><img recindex="00001" hirecindex="00009"/></p><mbp:pagebreak/><mbp:section><h2>Chapter Two &amp; more</h2><p>Second part</p></mbp:section></body></html>`;
  const at = enc.encode(draft('0000000000')).length - enc.encode(draft('0000000000').slice(draft('0000000000').indexOf('<mbp:section>'))).length;
  return { html: draft(String(at).padStart(10, '0')), at };
}

const open = async (buf: ArrayBuffer) => {
  const zip = await JSZip.loadAsync(await mobiToEpub(buf, 'Fallback title'));
  const read = (p: string) => zip.file(`OEBPS/${p}`)?.async('string');
  return { zip, read, opf: (await read('content.opf'))! };
};

test('palmDocDecompress: literals, runs, back-references and space+letter bytes', () => {
  // "abc", then "copy 3 from 3 back", then " h" (0xE8), then a run of two raw bytes
  assert.deepEqual([...palmDocDecompress(Uint8Array.from([0x61, 0x62, 0x63, 0x80, 0x18, 0xe8, 0x02, 0x01, 0x02]))], [...enc.encode('abcabc h'), 1, 2]);
});

test('mobiToEpub: text, chapters at page breaks, links, pictures, title, author and cover', async () => {
  const { html, at } = linkedHtml();
  const buf = makeMobi({ html, extraFlags: 0b11, images: [PNG], exth: [[100, enc.encode('Ada Writer')], [503, enc.encode('The Real Title')], [201, Uint8Array.from(be32(0))]] });
  const { opf, read, zip } = await open(buf);
  assert.match(opf, /<dc:title>The Real Title<\/dc:title>/);
  assert.match(opf, /<dc:creator>Ada Writer<\/dc:creator>/);
  assert.deepEqual([...opf.matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]), ['part1', 'part2']);
  assert.match(opf, /href="images\/img1\.png" media-type="image\/png" properties="cover-image"/);
  assert.deepEqual(await zip.file('OEBPS/images/img1.png')!.async('uint8array'), PNG);

  const one = (await read('part1.html'))!;
  const two = (await read('part2.html'))!;
  assert.match(one, /Café first <a href="part2\.html#fp\d+">to two<\/a>/); // UTF-8 kept; the link goes to the other part
  assert.match(one, /<img src="images\/img1\.png"/);
  assert.match(two, new RegExp(`<a id="fp${at}"></a><h2>Chapter Two &amp; more</h2>`)); // the anchor sits at the byte filepos named
  for (const doc of [one, two]) assert.doesNotMatch(doc, /mbp:|filepos|recindex|<guide/i);

  const nav = (await read('nav.xhtml'))!;
  assert.deepEqual([...nav.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[1], m[2]]), [['part1.html', 'Chapter One'], ['part2.html', 'Chapter Two &amp; more']]);
});

test('mobiToEpub: uncompressed text, no metadata: the header name and no cover', async () => {
  const { opf, read } = await open(makeMobi({ html: '<html><body><p>Just one part</p></body></html>', compression: 1 }));
  assert.match(opf, /<dc:title>Full Name From Header<\/dc:title>/);
  assert.doesNotMatch(opf, /cover-image/);
  assert.match((await read('part1.html'))!, /<p>Just one part<\/p>/);
});

test('mobiToEpub: books it cannot read say why', async () => {
  const html = '<p>x</p>';
  await assert.rejects(mobiToEpub(makeMobi({ html, encryption: 2 }), 't'), /copy-protected/);
  await assert.rejects(mobiToEpub(makeMobi({ html, version: 8 }), 't'), /KF8/);
  await assert.rejects(mobiToEpub(makeMobi({ html, compression: 17480 }), 't'), /compression/);
  await assert.rejects(mobiToEpub(new TextEncoder().encode('not a book at all, just text').buffer, 't'), /isn’t a MOBI/);
});

test('mobiToEpub: kindlegen-style markup: closing page breaks, font-size titles, spacing attributes', async () => {
  const html =
    '<html><body><p height="5em" width="0pt" align="center"><font size="7">Title Page</font></p><mbp:pagebreak></mbp:pagebreak>' +
    '<p height="0pt" width="0pt"> </p><p height="6em" width="0pt" align="center"><font size="7">CHAPTER I.<br/>Down the Rabbit-Hole</font></p><p height="2em" width="1em" align="justify">Alice was beginning to get very tired.</p>' +
    `<mbp:pagebreak/><p>${'A long first paragraph that is clearly not a title. '.repeat(3)}</p></body></html>`;
  const { read } = await open(makeMobi({ html }));
  const nav = (await read('nav.xhtml'))!;
  assert.deepEqual([...nav.matchAll(/">([^<]+)<\/a>/g)].map((m) => m[1]), ['Title Page', 'CHAPTER I. Down the Rabbit-Hole', 'Part 3']);
  const two = (await read('part2.html'))!;
  assert.doesNotMatch(two, /mbp:/);
  assert.match(two, /<p style="margin-top: 2em; text-indent: 1em" align="justify">Alice/);
});
