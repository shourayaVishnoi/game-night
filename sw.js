// Service worker: makes Game Night installable and quick to reopen.
// Files are always fetched fresh when online; the cache is only used offline.
const CACHE = 'gn-v1';
const CORE = ['/', '/css/style.css', '/css/games.css', '/css/sketch.css', '/css/fonts.css', '/js/app.js', '/js/net.js', '/js/sfx.js', '/js/games/index.js', '/vendor/peerjs.min.js', '/img/favicon-64.png', '/img/logo-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Network first, so every player always runs the latest version; the cache is only an offline fallback.
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req.mode === 'navigate' ? '/' : req, copy)); }
    return res;
  }).catch(() => caches.match(req.mode === 'navigate' ? '/' : req)));
});
