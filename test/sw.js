// Testversionens service worker. Rör bara sina egna sparade filer, inte den vanliga appens.
const PREFIX = 'skytteappen-test-';
const CACHE = PREFIX + 'v2';
const FILES = ['./', './index.html', './app.css', './app.js', './scorer.js', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png',
  './og/og-design.css', './og/og-design.js', './og/fonts/familjen-grotesk-latin-wght-normal.woff2', './og/fonts/familjen-grotesk-latin-ext-wght-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => c.match(e.request, { ignoreSearch: true }).then(hit => hit || c.match('./index.html')))));
});
