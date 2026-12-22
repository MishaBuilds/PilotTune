/**
 * PilotTune offline app shell (PR-5). Cache-first for same-origin GET
 * requests only; remote origins are never cached or intercepted. Kept
 * intentionally tiny: no precache list of hashed assets (they are cached
 * on first fetch), no background sync, no push.
 */
/* eslint-disable no-undef -- service worker globals (self, caches) are
   provided by the browser; the shared eslint config has no serviceworker
   globals entry and the root config is out of scope for this PR. */
const CACHE = 'pilottune-shell-v2';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['/', '/favicon.svg', '/manifest.webmanifest']))
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      for (const key of keys) {
        if (key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never touch remote resources
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // Navigations are network-first: a rebuilt bundle must not serve a
      // stale index.html that references removed hashed assets. The cached
      // shell is only the offline fallback.
      if (request.mode === 'navigate') {
        try {
          const response = await fetch(request);
          if (response.ok) cache.put('/', response.clone());
          return response;
        } catch (error) {
          const shell = await cache.match('/', { ignoreSearch: true });
          if (shell !== undefined) return shell;
          throw error;
        }
      }
      const hit = await cache.match(request, { ignoreSearch: true });
      if (hit !== undefined) return hit;
      try {
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      } catch (error) {
        if (request.mode === 'navigate') {
          const shell = await cache.match('/', { ignoreSearch: true });
          if (shell !== undefined) return shell;
        }
        throw error;
      }
    })(),
  );
});
