import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNoteLink, noteText } from './footnotes.ts';

const link = (o: Partial<Parameters<typeof isNoteLink>[0]>) => ({ hash: true, text: 'see chapter 4', inSup: false, linkType: '', linkRole: '', targetType: '', targetRole: '', targetClass: '', ...o });

test('isNoteLink: marked as a note reference, or pointing at a note', () => {
  assert.equal(isNoteLink(link({ linkType: 'noteref' })), true);
  assert.equal(isNoteLink(link({ linkRole: 'doc-noteref' })), true);
  assert.equal(isNoteLink(link({ targetType: 'footnote' })), true);
  assert.equal(isNoteLink(link({ targetType: 'endnote rearnote' })), true);
  assert.equal(isNoteLink(link({ targetRole: 'doc-endnote' })), true);
  assert.equal(isNoteLink(link({ targetClass: 'footnotes' })), true);
});

test('isNoteLink: a bare number or symbol, raised or bracketed, is a note marker', () => {
  assert.equal(isNoteLink(link({ text: '12', inSup: true })), true);
  assert.equal(isNoteLink(link({ text: '[3]' })), true);
  assert.equal(isNoteLink(link({ text: '†' })), true);
});

test('isNoteLink: ordinary links are not notes', () => {
  assert.equal(isNoteLink(link({})), false); // a cross-reference
  assert.equal(isNoteLink(link({ text: '12' })), false); // a plain number, not raised or bracketed
  assert.equal(isNoteLink(link({ text: '[3]', hash: false })), false); // to another page, not a place
  assert.equal(isNoteLink(link({ targetClass: 'chapter-notes-intro', text: 'Notes' })), true); // a class with "note" counts
});

test('noteText: the note without its back-link, tidied', () => {
  assert.equal(noteText('  3.  The source is   disputed. ↩ '), '3. The source is disputed.');
  assert.equal(noteText('↩︎ Back'), 'Back');
});
