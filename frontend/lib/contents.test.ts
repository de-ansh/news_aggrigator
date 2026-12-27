import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flattenContents } from './contents.ts';

test('nested chapters become one list with their depth, in reading order', () => {
  const toc = [
    { label: ' Part I \n', href: 'p1.xhtml', subitems: [{ label: 'Chapter 1', href: 'c1.xhtml' }, { label: 'Chapter 2', href: 'c2.xhtml', subitems: [{ label: '2.1', href: 'c2.xhtml#s1' }] }] },
    { label: 'Index', href: 'index.xhtml' },
  ];
  assert.deepEqual(
    flattenContents(toc, (n) => n.label, (n) => n.subitems, (n) => n.href),
    [
      { label: 'Part I', depth: 0, target: 'p1.xhtml' },
      { label: 'Chapter 1', depth: 1, target: 'c1.xhtml' },
      { label: 'Chapter 2', depth: 1, target: 'c2.xhtml' },
      { label: '2.1', depth: 2, target: 'c2.xhtml#s1' },
      { label: 'Index', depth: 0, target: 'index.xhtml' },
    ],
  );
});

test('entries with no label or nowhere to go are left out, but their children stay', () => {
  const outline = [{ title: '', dest: 'a', items: [] }, { title: 'Web link', dest: null, items: [{ title: 'Real', dest: 'b', items: [] }] }];
  assert.deepEqual(
    flattenContents(outline, (n) => n.title, (n) => n.items, (n) => n.dest),
    [{ label: 'Real', depth: 1, target: 'b' }],
  );
});
