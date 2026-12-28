// Explicit offline copies are private to this app's browser profile, not a public/shared HTTP cache.
export const BOOK_LIMIT = 64 * 1024 * 1024;
export const ARTICLE_LIMIT = 4 * 1024 * 1024;
const GENERATION = 'reader.offlineGeneration';
const CACHE_NAMES = ['reader-pages-v1', 'reader-pages-v2', 'reader-static-v1', 'reader-static-v2', 'reader-books-v1', 'reader-saved-v1'];

export function offlineGeneration(): string | null {
  return typeof localStorage === 'undefined' ? null : localStorage.getItem(GENERATION);
}

export function checkGeneration(expected: string | null): void {
  if (expected !== offlineGeneration()) throw new Error('Offline session ended. Sign in and try again.');
}

/** Clear only Clean Reader storage. A generation change also invalidates open tabs' in-flight downloads. */
export async function clearPrivateOfflineData(notifyWorker = true): Promise<void> {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(GENERATION, crypto.randomUUID());
    for (const key of Object.keys(localStorage)) {
      if (key !== GENERATION && (key.startsWith('reader.') || key.startsWith('reader-'))) localStorage.removeItem(key);
    }
  }
  if (typeof sessionStorage !== 'undefined') {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('reader.') || key.startsWith('reader-')) sessionStorage.removeItem(key);
    }
  }
  if (notifyWorker && typeof navigator !== 'undefined') navigator.serviceWorker?.controller?.postMessage({ type: 'clear-private' });
  if (typeof caches !== 'undefined') await Promise.all(CACHE_NAMES.map((name) => caches.delete(name)));
}

/** A server can omit or understate Content-Length. Count actual bytes, and cancel before storing excess data. */
export async function boundedBody(response: Response, max: number): Promise<ArrayBuffer> {
  const tooLarge = () => new Error(`Too large for offline storage (maximum ${Math.round(max / 1024 / 1024)} MB).`);
  if (Number(response.headers.get('content-length')) > max) {
    await response.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (!response.body) throw new Error('The download did not contain any data.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
  return data.buffer;
}

/** Preserve response security headers, but cached bytes are already decompressed by fetch. */
export function offlineResponse(data: ArrayBuffer, source: Response): Response {
  const headers = new Headers(source.headers);
  headers.delete('Content-Encoding');
  headers.delete('Content-Length');
  return new Response(data, { status: source.status, statusText: source.statusText, headers });
}
