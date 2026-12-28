'use client';

import { BOOK_LIMIT, boundedBody, checkGeneration, offlineGeneration, offlineResponse } from './offline-storage.ts';

// Explicit copies are kept in Cache Storage. Opening a streamed PDF must not automatically fetch its entire file.
const CACHE = 'reader-books-v1';
const key = (fileId: string) => `/offline-book/${encodeURIComponent(fileId)}`;

export async function readOfflineBook(fileId: string): Promise<ArrayBuffer | null> {
  if (typeof caches === 'undefined') return null;
  const res = await caches.match(key(fileId), { cacheName: CACHE }).catch(() => undefined);
  return res ? res.arrayBuffer() : null;
}

export async function saveOfflineBook(fileId: string, download: () => Promise<Response>, bookId: number): Promise<void> {
  if (typeof caches === 'undefined' || !navigator.serviceWorker?.controller) throw new Error('Offline storage is not ready. Reload the app online and try again.');
  const generation = offlineGeneration();
  const cache = await caches.open(CACHE);
  // Cache the HTML document as well as bytes. An already-open SPA route may otherwise only have an RSC payload;
  // it must still open after a full offline reload. The service worker provides the reader JS and PDF assets.
  const pages = await caches.open('reader-pages-v2');
  for (const [path, expected] of [[`/book/${bookId}`, 'text/html'], ['/library', 'text/html'], ['/api/books', 'application/json']]) {
    const source = await fetch(path, { cache: 'no-store' });
    if (!source.ok || source.redirected || !source.headers.get('Content-Type')?.includes(expected)) throw new Error('Open this book while online before downloading.');
    const data = await boundedBody(source, 4 * 1024 * 1024);
    checkGeneration(generation);
    await pages.put(path, offlineResponse(data, source));
  }
  const data = await boundedBody(await download(), BOOK_LIMIT);
  if (!data.byteLength) throw new Error('The download was empty.');
  checkGeneration(generation);
  await cache.put(key(fileId), new Response(data, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(data.byteLength) } }));
  checkGeneration(generation);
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
