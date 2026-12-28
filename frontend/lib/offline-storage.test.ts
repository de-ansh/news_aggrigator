import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boundedBody, checkGeneration, offlineResponse } from './offline-storage.ts';

test('accepts an exact bound even without content-length', async () => {
  assert.equal(await boundedBody(new Response('1234'), 4).then((b) => new TextDecoder().decode(b)), '1234');
});

test('rejects an excessive declared size before consuming download', async () => {
  let cancelled = false;
  const stream = new ReadableStream({ cancel() { cancelled = true; } });
  await assert.rejects(boundedBody(new Response(stream, { headers: { 'Content-Length': '100' } }), 10), /Too large/);
  assert.equal(cancelled, true);
});

test('counts actual streamed bytes even if the declared size lies', async () => {
  let count = 0, cancelled = false;
  const stream = new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(4)); count++; }, cancel() { cancelled = true; } });
  await assert.rejects(boundedBody(new Response(stream, { headers: { 'Content-Length': '1' } }), 10), /Too large/);
  assert.equal(cancelled, true);
  assert.ok(count <= 4);
});

test('a download started in another generation cannot be stored', () => {
  assert.throws(() => checkGeneration('previous'), /Offline session ended/);
  assert.doesNotThrow(() => checkGeneration(null));
});

test('offline HTML retains its security policy and removes stale encoding metadata', async () => {
  const original = new Response('<p>fixture</p>', {headers: {'Content-Security-Policy': "default-src 'self'", 'Content-Encoding': 'gzip', 'Content-Length': '99'}});
  const result = offlineResponse(await original.arrayBuffer(), original);
  assert.equal(result.headers.get('Content-Security-Policy'), "default-src 'self'");
  assert.equal(result.headers.get('Content-Encoding'), null);
  assert.equal(await result.text(), '<p>fixture</p>');
});
