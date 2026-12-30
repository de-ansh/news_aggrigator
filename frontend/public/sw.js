// Clean Reader offline storage is browser-local. Keep only reader routes/assets, never auth/Drive/token responses.
const PAGES = 'reader-pages-v2';
const STATIC = 'reader-static-v2';
const BOOKS = 'reader-books-v1';
const SAVED = 'reader-saved-v1';
const KEEP = [PAGES, STATIC, BOOKS, SAVED];
let generation = 0;
let signedOut = false;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith('reader-') && !KEEP.includes(n)).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

async function clearPrivate() {
  generation++;
  signedOut = true;
  await Promise.all([ ...KEEP, 'reader-pages-v1', 'reader-static-v1' ].map((n) => caches.delete(n)));
  for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ type: 'private-cleared' });
}
self.addEventListener('message', (event) => {
  if (event.data?.type === 'clear-private') event.waitUntil(clearPrivate());
});

const keepable = (res) => res.ok && res.type === 'basic' && !res.redirected;
const MAX_PAGES = 200;
const MAX_PAGE_BYTES = 4 * 1024 * 1024;

// Never store signed-out redirects or arbitrary endpoints, even when they happen to return 200.
function routeKind(path) {
  if (path === '/icon.svg' || path.startsWith('/_next/static/') || path.startsWith('/pdfjs/')) return 'static';
  if (path === '/' || path === '/library' || path === '/reading' || path === '/reading/downloads' || /^\/book\/\d+$/.test(path)) return 'page';
  if (/^\/article\/\d+$/.test(path)) return 'saved-page';
  if (/^\/api\/articles\/\d+$/.test(path)) return 'saved-api';
  if (path === '/api/me' || path === '/api/books' || path === '/api/articles' || path === '/api/articles/starred' ||
      path === '/api/collections' || /^\/api\/(?:books|articles)\/\d+\/marks$/.test(path)) return 'api';
  return null;
}

async function remember(name, req, res, started) {
  if (started !== generation || (signedOut && name !== STATIC)) return;
  // Obtain a handle before processing bytes. Sign-out deletes the named cache; a late write to this handle cannot put
  // data in a new named cache, and the generation check also stops writes which have not started.
  const cache = await caches.open(name);
  if (started !== generation || (signedOut && name !== STATIC)) return;
  if (name === PAGES) {
    if (Number(res.headers.get('Content-Length')) > MAX_PAGE_BYTES || !res.body) return;
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_PAGE_BYTES) { void reader.cancel(); return; }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    if (started !== generation || (signedOut && name !== STATIC)) return;
    const headers = new Headers(res.headers);
    headers.delete('Content-Encoding'); headers.delete('Content-Length');
    res = new Response(new Blob(chunks), { status: res.status, statusText: res.statusText, headers });
  }
  if (started !== generation || (signedOut && name !== STATIC)) return;
  await cache.put(req, res);
  if (name === PAGES) {
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_PAGES)).map((k) => cache.delete(k)));
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/oauth2/sign_out') {
    event.waitUntil(clearPrivate());
    return;
  }
  if (req.method !== 'GET') return;
  const kind = routeKind(url.pathname);
  if (!kind) return;
  const started = generation;
  const liveMarks = /^\/api\/(?:books|articles)\/\d+\/marks$/.test(url.pathname) && url.searchParams.has('reader-live');
  // Live mark synchronization must not return a stale offline snapshot. Successful live reads refresh the ordinary
  // offline snapshot rather than create hundreds of cache entries keyed by their one-time freshness nonce.
  const cacheRequest = liveMarks ? new Request(new URL(url.pathname, url.origin), { headers: req.headers, credentials: req.credentials }) : req;
  if (kind === 'static') {
    event.respondWith(caches.match(req, { cacheName: STATIC }).then((hit) => hit || fetch(req).then((res) => {
      if (keepable(res)) event.waitUntil(remember(STATIC, req, res.clone(), started).catch(() => {}));
      return res;
    })));
    return;
  }
  event.respondWith(fetch(req).then((res) => {
    if (url.pathname === '/api/me') {
      if (keepable(res) && res.headers.get('Content-Type')?.includes('application/json') && started === generation) signedOut = false;
      else if (res.status === 401 || res.status === 403 || res.redirected) event.waitUntil(clearPrivate());
    } else if (res.status === 401 || res.status === 403 || res.redirected) {
      event.waitUntil(clearPrivate());
    }
    // Article bodies/pages live only in the explicit saved cache, not in the general browsing cache.
    const contentType = res.headers.get('Content-Type') ?? '';
    const matches = kind === 'api' ? contentType.includes('application/json') : kind === 'page' && (contentType.includes('text/html') || contentType.includes('text/x-component'));
    if (keepable(res) && matches) event.waitUntil(remember(PAGES, cacheRequest, res.clone(), started).catch(() => {}));
    return res;
  }).catch(async () => {
    if (liveMarks || signedOut || started !== generation) return Response.error();
    const cacheName = kind.startsWith('saved-') ? SAVED : PAGES;
    const hit = await caches.match(req, { cacheName });
    return started === generation && !signedOut && hit ? hit : Response.error();
  }));
});
