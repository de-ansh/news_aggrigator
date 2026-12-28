import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shelves, arrange, progressLabel, searchBooks } from './shelves.ts';

const reading = (id: number, updatedAt: string) => ({ id, progress: { finished: false, updatedAt } });

test('sorts books onto shelves, newest reading first', () => {
  const books = [
    reading(1, '2026-12-20T10:00:00Z'),
    { id: 2, progress: { finished: true, updatedAt: '2026-12-25T10:00:00Z' } },
    { id: 3, progress: null },
    reading(4, '2026-12-26T10:00:00Z'),
    { id: 5, progress: null },
  ];
  const s = shelves(books);
  assert.deepEqual(s.continueReading.map((b) => b.id), [4, 1]);
  assert.deepEqual(s.reading.map((b) => b.id), [4, 1]);
  assert.equal(s.finished.length, 1);
  assert.equal(s.notStarted.length, 2);
});

test('continue reading shows at most three', () => {
  const books = [1, 2, 3, 4].map((i) => reading(i, `2026-12-2${i}T10:00:00Z`));
  assert.deepEqual(shelves(books).continueReading.map((b) => b.id), [4, 3, 2]);
  assert.equal(shelves(books).reading.length, 4);
});

test('search finds books whose title contains every word typed, in any order and case', async () => {
  const { searchBooks } = await import('./shelves.ts');
  const books = [
    { title: 'The Robert C Martin Clean Code Collection.epub' },
    { title: 'Head_First_Design_Patterns_2nd_Edition.pdf' },
    { title: 'Gang of Four.pdf' },
  ];
  const titles = (q: string) => searchBooks(books, q).map((b) => b.title);
  assert.deepEqual(titles('clean code'), ['The Robert C Martin Clean Code Collection.epub']);
  assert.deepEqual(titles('PATTERNS head'), ['Head_First_Design_Patterns_2nd_Edition.pdf']); // underscores count as spaces
  assert.deepEqual(titles('  four  '), ['Gang of Four.pdf']);
  assert.deepEqual(titles('pdf'), []); // the file extension is not part of the title
  assert.deepEqual(titles('rust'), []);
  assert.equal(searchBooks(books, '').length, 3);
});

const b = (id: number, title: string, mimeType: string, addedAt: string, progress: null | { position: string; percent: number; finished: boolean; updatedAt: string }) => ({ id, title, mimeType, addedAt, progress });
const lib = [
  b(1, 'Zebra.pdf', 'application/pdf', '2026-12-01', { position: '120', percent: 0.32, finished: false, updatedAt: '2026-12-20' }),
  b(2, 'apple.epub', 'application/epub+zip', '2026-12-10', null),
  b(3, 'Mango.pdf', 'application/pdf', '2026-12-05', { position: '9', percent: 1, finished: true, updatedAt: '2026-12-25' }),
];

test('arrange sorts by recently read, recently added or title, and filters by format', () => {
  assert.deepEqual(arrange(lib, 'read', 'all').map((x) => x.id), [3, 1, 2]); // never-read books by when added
  assert.deepEqual(arrange(lib, 'added', 'all').map((x) => x.id), [2, 3, 1]);
  assert.deepEqual(arrange(lib, 'title', 'all').map((x) => x.id), [2, 3, 1]); // case ignored
  assert.deepEqual(arrange(lib, 'title', 'pdf').map((x) => x.id), [3, 1]);
  assert.deepEqual(arrange(lib, 'read', 'epub').map((x) => x.id), [2]);
});

test('progressLabel shows the page for PDFs and the percentage for EPUBs', () => {
  assert.equal(progressLabel(lib[0]), 'Page 120 · 32%');
  assert.equal(progressLabel(lib[1]), 'New');
  assert.equal(progressLabel(lib[2]), 'Finished');
  assert.equal(progressLabel(b(4, 'x.epub', 'application/epub+zip', '2026-12-01', { position: 'epubcfi(/6/4!/2)', percent: 0.071, finished: false, updatedAt: '2026-12-20' })), '7%');
});

test('searchBooks also finds books by author', () => {
  const books = [{ title: 'Designing Data-Intensive Applications', author: 'Martin Kleppmann' }, { title: 'Refactoring', author: 'Martin Fowler' }, { title: 'SICP' }];
  assert.deepEqual(searchBooks(books, 'martin').map((b) => b.title), ['Designing Data-Intensive Applications', 'Refactoring']);
  assert.deepEqual(searchBooks(books, 'fowler refactoring').map((b) => b.title), ['Refactoring']);
});

test('arrange: the format filter knows MOBI and CBZ', () => {
  const at = '2026-12-01T00:00:00Z';
  const lib = ['application/pdf', 'application/epub+zip', 'application/x-mobipocket-ebook', 'application/vnd.comicbook+zip'].map((mimeType, id) => ({ id, title: `b${id}`, mimeType, addedAt: at, progress: null }));
  assert.deepEqual(arrange(lib, 'title', 'mobi').map((b) => b.id), [2]);
  assert.deepEqual(arrange(lib, 'title', 'cbz').map((b) => b.id), [3]);
  assert.deepEqual(arrange(lib, 'title', 'epub').map((b) => b.id), [1]);
  assert.deepEqual(arrange(lib, 'title', 'pdf').map((b) => b.id), [0]);
});
