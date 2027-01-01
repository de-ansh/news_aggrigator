import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { obsidianFiles, obsidianZip } from './obsidian.ts';
import type { VaultItem } from './vault.ts';

const item = (over: Partial<VaultItem>): VaultItem => ({ key: 'a1', kind: 'article', title: 'Queues: a story', source: 'Fictional Blog', excerpt: '', note: '',
  position: '', tags: [], type: 'highlight', id: 7, date: '2026-12-01T00:00:00.000Z', ...over });

test('obsidianFiles: one note per article or book, highlights oldest first, notes kept, duplicates dropped', () => {
  const files = obsidianFiles([
    item({ key: 'a2', excerpt: 'Second line\nwraps', note: 'my <b>thought</b>', date: '2026-12-03T00:00:00.000Z' }),
    item({ key: 'a1', excerpt: 'First passage' }),
    item({ key: 'a1', excerpt: 'First passage' }), // the same highlight from the notes list
    item({ key: 'n9', type: 'note', note: 'Whole-article note' }),
    item({ key: 'm3', kind: 'book', id: 2, title: 'Book/One', source: 'A. Author', tags: ['Systems'], excerpt: 'Book quote', position: '4' }),
  ], 'https://reader.example', '2027-01-01');
  assert.deepEqual(files.map(f => f.path), ['Clean Reader/Articles/Queues a story.md', 'Clean Reader/Books/Book One.md']);
  const [a, b] = files.map(f => f.text);
  assert.match(a, /^---\ntitle: "Queues: a story"\nsource: "Fictional Blog"\nclean_reader: "https:\/\/reader.example\/article\/7"\nexported: 2027-01-01\n---\n/);
  assert.equal(a.match(/First passage/g)?.length, 1);
  assert.ok(a.indexOf('First passage') < a.indexOf('Second line'));
  assert.match(a, /> Second line\n> wraps/);
  assert.match(a, /my &lt;b>thought&lt;\/b>/);
  assert.match(a, /## My note\n\nWhole-article note/);
  assert.match(b, /author: "A. Author"\ncollections: \["Systems"\]/);
  assert.match(b, /Page 4/);
});

test('obsidianFiles: titles that clash or are empty still get their own file', () => {
  const files = obsidianFiles([item({ id: 1, key: 'a1', excerpt: 'x' }), item({ id: 2, key: 'a2', excerpt: 'y' }), item({ id: 3, key: 'a3', title: '???', excerpt: 'z' })], 'https://reader.example', '2027-01-01');
  assert.deepEqual(files.map(f => f.path), ['Clean Reader/Articles/Queues a story.md', 'Clean Reader/Articles/Queues a story (2).md', 'Clean Reader/Articles/Untitled.md']);
});

test('obsidianZip: the files in a zip', async () => {
  const zip = await JSZip.loadAsync(await obsidianZip([{ path: 'Clean Reader/Articles/A.md', text: '# A' }]));
  assert.equal(await zip.file('Clean Reader/Articles/A.md')!.async('string'), '# A');
});
