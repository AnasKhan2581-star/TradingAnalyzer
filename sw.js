// Service worker: makes the app installable and lets it open offline.
// Network-first for the app's own files (so updates always win), cached copy only when offline.
// Exchange APIs and other origins are never touched.
const CACHE = 'ta-shell-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // one cached copy per file, whatever its ?v= version
  const key = url.origin + url.pathname;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
        return res;
      })
      .catch(() => caches.match(key).then((r) => r || (req.mode === 'navigate' ? caches.match(url.origin + url.pathname.replace(/[^/]*$/, '')) : undefined)).then((r) => r || Response.error()))
  );
});
