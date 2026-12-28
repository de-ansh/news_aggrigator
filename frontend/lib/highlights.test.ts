import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marksMarkdown } from './highlights.ts';
import type { Mark } from './api.ts';

const mark = (o: Partial<Mark>): Mark => ({ id: 1, kind: 'highlight', position: 'x', excerpt: '', note: '', color: 'yellow', createdAt: '2026-12-28T10:00:00.000Z', ...o });

test('marksMarkdown: a title, then each highlight as a quote with where it is and its note', () => {
  const md = marksMarkdown('Designing Data-Intensive Applications', [
    mark({ excerpt: 'Data outlives code.', note: 'Key idea\nfor the talk', color: 'green' }),
    mark({ kind: 'bookmark', excerpt: 'Chapter 3' }),
    mark({ excerpt: 'Two\nlines' }),
  ], (m) => (m.excerpt === 'Data outlives code.' ? 'Page 12' : null));
  assert.equal(
    md,
    [
      '# Designing Data-Intensive Applications',
      '',
      '2 highlights, exported from Clean Reader.',
      '',
      '> Data outlives code.',
      '',
      '— Page 12 · green',
      '',
      'Key idea',
      'for the talk',
      '',
      '---',
      '',
      '> Two',
      '> lines',
      '',
      '— yellow',
      '',
    ].join('\n'),
  );
});

test('marksMarkdown: nothing highlighted says so', () => {
  assert.match(marksMarkdown('A book', [mark({ kind: 'bookmark' })], () => null), /No highlights yet\./);
});
