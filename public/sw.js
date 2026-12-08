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

// Build files are named like assets/scan-BV6oY7T3.js. When a new build of one is cached,
// drop the older builds of that same file so the cache doesn't grow with every update.
const BUILD_FILE = /\/assets\/(.+)-[\w-]{8}\.(\w+)$/;
async function pruneOldBuilds(cache, url) {
  const m = url.pathname.match(BUILD_FILE);
  if (!m) return;
  for (const req of await cache.keys()) {
    const p = new URL(req.url).pathname;
    const o = p.match(BUILD_FILE);
    if (o && p !== url.pathname && o[1] === m[1] && o[2] === m[2]) await cache.delete(req);
  }
}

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
  // The card index and price files change weekly or daily: answer from the cache at once and refresh it in the background.
  if (/\/data\/(card-index\.(json|bin)|sealed\.json|prices\/[\w-]+\.json)$/.test(url.pathname)) {
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(e.request);
        const refresh = fetch(e.request)
          .then(async (res) => {
            if (res.ok) await c.put(e.request, res.clone());
            return res;
          })
          .catch(() => hit || Response.error());
        if (hit) {
          e.waitUntil(refresh.catch(() => {}));
          return hit;
        }
        return refresh;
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
            caches.open(CACHE).then((c) => c.put(e.request, copy).then(() => pruneOldBuilds(c, url)));
          }
          return res;
        })
    )
  );
});
