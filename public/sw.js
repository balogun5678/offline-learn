const SHELL = 'shell-v8'; // change this number every time you edit app files

const FILES = ['/', '/index.html', '/app.js', '/db.js', '/style.css', '/manifest.json'];

self.addEventListener('install', e => {
  // cache: 'reload' makes sure fresh copies are saved, not old browser-cached ones
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== SHELL && k !== 'api').map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  if (path === '/admin.html') return; // lecturer page always goes straight to the server

  // Content: network first, fall back to the saved copy. Only good responses are saved.
  if (path === '/api/materials' || path === '/api/quiz') {
    e.respondWith(
      fetch(e.request).then(r => {
        if (r.ok) { const copy = r.clone(); caches.open('api').then(c => c.put(e.request, copy)); }
        return r;
      }).catch(() => caches.match(e.request).then(r => r || Response.error()))
    );
    return;
  }
  if (path.startsWith('/api/')) return; // never cache lecturer data or health checks

  // App files: saved copy first. If offline and the page itself is requested, serve the saved home page.
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true })
      .then(r => r || fetch(e.request))
      .catch(() => e.request.mode === 'navigate' ? caches.match('/index.html') : Response.error())
  );
});
