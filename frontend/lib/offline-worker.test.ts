import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const script = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const worker = vm.createContext({ self: { addEventListener() {} } });
vm.runInContext(script, worker);
const kind = (path: string) => vm.runInContext(`routeKind(${JSON.stringify(path)})`, worker);
test('offline cache policy excludes credentials, admin and arbitrary API endpoints', () => {
  for (const path of ['/api/drive/token', '/api/drive/status', '/drive/callback', '/oauth2/sign_out', '/api/articles/medium/free-version', '/api/admin', '/api/backup', '/api/saved-articles/collections', '/api/saved-articles/search', '/api/listen-queue', '/about', '/privacy']) assert.equal(kind(path), null, path);
});
test('reader assets, library metadata and explicitly downloaded article routes are distinct', () => {
  assert.equal(kind('/_next/static/chunk.js'), 'static');
  assert.equal(kind('/icon.svg'),'static');
  assert.equal(kind('/pdfjs/wasm/fixture.wasm'), 'static');
  assert.equal(kind('/book/123'), 'page');
  assert.equal(kind('/api/books'), 'api');
  assert.equal(kind('/reading/downloads'), 'page');
  assert.equal(kind('/api/books/123/marks'), 'api');
  assert.equal(kind('/article/123'), 'saved-page');
  assert.equal(kind('/api/articles/123'), 'saved-api');
});
