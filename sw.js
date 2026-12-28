// Keeps the app itself on the phone so it opens with no network. Family data is not handled here.
// Raise VERSION whenever a file in FILES is added or removed.
const VERSION = 'care-circle-1';
const FILES = ['./', 'styles.css', 'icon.svg', 'manifest.webmanifest', ...['app', 'core', 'crypto', 'demo', 'store', 'strings', 'sync', 'ui'].map((f) => `src/${f}.js`)];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  // Network first with a short wait, so updates arrive; the saved copy when offline or slow.
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const key = e.request.mode === 'navigate' ? './' : e.request;
    const net = fetch(e.request).then((res) => { if (res.ok) cache.put(key, res.clone()); return res; });
    const saved = await cache.match(key);
    if (!saved) return net;
    return Promise.race([net.catch(() => saved), new Promise((r) => { setTimeout(() => r(saved), 2500); })]);
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => (all[0] ? all[0].focus() : self.clients.openWindow('./'))));
});
