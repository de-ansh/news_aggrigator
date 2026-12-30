import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explainSections } from './explain-sections.ts';

const quotes = ['The article says this exact sentence.'];

test('recognises model headings and preserves multiline technical detail', () => {
  const plain = '**QUICK TAKEAWAY:** A cache reduces database reads.\nHOW IT WORKS:\n- Requests reuse cached lookups.\n- Invalidation keeps values current.\n### WHY IT MATTERS: Fewer repeated reads.';
  assert.deepEqual(explainSections(plain, quotes), { takeaway: 'A cache reduces database reads.', deepDive: '- Requests reuse cached lookups.\n- Invalidation keeps values current.', whyItMatters: 'Fewer repeated reads.', fromSource: false });
});

test('older and malformed model output is preserved rather than inventing categories', () => {
  assert.deepEqual(explainSections('- First useful fact.\n- A second fact.', quotes), { takeaway: 'First useful fact.', deepDive: '- A second fact.', whyItMatters: '', fromSource: false });
  assert.deepEqual(explainSections('First fact. Another supported fact.', quotes), { takeaway: 'First fact.', deepDive: 'Another supported fact.', whyItMatters: '', fromSource: false });
  assert.deepEqual(explainSections('HOW IT WORKS:\nA mechanism from the article.', quotes), { takeaway: quotes[0], deepDive: 'A mechanism from the article.', whyItMatters: '', fromSource: true });
});

test('writer unavailable uses an original quote and no fabricated sections', () => {
  assert.deepEqual(explainSections(null, quotes), { takeaway: quotes[0], deepDive: '', whyItMatters: '', fromSource: true });
});
