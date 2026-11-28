// Unfrog City service worker.
// - The app shell is precached so the installed app opens instantly.
// - Built files (/assets/*, content-hashed) are cache-first.
// - Models, sounds, music, icons and fonts are stale-while-revalidate
//   (cached the first time they're used, refreshed in the background).
// - Pages are network-first with the cached shell as offline fallback.
// - Multiplayer (socket.io) and API traffic is never touched.
const VERSION = 'unfrog-v1';
const SHELL = `${VERSION}-shell`, ASSETS = `${VERSION}-assets`, MEDIA = `${VERSION}-media`;
const SHELL_FILES = ['/', '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(SHELL)
            .then(cache => Promise.all(SHELL_FILES.map(url => cache.add(url).catch(() => null))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => !k.startsWith(VERSION)).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

const cacheFirst = async (request, cacheName) => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) (await caches.open(cacheName)).put(request, response.clone());
    return response;
};

const staleWhileRevalidate = async (request, cacheName) => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    const network = fetch(request)
        .then(response => { if (response.ok || response.type === 'opaque') cache.put(request, response.clone()); return response; })
        .catch(() => cached);
    return cached || network;
};

const networkFirstPage = async (request) => {
    try {
        const response = await fetch(request);
        if (response.ok) (await caches.open(SHELL)).put('/', response.clone());
        return response;
    } catch {
        return (await caches.match('/')) || Response.error();
    }
};

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.pathname.startsWith('/socket.io') || url.pathname.startsWith('/api')) return; // live game traffic

    if (request.mode === 'navigate') { event.respondWith(networkFirstPage(request)); return; }
    if (url.origin === self.location.origin) {
        if (url.pathname.startsWith('/assets/')) { event.respondWith(cacheFirst(request, ASSETS)); return; }
        if (/^\/(models|soundfx|song|svg|ui-icons|icons)\//.test(url.pathname)) { event.respondWith(staleWhileRevalidate(request, MEDIA)); return; }
        return;
    }
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
        event.respondWith(staleWhileRevalidate(request, MEDIA));
    }
});
