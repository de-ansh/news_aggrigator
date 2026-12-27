'use client';

// Downloaded books are kept in the browser (Cache Storage), so a book opened once reopens instantly and without a
// connection. The service worker (public/sw.js) deletes this cache, with the rest, on sign-out.
const CACHE = 'reader-books-v1';
const key = (fileId: string) => `/offline-book/${encodeURIComponent(fileId)}`;

export async function readOfflineBook(fileId: string): Promise<ArrayBuffer | null> {
  if (typeof caches === 'undefined') return null;
  const res = await caches.match(key(fileId), { cacheName: CACHE }).catch(() => undefined);
  return res ? res.arrayBuffer() : null;
}

// shortcut: a book replaced in Drive under the same file keeps its old copy here until it is removed from the shelf.
export async function saveOfflineBook(fileId: string, data: ArrayBuffer): Promise<void> {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(CACHE);
  await cache.put(key(fileId), new Response(data, { headers: { 'Content-Type': 'application/octet-stream' } }));
  // Ask the browser not to clear stored books when space runs low (installed apps usually get this).
  navigator.storage?.persist?.().catch(() => {});
}

export async function removeOfflineBook(fileId: string): Promise<void> {
  if (typeof caches === 'undefined') return;
  await (await caches.open(CACHE)).delete(key(fileId));
}

/** The Drive file ids of every book stored on this device, for the Library's "Offline" mark. */
export async function offlineBookIds(): Promise<Set<string>> {
  if (typeof caches === 'undefined') return new Set();
  const keys = await (await caches.open(CACHE)).keys().catch(() => []);
  const prefix = '/offline-book/';
  return new Set(keys.map((r) => new URL(r.url).pathname).filter((p) => p.startsWith(prefix)).map((p) => decodeURIComponent(p.slice(prefix.length))));
}
