import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookmarklet } from './bookmarklet.ts';

test('the bookmark opens this app’s Save page with the current page’s address and title', () => {
  const code = bookmarklet('https://reader.example');
  assert.ok(code.startsWith('javascript:'));
  // Run it against a fake page and capture what it opens.
  let opened = '';
  const run = new Function('location', 'document', 'open', decodeURIComponent(code.slice('javascript:'.length)));
  run({ href: 'https://blog.example/post?a=1&b=2' }, { title: 'Tom & Jerry' }, (u: string) => { opened = u; });
  const u = new URL(opened);
  assert.equal(u.origin + u.pathname, 'https://reader.example/save');
  assert.equal(u.searchParams.get('url'), 'https://blog.example/post?a=1&b=2');
  assert.equal(u.searchParams.get('title'), 'Tom & Jerry');
});
