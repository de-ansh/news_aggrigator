import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MarkRefreshGate } from './mark-refresh.ts';
test('newer read supersedes an earlier read that finishes late', () => {
  const gate = new MarkRefreshGate();
  const a = gate.beginRefresh()!, b = gate.beginRefresh()!;
  assert.equal(gate.accepts(a), false);
  assert.equal(gate.accepts(b), true);
});
test('an in-flight read cannot replace a just-added or edited highlight', () => {
  const gate = new MarkRefreshGate();
  const before = gate.beginRefresh()!;
  const finish = gate.beginMutation()!;
  assert.equal(gate.accepts(before), false);
  assert.equal(gate.beginRefresh(), null);
  finish();
  assert.equal(gate.accepts(before), false);
  assert.equal(gate.accepts(gate.beginRefresh()!), true);
});
test('concurrent edits postpone reconciliation until both settle', () => {
  const gate = new MarkRefreshGate();
  const finishA = gate.beginMutation()!, finishB = gate.beginMutation()!;
  finishA(); finishA();
  assert.equal(gate.beginRefresh(), null);
  finishB();
  assert.equal(gate.accepts(gate.beginRefresh()!), true);
});
test('switching readers invalidates every ticket of the previous scope', () => {
  const gate = new MarkRefreshGate();
  const old = gate.beginRefresh()!;
  gate.dispose();
  assert.equal(gate.accepts(old), false);
  assert.equal(gate.beginRefresh(), null);
  assert.equal(gate.beginMutation(), null);
});
