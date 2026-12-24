const CACHE = 'study-ledger-pwa-v18';
const BASE = new URL('./', self.location.href);
const absolute = p => new URL(p, BASE).href;
const SHELL = absolute('index.html');
const CORE = ['index.html','manifest.webmanifest','study-ledger-icon.svg?v=10','study-ledger-logo.svg?v=10'].map(absolute);
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE.map(url => new Request(url, {cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(key => key.startsWith('study-ledger-pwa-') && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== BASE.origin || !url.pathname.startsWith(BASE.pathname)) return;
  if (req.mode === 'navigate' && (url.pathname === BASE.pathname || url.pathname === new URL(SHELL).pathname)) {
    // Serve the installed version immediately. A new worker installs the next complete shell.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const saved = await cache.match(SHELL);
      if (saved) return saved;
      const response = await fetch(req);
      if (response.ok) await cache.put(SHELL, response.clone()).catch(() => {});
      return response;
    })());
    return;
  }
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(req, {cache:'no-cache', signal:AbortSignal.timeout(3000)});
        if (!response.ok) throw new Error('Navigation unavailable');
        return response;
      } catch {
        return (await cache.match(SHELL)) || Response.error();
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, {ignoreSearch:true});
    if (cached) return cached;
    try {
      const response = await fetch(req);
      if (response.ok && response.type === 'basic') await cache.put(req, response.clone());
      return response;
    } catch { return Response.error(); }
  })());
});

