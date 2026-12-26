/** Delays fn until calls stop for `ms`, keeping the last arguments. flush() runs a pending call immediately. */
export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number): { call: (...a: A) => void; flush: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: A | null = null;
  const run = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const args = pending;
    pending = null;
    if (args) fn(...args);
  };
  return {
    call: (...a: A) => {
      pending = a;
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, ms);
    },
    flush: run,
  };
}
