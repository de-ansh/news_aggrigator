import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pollExplanation } from './explain-poll.ts';

test('pending is retried until a real explanation arrives', async () => {
  const c = new AbortController(); let calls = 0;
  const result = await pollExplanation<{simpler:string}>(async () => ++calls === 3 ? {simpler:'Ready'} : {pending:true}, c.signal, {intervalMs:0});
  assert.equal(calls,3); assert.deepEqual(result,{simpler:'Ready'});
});
test('closing or switching mode cancels polling without sending another request', async () => {
  const c = new AbortController(); let calls = 0;
  await assert.rejects(pollExplanation(async () => {calls++; c.abort(); return {pending:true};},c.signal,{intervalMs:0}), {name:'AbortError'});
  assert.equal(calls,1);
});
test('bounded pending retries produce a recoverable error', async () => {
  const c = new AbortController(); let calls = 0;
  await assert.rejects(pollExplanation(async () => {calls++; return {pending:true};},c.signal,{attempts:2,intervalMs:0}), /taking longer than usual/);
  assert.equal(calls,2);
});
