import { test } from 'node:test';
import assert from 'node:assert/strict';
import { queueProgress, sendPending } from './pending-progress.ts';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
}
const save = (position: string, at: string) => ({ position, percent: 0.5, clientUpdatedAt: at });

test('a save made offline is sent later with the time it was made, so a newer save from another device still wins', async () => {
  const s = memoryStorage();
  queueProgress(s, 7, save('12', '2026-12-27T10:00:00.000Z'));
  const sent: unknown[] = [];
  await sendPending(s, async (id, body) => (sent.push([id, body]), true));
  assert.deepEqual(sent, [[7, save('12', '2026-12-27T10:00:00.000Z')]]);
  assert.equal(s.length, 0);
});

test('only the latest offline save of a book is kept', async () => {
  const s = memoryStorage();
  queueProgress(s, 7, save('12', '2026-12-27T10:00:00.000Z'));
  queueProgress(s, 7, save('13', '2026-12-27T10:01:00.000Z'));
  queueProgress(s, 8, save('3', '2026-12-27T10:02:00.000Z'));
  const sent: [number, { position: string }][] = [];
  await sendPending(s, async (id, body) => (sent.push([id, body]), true));
  assert.deepEqual(sent.map(([id, b]) => [id, b.position]).sort(), [[7, '13'], [8, '3']]);
});

test('a save that still fails stays queued for the next try', async () => {
  const s = memoryStorage();
  queueProgress(s, 7, save('12', '2026-12-27T10:00:00.000Z'));
  await sendPending(s, async () => false);
  assert.equal(s.length, 1);
  await sendPending(s, async () => { throw new Error('offline'); });
  assert.equal(s.length, 1);
});

test('other localStorage entries are left alone', async () => {
  const s = memoryStorage();
  s.setItem('reader.driveToken', 'x');
  await sendPending(s, async () => true);
  assert.equal(s.getItem('reader.driveToken'), 'x');
});

test('a delayed acknowledgement cannot discard a newer journal entry', async()=>{
  const {acknowledgeProgress,readPendingProgress,newerLocalProgress}=await import('./pending-progress.ts');
  const s=memoryStorage();
  const a=save('12','2026-12-27T10:00:00.000Z');
  const b=save('13','2026-12-27T10:01:00.000Z');
  queueProgress(s,7,a);queueProgress(s,7,b);queueProgress(s,7,a);
  acknowledgeProgress(s,7,a);
  assert.deepEqual(readPendingProgress(s,7),b);
  assert.deepEqual(newerLocalProgress(readPendingProgress(s,7),{updatedAt:a.clientUpdatedAt}),b);
  assert.equal(newerLocalProgress(readPendingProgress(s,7),{updatedAt:'2026-12-27T10:02:00.000Z'}),null);
  acknowledgeProgress(s,7,b);assert.equal(s.length,0);
});
