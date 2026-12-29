// Offline copy of the app. The whole version is downloaded up front and served from the cache.
// VERSION is a hash of the files below; after changing any of them run `node --test`,
// which fails and prints the new value.
const VERSION = '64405e49a347';
const PREFIX = 'split-bill-';
const CACHE = PREFIX + VERSION;
const FILES = [
  'index.html',
  'style.css',
  'calc.js',
  'store.js',
  'app.js',
  'pwa.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

// addAll is all or nothing: if one file fails, this version is not installed.
self.addEventListener('install', (event) => {
  const requests = FILES.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)));
});

// Other sites on the same github.io account share this storage, so only remove our own caches.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) =>
    Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)))));
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const scope = new URL('./', self.location.href);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const file = url.pathname.slice(scope.pathname.length) || 'index.html';
  if (!FILES.includes(file)) return;
  event.respondWith(caches.open(CACHE).then((cache) => cache.match(file)).then((hit) => hit || fetch(request)));
});
