import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bySection } from './sections.ts';

test('groups keep their order under section headings, and sources with no section come last, as Other', () => {
  const groups = [{ id: 1, section: '' }, { id: 2, section: 'AI & ML' }, { id: 3, section: 'AI & ML' }, { id: 4, section: 'Databases & data' }];
  assert.deepEqual(bySection(groups), [
    { name: 'AI & ML', items: [groups[1], groups[2]] },
    { name: 'Databases & data', items: [groups[3]] },
    { name: 'Other', items: [groups[0]] },
  ]);
});
