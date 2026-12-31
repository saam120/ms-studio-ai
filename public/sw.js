const SHELL_CACHE = 'ms-studio-ai-shell-v4';
const RUNTIME_CACHE = 'ms-studio-ai-runtime-v4';

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/css/styles.css',
  '/manifest.json',
  '/icons/ms-logo.png',
  '/icons/ms-logo.svg',
  '/icons/icon.svg',
  '/js/app.js',
  '/js/audioEngine.js',
  '/js/aiEngine.js',
  '/js/mediaConverter.js',
  '/js/demoTracks.js',
  '/js/ringtoneCutter.js',
  '/js/visualizer.js',
  '/js/lyricsEngine.js',
  '/js/adaptiveTheme.js',
  '/js/mediaDB.js',
  '/js/sleepTimer.js',
  '/js/i18n.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      await Promise.allSettled(
        APP_SHELL_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => null),
        ),
      );
      await self.skipWaiting();
    }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    }),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle standard GET requests over http(s)
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Never intercept byte-range media requests or large file streams
  if (request.headers.has('range') || url.pathname.startsWith('/api/transfer/file/')) {
    return;
  }

  // Network-first with cache fallback for JSON API calls
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(networkFirstApi(request));
    return;
  }

  // Navigation requests: network-first with cached app shell fallback for offline launches
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = (await caches.match('/index.html')) || (await caches.match('/'));
          return cached || new Response('Offline', { status: 503, statusText: 'Offline' });
        }),
    );
    return;
  }

  // Stale-while-revalidate for static assets & fonts
  event.respondWith(staleWhileRevalidate(request));
});

async function networkFirstApi(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response(
      JSON.stringify({ offline: true, error: 'Offline — network unavailable.' }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      },
    );
  }
}

async function staleWhileRevalidate(request) {
  const cached = await caches.match(request);
  const fetchPromise = fetch(request)
    .then(async (response) => {
      if (response && (response.ok || response.type === 'opaque')) {
        const targetCache = APP_SHELL_ASSETS.includes(new URL(request.url).pathname)
          ? SHELL_CACHE
          : RUNTIME_CACHE;
        const cache = await caches.open(targetCache);
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    return cached;
  }
  const networkResponse = await fetchPromise;
  return networkResponse || new Response('Offline asset unavailable', { status: 503 });
}
