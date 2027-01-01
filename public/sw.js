/* AI Resume Tailor service worker — PWA installability + static-asset cache.
 *
 * Deliberately conservative: the app is auth- and payment-bearing, so the SW
 * NEVER caches HTML pages, /api responses, or anything with a query string
 * that could carry state. Only immutable, content-hashed static assets
 * (/_next/static/*), the PWA icons, and the manifest are cached, cache-first.
 * Everything else falls through to the network untouched, so a stale or
 * wrong cached response can never leak between users or sessions.
 */
const CACHE_NAME = "art-static-v1";
const PRECACHE_URLS = ["/manifest.json", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isCacheableStatic(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith("/_next/static/")) return true;
  if (PRECACHE_URLS.includes(url.pathname)) return true;
  return false;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // API, auth and page navigations: network only, never intercepted.
  if (url.pathname.startsWith("/api/")) return;
  if (!isCacheableStatic(url)) return;
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
    )
  );
});
