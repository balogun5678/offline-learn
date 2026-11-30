const SHELL = 'shell-v3'; // change to shell-v2, v3... every time you edit app files

const FILES = ['/', '/index.html', '/app.js', '/db.js', '/style.css', '/manifest.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== SHELL && k !== 'api').map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const path = new URL(e.request.url).pathname;
  if (path === '/admin.html') return; // lecturer page always goes straight to the server

  // Content: network first, fall back to the saved copy
  if (path === '/api/materials' || path === '/api/quiz') {
    e.respondWith(
      fetch(e.request).then(r => {
        const copy = r.clone();
        caches.open('api').then(c => c.put(e.request, copy));
        return r;
      }).catch(() => caches.match(e.request))
    );
    return;
  }
  if (path.startsWith('/api/')) return; // never cache admin data

  // App files: cache first
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
