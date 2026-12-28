// Saved (starred) articles are kept on the device for reading offline: the article page and its data, in their own
// cache that is never trimmed. The service worker (public/sw.js) reads it when offline and deletes it on sign-out.
// shortcut: pictures are not kept (they come from other sites; Chrome counts each such copy as ~7 MB of storage).
const CACHE = 'reader-saved-v1';
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const addresses = (id: number) => [`/article/${id}`, `${API_BASE}/api/articles/${id}`];

/** What to fetch and what to drop so the device holds exactly the saved articles. */
export function savedPlan(held: number[], saved: number[]): { fetch: number[]; drop: number[] } {
  return { fetch: saved.filter((id) => !held.includes(id)), drop: held.filter((id) => !saved.includes(id)) };
}

export function savedIdFromUrl(url: string): number | null {
  const m = /\/(?:api\/articles|article)\/(\d+)$/.exec(new URL(url).pathname);
  return m ? Number(m[1]) : null;
}

export async function keepOffline(id: number): Promise<void> {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(CACHE);
  for (const url of addresses(id)) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok || res.redirected) throw new Error(`Could not keep article ${id}`); // e.g. signed out
    await cache.put(url, res);
  }
  navigator.storage?.persist?.().catch(() => {});
}

export async function dropOffline(id: number): Promise<void> {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(CACHE);
  await Promise.all(addresses(id).map((url) => cache.delete(url)));
}

/** Bring this device in line with the saved list (saves made on other devices included). */
export async function syncSaved(saved: number[]): Promise<void> {
  if (typeof caches === 'undefined') return;
  const keys = await (await caches.open(CACHE)).keys();
  const held = [...new Set(keys.map((r) => savedIdFromUrl(r.url)).filter((id): id is number => id !== null))];
  const { fetch: get, drop } = savedPlan(held, saved);
  for (const id of drop) await dropOffline(id);
  for (const id of get) await keepOffline(id).catch(() => {});
}
