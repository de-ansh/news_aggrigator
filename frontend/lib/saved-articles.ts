// Articles can be downloaded to this browser on demand; stars never trigger bulk downloads.
// Pictures from other origins aren't cached, and excerpts stay marked as excerpts.
import { ARTICLE_LIMIT, boundedBody, checkGeneration, offlineGeneration, offlineResponse } from './offline-storage.ts';
const CACHE = 'reader-saved-v1';
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const addresses = (id: number) => [`/article/${id}`, `${API_BASE}/api/articles/${id}`];

export function savedIdFromUrl(url: string): number | null {
  const m = /\/(?:api\/articles|article)\/(\d+)$/.exec(new URL(url).pathname);
  return m ? Number(m[1]) : null;
}

export async function articleDownloaded(id: number): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  return (await Promise.all(addresses(id).map((url) => caches.match(url, { cacheName: CACHE })))).every(Boolean);
}

export async function keepOffline(id: number): Promise<void> {
  if (typeof caches === 'undefined' || !navigator.serviceWorker?.controller) throw new Error('Offline storage is not ready. Reload the app online and try again.');
  if (addresses(id).some((url) => new URL(url, location.origin).origin !== location.origin)) throw new Error('Offline downloads require the same-origin app.');
  const generation = offlineGeneration();
  const cache = await caches.open(CACHE);
  const responses: Response[] = [];
  for (const [index, url] of addresses(id).entries()) {
    const res = await fetch(url, { cache: 'no-store' });
    const expected = index === 0 ? 'text/html' : 'application/json';
    if (!res.ok || res.redirected || !res.headers.get('Content-Type')?.includes(expected)) throw new Error('Could not download this article.');
    const data = await boundedBody(res, ARTICLE_LIMIT);
    responses.push(offlineResponse(data, res));
    checkGeneration(generation);
  }
  try {
    for (const [index, url] of addresses(id).entries()) {
      checkGeneration(generation);
      await cache.put(url, responses[index]);
    }
    checkGeneration(generation);
  } catch (e) {
    await Promise.all(addresses(id).map((url) => cache.delete(url)));
    throw e;
  }
  navigator.storage?.persist?.().catch(() => {});
}

export async function dropOffline(id: number): Promise<void> {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(CACHE);
  await Promise.all(addresses(id).map((url) => cache.delete(url)));
}
