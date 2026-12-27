export type ProgressBody = { position: string; percent: number; finished?: boolean; clientUpdatedAt: string };
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const PREFIX = 'reader.pendingProgress.';

/** Keep a save that could not reach the server (offline). One per book: a later save replaces an earlier one. */
export function queueProgress(store: Store, bookId: number, body: ProgressBody): void {
  store.setItem(PREFIX + bookId, JSON.stringify(body));
}

/**
 * Send every queued save. Each keeps the time it was made, and the server keeps only the newest save,
 * so a late upload never overwrites what another device saved since.
 */
export async function sendPending(store: Store, send: (bookId: number, body: ProgressBody) => Promise<boolean>): Promise<void> {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k?.startsWith(PREFIX)) keys.push(k);
  }
  for (const k of keys) {
    const raw = store.getItem(k);
    if (!raw) continue;
    const ok = await send(Number(k.slice(PREFIX.length)), JSON.parse(raw)).catch(() => false);
    if (ok && store.getItem(k) === raw) store.removeItem(k); // a newer save queued meanwhile stays
  }
}

export function clearPending(store: Store): void {
  for (let i = store.length - 1; i >= 0; i--) {
    const k = store.key(i);
    if (k?.startsWith(PREFIX)) store.removeItem(k);
  }
}
