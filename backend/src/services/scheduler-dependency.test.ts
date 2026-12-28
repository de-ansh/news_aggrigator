import { test } from 'node:test';
import assert from 'node:assert/strict';
import cron from 'node-cron';

test('the scheduler can create and stop a task with the patched UUID dependency', () => {
  const task = cron.schedule('*/30 * * * *', () => {}, { scheduled: false });
  try {
    assert.ok(task);
    assert.equal(typeof task.start, 'function');
    assert.equal(typeof task.stop, 'function');
  } finally {
    task.stop();
  }
});
