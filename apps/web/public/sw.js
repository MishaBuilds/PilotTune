/**
 * PilotTune offline app shell. Works from any subpath: every URL is resolved
 * against the service worker's own scope, never the origin root.
 *
 * - Navigations: network-first, cached shell as offline fallback.
 * - Same-origin GET assets: cache-first, then network (and cache on success).
 * - Cross-origin requests: never intercepted or cached.
 *
 * Kept intentionally tiny: no precache list of hashed assets (they are cached
 * on first fetch), no background sync, no push.
 */
/* eslint-disable no-undef -- service worker globals (self, caches) are
   provided by the browser; the shared eslint config has no serviceworker
   globals entry and the root config is out of scope for this PR. */
const CACHE = 'pilottune-shell-v7';
const CACHE_PREFIX = 'pilottune-';
const SCOPE = new URL('./', self.location).href;
const SHELL = SCOPE;
const PRECACHE = [SHELL, new URL('favicon.svg', SCOPE).href, new URL('manifest.webmanifest', SCOPE).href];

async function precacheShell(cache) {
  await cache.addAll(PRECACHE);
  // Cache the hashed JS/CSS referenced by index.html too: the first page
  // load happened before this worker controlled the client, so otherwise an
  // immediate offline reload would have the shell but no entry script.
  try {
    const response = await fetch(SHELL, { cache: 'reload' });
    if (!response.ok) return;
    await cache.put(SHELL, response.clone());
    const html = await response.text();
    const assets = [];
    for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const raw = match[1];
      if (raw === undefined) continue;
      const url = new URL(raw, SCOPE);
      if (url.origin !== self.location.origin) continue;
      if (!url.href.startsWith(self.registration.scope)) continue;
      if (url.href === SHELL) continue;
      if (url.pathname.endsWith('/sw.js')) continue;
      assets.push(url.href);
    }
    if (assets.length > 0) await cache.addAll([...new Set(assets)]);
  } catch {
    // Offline install: PRECACHE remains the fallback.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => precacheShell(cache))
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      for (const key of keys) {
        // Only remove this app's old shells; never touch other apps' caches
        // that may share the same origin (for example GitHub Pages).
        if (key.startsWith(CACHE_PREFIX) && key !== CACHE) await caches.delete(key);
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
  if (!url.href.startsWith(self.registration.scope)) return; // only this app's scope
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // Navigations are network-first: a rebuilt bundle must not serve a
      // stale index.html that references removed hashed assets. The cached
      // shell is only the offline fallback.
      if (request.mode === 'navigate') {
        try {
          const response = await fetch(request);
          if (response.ok) await cache.put(SHELL, response.clone());
          return response;
        } catch (error) {
          const shell = await cache.match(SHELL, { ignoreSearch: true, ignoreVary: true });
          if (shell !== undefined) return shell;
          throw error;
        }
      }
      const hit = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
      if (hit !== undefined) return hit;
      const response = await fetch(request);
      // Await the put so an immediately following offline reload (including
      // lazy async chunks fetched just before going offline) finds the asset.
      if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
      return response;
    })(),
  );
});
