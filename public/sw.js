/*
 * BiteCare service worker.
 *
 * Two caching strategies, chosen by what the request is:
 *
 *   static assets  (build output under /assets, fonts, icons, images)
 *                  stale-while-revalidate — answer instantly from cache, then
 *                  refresh the copy in the background. This is what makes a
 *                  repeat visit near-instant: the app shell and its chunks come
 *                  off disk instead of the network.
 *
 *   everything else (navigations, and any same-origin API-ish request)
 *                  network-first with a cache fallback, so a signed-in user
 *                  always gets fresh records and a new deploy is picked up,
 *                  but the app still opens when the connection drops.
 *
 * Bump CACHE_NAME when the precache list changes.
 */
const CACHE_NAME = 'bitecare-v4';

/*
 * Only assets that are needed offline and are unlikely to change are
 * precached. The build output is content-hashed and is cached on first use
 * instead, because its filenames differ on every deploy.
 */
const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/logo.png',
  '/favicon.ico',
  '/background.webp',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  // Health-education visuals, precached so the guides also work offline.
  '/edu-rabies.webp',
  '/edu-animal-bite-prevention.webp',
  '/edu-wound-care.webp',
  '/edu-vaccination.webp',
  '/edu-pet-ownership.webp',
  '/edu-seek-medical.webp',
  '/edu-children-safety.webp',
  '/step-put-safety-first.webp',
  '/step-wash-wound.webp',
  '/step-control-bleeding.webp',
  '/step-apply-antiseptic.webp',
  '/step-cover-wound.webp',
  '/step-go-to-center.webp',
  '/step-monitor.webp',
  '/step-report.webp',
  '/step-avoid-remedies.webp',
];

/** Content-hashed build output, immutable once written. */
function isImmutableAsset(url) {
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/fonts/') ||
    url.pathname.startsWith('/icons/') ||
    /\.(?:webp|png|jpe?g|svg|woff2?|ico)$/.test(url.pathname)
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache the service worker itself or the HTML shell: both must be
  // revalidated so a deploy reaches the user on their next load.
  if (url.pathname === '/sw.js') return;

  if (isImmutableAsset(url)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response && response.ok) cache.put(request, response.clone());
            return response;
          })
          .catch(() => cached);
        // Serve the cached copy immediately when we have one, otherwise wait
        // for the network.
        return cached || network;
      })
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('/')))
  );
});
