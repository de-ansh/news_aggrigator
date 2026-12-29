import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PALETTE } from './reading.ts';
import { savedTheme } from './theme.ts';

const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const block = (selector: string) => {
  const at = css.indexOf(selector + ' {');
  assert.notEqual(at, -1, `globals.css has no ${selector} block`);
  return css.slice(at, css.indexOf('}', at));
};

test('every page uses the reading theme’s colours, so the list and an article always match', () => {
  for (const [name, p] of Object.entries(PALETTE)) {
    const b = block(`:root[data-theme='${name}']`);
    for (const [v, value] of [['--bg', p.background], ['--bg-alt', p.bgAlt], ['--text', p.color], ['--text-muted', p.muted], ['--border', p.border], ['--accent', p.accent]])
      assert.match(b, new RegExp(`${v}: ${value};`), `${name} ${v}`);
  }
});

test('the saved theme: Auto (or nothing saved) follows the device; older saves still count', () => {
  const store = (v: Record<string, string>) => ({ getItem: (k: string) => v[k] ?? null });
  assert.equal(savedTheme(store({})), null);
  assert.equal(savedTheme(store({ 'reader.settings': JSON.stringify({ theme: 'auto' }) })), null);
  assert.equal(savedTheme(store({ 'reader.settings': JSON.stringify({ theme: 'sepia' }) })), 'sepia');
  assert.equal(savedTheme(store({ 'reader.epub.theme': 'dark' })), 'dark');
  assert.equal(savedTheme(store({ 'reader.settings': JSON.stringify({ theme: 'auto' }), 'reader.epub.theme': 'dark' })), null);
  assert.equal(savedTheme(store({ 'reader.settings': '{bad' })), null);
  assert.equal(savedTheme(store({ 'reader.settings': JSON.stringify({ theme: 'neon' }) })), null);
});
