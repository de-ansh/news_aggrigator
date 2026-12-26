import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { debounce } from './debounce.ts';

test('runs once with the last arguments after the quiet period', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const calls: string[] = [];
  const d = debounce((pos: string) => calls.push(pos), 2000);
  d.call('1');
  mock.timers.tick(1000);
  d.call('2');
  mock.timers.tick(1000);
  d.call('3');
  mock.timers.tick(1999);
  assert.deepEqual(calls, []);
  mock.timers.tick(1);
  assert.deepEqual(calls, ['3']);
  mock.timers.reset();
});

test('flush runs a pending call now, and only once', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const calls: string[] = [];
  const d = debounce((pos: string) => calls.push(pos), 2000);
  d.call('7');
  d.flush();
  assert.deepEqual(calls, ['7']);
  mock.timers.tick(5000);
  assert.deepEqual(calls, ['7']);
  mock.timers.reset();
});

test('flush with nothing pending does nothing', () => {
  const calls: string[] = [];
  debounce((pos: string) => calls.push(pos), 2000).flush();
  assert.deepEqual(calls, []);
});
