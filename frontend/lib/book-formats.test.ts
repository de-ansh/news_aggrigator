import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIME, formatOf, pickedFormat, withoutExtension } from './book-formats.ts';

test('pickedFormat: the file name decides, then the type Drive gave it', () => {
  assert.equal(pickedFormat('Dune.mobi', 'application/octet-stream'), 'mobi');
  assert.equal(pickedFormat('old.PRC', 'application/octet-stream'), 'mobi');
  assert.equal(pickedFormat('Saga #1.cbz', 'application/zip'), 'cbz');
  assert.equal(pickedFormat('Saga #2.cbz', 'application/x-cbz'), 'cbz');
  assert.equal(pickedFormat('paper.pdf', 'application/pdf'), 'pdf');
  assert.equal(pickedFormat('Untitled', 'application/epub+zip'), 'epub');
  assert.equal(pickedFormat('Untitled', MIME.mobi), 'mobi');
});

test('pickedFormat: anything else is refused', () => {
  assert.equal(pickedFormat('photos.zip', 'application/zip'), null);
  assert.equal(pickedFormat('Dune.azw3', 'application/octet-stream'), null); // Kindle's newer format: not readable here
  assert.equal(pickedFormat('notes', 'application/octet-stream'), null);
});

test('formatOf and withoutExtension', () => {
  assert.equal(formatOf(MIME.cbz), 'cbz');
  assert.equal(formatOf('application/pdf'), 'pdf');
  assert.equal(withoutExtension('Saga #1.cbz'), 'Saga #1');
  assert.equal(withoutExtension('Dune.MOBI'), 'Dune');
  assert.equal(withoutExtension('v1.2 notes'), 'v1.2 notes');
});
