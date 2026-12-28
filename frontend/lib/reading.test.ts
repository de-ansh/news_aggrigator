import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, chapterMinutesLeft, minutesLeft, neighbours, parseSettings, rememberPosition, resolveTheme } from './reading.ts';

test('settings: saved values are kept, bad ones fall back, old EPUB size and theme carry over', () => {
  assert.deepEqual(parseSettings(null, {}), DEFAULTS);
  assert.deepEqual(
    parseSettings(JSON.stringify({ size: 120, font: 'sans', spacing: 'loose', width: 'wide', theme: 'sepia', align: 'justify' }), {}),
    { size: 120, font: 'sans', spacing: 'loose', width: 'wide', theme: 'sepia', align: 'justify', layout: 'pages' },
  );
  assert.equal(parseSettings(JSON.stringify({ align: 'centre' }), {}).align, 'left'); // unknown: the default
  assert.deepEqual(parseSettings(JSON.stringify({ size: 9999, font: 'comic', theme: 'pink' }), {}), DEFAULTS);
  assert.deepEqual(parseSettings('not json', {}), DEFAULTS);
  assert.deepEqual(parseSettings(null, { size: '130', theme: 'dark' }), { ...DEFAULTS, size: 130, theme: 'dark' });
});

test('auto theme follows the device', () => {
  assert.equal(resolveTheme('auto', true), 'dark');
  assert.equal(resolveTheme('auto', false), 'light');
  assert.equal(resolveTheme('sepia', true), 'sepia');
});

test('minutes left from words and how far in; never "0 min" before the end', () => {
  assert.equal(minutesLeft(2300, 0), 10);
  assert.equal(minutesLeft(2300, 0.5), 5);
  assert.equal(minutesLeft(2300, 0.99), 1);
  assert.equal(minutesLeft(2300, 1), 0);
});

test('chapter minutes count the locations left in the same chapter only', () => {
  const locs = ['epubcfi(/6/4!/4/2)', 'epubcfi(/6/4!/4/10)', 'epubcfi(/6/4!/4/20)', 'epubcfi(/6/6!/4/2)', 'epubcfi(/6/6!/4/8)'];
  assert.equal(chapterMinutesLeft(locs, 0), 3); // 2 more locations of ~1600 characters
  assert.equal(chapterMinutesLeft(locs, 2), 1); // last page of the chapter
  assert.equal(chapterMinutesLeft(locs, 3), 2);
  assert.equal(chapterMinutesLeft([], 0), null);
});

test('article positions are remembered, the oldest dropped past the limit', () => {
  let m = rememberPosition([], 1, 0.4, 2);
  m = rememberPosition(m, 2, 0.1, 2);
  m = rememberPosition(m, 1, 0.6, 2); // updating moves it to newest
  m = rememberPosition(m, 3, 0.2, 2);
  assert.deepEqual(m, [[1, 0.6], [3, 0.2]]);
});

test('previous and next article come from the list the reader came from', () => {
  assert.deepEqual(neighbours([5, 9, 2], 9), { prev: 5, next: 2 });
  assert.deepEqual(neighbours([5, 9, 2], 5), { prev: null, next: 9 });
  assert.deepEqual(neighbours([5, 9, 2], 7), { prev: null, next: null });
});

test('parseSettings: page turns or scrolling, pages by default', () => {
  assert.equal(parseSettings(null, {}).layout, 'pages');
  assert.equal(parseSettings(JSON.stringify({ layout: 'scroll' }), {}).layout, 'scroll');
  assert.equal(parseSettings(JSON.stringify({ layout: 'sideways' }), {}).layout, 'pages');
});
