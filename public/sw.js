// App-shell cache only. API responses (TCGdex) are never cached here.
const CACHE = 'card-vault-v2';
const NAV_TIMEOUT_MS = 3000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Network first for navigation so updates land; cache first for static assets.
  if (e.request.mode === 'navigate') {
    // Weak signal: if the network hasn't answered in 3 s, open the saved copy (the fetch still updates the cache).
    const network = fetch(e.request).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    });
    const cached = () => caches.match(e.request).then((r) => r || caches.match('./index.html'));
    e.respondWith(
      new Promise((resolve) => {
        let done = false;
        const finish = (r) => {
          if (!done && r) {
            done = true;
            resolve(r);
          }
        };
        const timer = setTimeout(() => cached().then(finish), NAV_TIMEOUT_MS);
        network
          .then((r) => {
            clearTimeout(timer);
            finish(r);
          })
          .catch(() => {
            clearTimeout(timer);
            cached().then((r) => finish(r || Response.error()));
          });
      })
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then(
      (hit) =>
        hit ||
        fetch(e.request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return res;
        })
    )
  );
});
