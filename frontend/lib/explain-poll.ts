type Pending = { pending: true };
const ASK_EVERY_MS = 4000;
const ASK_TIMES = 10; // server waits at most 20s per ask; 4s between asks

function wait(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); signal.removeEventListener('abort', stop); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });
}

/** Rejoin the server's private background job without keeping a request open past proxy timeouts.
 * Changing passage/mode or closing the panel aborts only this poll, not the server's shared job. */
export async function pollExplanation<T extends object>(
  ask: (signal: AbortSignal) => Promise<T | Pending>, signal: AbortSignal,
  options: { attempts?: number; intervalMs?: number } = {},
): Promise<T> {
  const { attempts = ASK_TIMES, intervalMs = ASK_EVERY_MS } = options;
  for (let i = 0; i < attempts; i++) {
    signal.throwIfAborted();
    const response = await ask(signal);
    signal.throwIfAborted();
    if (!('pending' in response)) return response;
    if (i + 1 < attempts) await wait(intervalMs, signal);
  }
  throw Error('This is taking longer than usual. Close the panel and try again in a few minutes.');
}
