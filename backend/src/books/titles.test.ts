import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameBookKey } from './titles.js';

test('copies of a book with slightly different file names match', () => {
  const pairs = [
    ['Storm-System-Design-Notes Arpit Bhayani.pdf', 'Storm-System-Design-Notes (Arpit Bhayani).pdf'],
    ['O`Reilly Head First - Head First Design Patterns - Freeman.pdf', '[O`Reilly. Head First] - Head First Design Patterns - [Freeman].pdf'],
    ['The Pragmatic Programmer Your Journey to Mastery 20th.pdf', 'The Pragmatic Programmer Your Journey to Mastery, 20th.pdf'],
    ['Five Lines of Code How and when to refactor.epub', 'Five Lines of Code_ How and when to refactor.epub'],
    ['sicp.pdf', 'SICP (1).pdf'],
    ['Gang of Four.pdf', 'Copy of Gang of Four.pdf'],
  ];
  for (const [a, b] of pairs) assert.equal(sameBookKey(a, 'application/pdf'), sameBookKey(b, 'application/pdf'), `${a} vs ${b}`);
});

test('different books, and a PDF and an EPUB of the same book, stay apart', () => {
  assert.notEqual(sameBookKey('Head First Design Patterns.pdf', 'application/pdf'), sameBookKey('Head First Java.pdf', 'application/pdf'));
  assert.notEqual(sameBookKey('Clean Code.pdf', 'application/pdf'), sameBookKey('Clean Code.epub', 'application/epub+zip'));
  assert.notEqual(sameBookKey('Volume 1.pdf', 'application/pdf'), sameBookKey('Volume 2.pdf', 'application/pdf'));
});
