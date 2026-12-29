import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMatches, snippet, parsePdfMark, pdfMarkPosition, uniqueEvidenceMatch } from './text-search.ts';

test('finds every match, ignoring case and runs of spaces', () => {
  assert.deepEqual(findMatches('The Cat sat. the cat ran.', 'the cat'), [{ start: 0, end: 7 }, { start: 13, end: 20 }]);
  assert.deepEqual(findMatches('two  spaces here', 'two spaces'), [{ start: 0, end: 11 }]);
  assert.deepEqual(findMatches('anything', '  '), []);
  assert.deepEqual(findMatches('aaaa', 'aa'), [{ start: 0, end: 2 }, { start: 2, end: 4 }]); // no overlaps
});

test('a snippet shows the match with some words around it', () => {
  const text = 'one two three four five six seven eight nine ten';
  assert.equal(snippet(text, 24, 27, 10), '…four five six seven eig…');
  assert.equal(snippet('short text', 0, 5, 40), 'short text');
});

test('a PDF highlight is stored as page and character range, and read back', () => {
  assert.equal(pdfMarkPosition(12, 40, 95), '12:40-95');
  assert.deepEqual(parsePdfMark('12:40-95'), { page: 12, start: 40, end: 95 });
  assert.deepEqual(parsePdfMark('7'), { page: 7, start: null, end: null }); // a page bookmark
  assert.equal(parsePdfMark('nonsense'), null);
});

test('an article highlight is stored as "start-end", and read back', async () => {
  const { spanPosition, parseSpan } = await import('./text-search.ts');
  assert.equal(spanPosition(10, 42), '10-42');
  assert.deepEqual(parseSpan('10-42'), { start: 10, end: 42 });
  assert.equal(parseSpan('42-10'), null);
  assert.equal(parseSpan('12:40-95'), null);
});


test('source jumps require a unique exact article quote with whitespace tolerance', () => {
  const quote = 'The load balancer drained the affected nodes.';
  const source = 'Intro. The  load balancer drained the affected nodes. Summary.';
  assert.deepEqual(uniqueEvidenceMatch(source, quote), { start: 7, end: 53 });
  assert.equal(uniqueEvidenceMatch(`${quote} ${quote}`, quote), null);
  assert.equal(uniqueEvidenceMatch(source, 'The load balancer drained every node.'), null);
  assert.equal(uniqueEvidenceMatch(source, 'nodes'), null);
});
