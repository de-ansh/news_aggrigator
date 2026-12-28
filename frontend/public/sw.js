// Clean Reader service worker: lets pages, data and books opened before work without a connection.
// Pages and API data: network first, the last good copy when offline. Versioned build files: cache first.
const PAGES = 'reader-pages-v1';
const STATIC = 'reader-static-v1';
const BOOKS = 'reader-books-v1'; // written by lib/offline-books.ts
const SAVED = 'reader-saved-v1'; // saved articles, written by lib/saved-articles.ts; never trimmed
const KEEP = [PAGES, STATIC, BOOKS, SAVED];

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => !KEEP.includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// A response worth keeping: a real answer from this site, not a sign-in redirect or an error.
const keepable = (res) => res.ok && res.type === 'basic' && !res.redirected;

// Store a copy; the pages cache keeps only the newest MAX_PAGES entries (put re-adds an entry at the end).
const MAX_PAGES = 400;
async function remember(name, req, res) {
  const cache = await caches.open(name);
  await cache.put(req, res);
  if (name !== PAGES) return;
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_PAGES)).map((k) => cache.delete(k)));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Google Drive, sign-in: never touched

  if (url.pathname.startsWith('/oauth2/')) {
    // Signing out: forget everything stored for this user, so the next person on this device sees none of it.
    if (url.pathname === '/oauth2/sign_out') event.waitUntil(Promise.all(KEEP.map((n) => caches.delete(n))));
    return;
  }
  if (req.method !== 'GET') return; // saves go straight to the server; the app queues them when offline
  // Drive tokens and the sign-in callback (its address holds a one-time code) must never be stored or replayed.
  if (url.pathname.startsWith('/api/drive/') || url.pathname.startsWith('/drive/')) return;

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (keepable(res)) event.waitUntil(remember(STATIC, req, res.clone()));
        return res;
      })),
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (keepable(res)) event.waitUntil(remember(PAGES, req, res.clone()));
        return res;
      })
      // ignoreVary: Next.js varies pages on router headers, which differ between visits
      .catch(async () =>
        (await caches.match(req, { cacheName: PAGES, ignoreVary: true })) ||
        (await caches.match(req, { cacheName: SAVED, ignoreVary: true })) ||
        Response.error(),
      ),
  );
});
