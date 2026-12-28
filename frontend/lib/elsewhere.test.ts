import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readElsewhere } from './elsewhere.ts';

const at = (iso: string) => Date.parse(iso);

test('another device saved a different place after this one: offer it', () => {
  assert.equal(readElsewhere({ position: '120', updatedAt: '2026-12-28T10:05:00Z' }, { position: '40', since: at('2026-12-28T10:00:00Z') }), true);
});

test('no offer for this device’s own save, an older save, or the same place', () => {
  assert.equal(readElsewhere({ position: '40', updatedAt: '2026-12-28T10:05:00Z' }, { position: '40', since: at('2026-12-28T10:00:00Z') }), false);
  assert.equal(readElsewhere({ position: '120', updatedAt: '2026-12-28T09:59:00Z' }, { position: '40', since: at('2026-12-28T10:00:00Z') }), false);
  assert.equal(readElsewhere(null, { position: '40', since: 0 }), false);
});
