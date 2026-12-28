// Jira Dashboard Service Worker (PWA)
const CACHE_PREFIX = 'jira-dashboard-v4';
const BUILD_ID = '__PWA_BUILD_ID__';
const CACHE_NAME =
  BUILD_ID && !BUILD_ID.startsWith('__') ? `${CACHE_PREFIX}-${BUILD_ID}` : CACHE_PREFIX;

// Hashed frontend build bundles injected by Vite at build time.
// Every critical asset must download cleanly during install; if the device is
// offline or network drops mid-update, install aborts so the active offline
// version and its cache remain completely intact.
const BUILD_PRECACHE_ASSETS = /*__PWA_BUILD_ASSETS__*/ [];
const CRITICAL_PRECACHE_ASSETS = ['./', ...BUILD_PRECACHE_ASSETS];

// Core static assets to pre-cache on install (secondary assets are best-effort)
const PRECACHE_ASSETS = [
  './',
  './favicon.svg',
  './manifest.webmanifest',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './pwa-maskable-192x192.png',
  './pwa-maskable-512x512.png',
  './apple-touch-icon.png',
];

async function precacheCriticalAssets(cache) {
  const uniqueUrls = Array.from(new Set(CRITICAL_PRECACHE_ASSETS));
  await Promise.all(
    uniqueUrls.map(async (assetUrl) => {
      const response = await fetch(assetUrl, { cache: 'reload' });
      if (!response || !response.ok) {
        throw new Error(
          `[SW] Failed to precache critical asset ${assetUrl}: ${response ? response.status : 'no response'}`
        );
      }
      await cache.put(assetUrl, response);
    })
  );
}

async function precacheOptionalAssets(cache) {
  const criticalSet = new Set(CRITICAL_PRECACHE_ASSETS);
  const optionalUrls = PRECACHE_ASSETS.filter((assetUrl) => !criticalSet.has(assetUrl));
  await Promise.all(
    optionalUrls.map((assetUrl) =>
      cache.add(assetUrl).catch((err) => {
        console.warn('[SW] Pre-caching warning (non-critical asset skipped):', assetUrl, err);
      })
    )
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        await precacheCriticalAssets(cache);
      } catch (err) {
        // Offline or network error during update: remove incomplete cache and abort install
        // so the previously installed offline Service Worker stays active and untouched.
        await caches.delete(CACHE_NAME).catch(() => {});
        throw err;
      }
      await precacheOptionalAssets(cache);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        );
      })
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event && event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // 1. Bypass all non-GET requests, cross-origin requests, WebSockets, API calls,
  // OAuth endpoints, OAuth/OIDC discovery metadata, and MCP/health backend routes.
  if (
    request.method !== 'GET' ||
    (self.location && self.location.origin && url.origin !== self.location.origin) ||
    url.pathname.includes('/api/') ||
    url.pathname.includes('/ws') ||
    url.pathname.includes('/oauth/') ||
    url.pathname.includes('/.well-known/') ||
    /(?:^|\/)(?:mcp|sse|messages|health)(?:\/|$)/.test(url.pathname) ||
    url.protocol.startsWith('ws')
  ) {
    return;
  }

  // 2. Navigation & HTML document requests: Stale-While-Revalidate
  // Serves cached HTML shell instantly (< 10ms) without waiting for network calls.
  // In versioned production builds, if background revalidation detects newer HTML
  // from a new deployment, it preserves the active offline cache intact and triggers
  // an atomic Service Worker update instead of mixing HTML with uncached bundles.
  const isHtmlNavigation =
    request.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html');

  if (isHtmlNavigation) {
    const cacheOpenPromise = caches.open(CACHE_NAME);
    const cachedMatchPromise = cacheOpenPromise.then((cache) =>
      cache.match(request, { ignoreVary: true }).then((directMatch) => {
        if (directMatch) return directMatch;
        return cache
          .match('./', { ignoreVary: true })
          .then(
            (rootFallback) =>
              rootFallback ||
              cache.match('./index.html', { ignoreVary: true }) ||
              cache.match('/index.html', { ignoreVary: true })
          );
      })
    );

    const networkFetch = fetch(request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const clonedForCheck = networkResponse.clone();
          const clonedForCache = networkResponse.clone();
          const backgroundUpdate = cachedMatchPromise.then((existingCached) => {
            if (BUILD_PRECACHE_ASSETS.length > 0 && existingCached) {
              return Promise.all([existingCached.clone().text(), clonedForCheck.text()])
                .then(([cachedHtml, freshHtml]) => {
                  if (freshHtml !== cachedHtml) {
                    // Newer frontend HTML detected on server: keep current offline cache
                    // consistent and trigger an atomic SW update to fetch the full new build.
                    if (self.registration && typeof self.registration.update === 'function') {
                      return self.registration.update().catch(() => {});
                    }
                  }
                })
                .catch(() => {});
            }
            return cacheOpenPromise.then((cache) => cache.put(request, clonedForCache));
          });
          if (typeof event.waitUntil === 'function') {
            event.waitUntil(backgroundUpdate);
          }
        }
        return networkResponse;
      })
      .catch(() => {
        // Offline or network error: background fetch fails silently
      });

    if (typeof event.waitUntil === 'function') {
      event.waitUntil(networkFetch);
    }

    event.respondWith(
      cachedMatchPromise.then((cached) => {
        if (cached) {
          // Instant startup from cache; background fetch revalidates or triggers SW update
          return cached;
        }
        // Cold start with empty cache: wait for network response
        return networkFetch;
      })
    );
    return;
  }

  // 3. Static assets: Cache-First for immutable Vite hashed assets, Stale-While-Revalidate for others
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request, { ignoreVary: true }).then((cachedResponse) => {
        if (cachedResponse && url.pathname.includes('/assets/')) {
          return cachedResponse;
        }

        const fetchPromise = fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              const responseClone = networkResponse.clone();
              cache.put(request, responseClone);
            }
            return networkResponse;
          })
          .catch(() => {
            // Return cached fallback if available, otherwise a clean 503 offline response
            return cachedResponse || new Response('', { status: 503, statusText: 'Offline' });
          });

        return cachedResponse || fetchPromise;
      })
    )
  );
});
