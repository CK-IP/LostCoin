// Pages load network-first, so a new release is picked up when online; the
// cached copy is the offline fallback. Bump the version to drop old caches.
const CACHE = 'lostcoin-shell-v1';
const base = new URL('./', self.location.href);
const shell = new URL('index.html', base).href;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const response = await fetch(shell, { cache: 'reload' });
    if (!response.ok) throw new Error('App shell could not be cached');
    const html = await response.clone().text();
    await cache.put(shell, response);
    // Vite writes hashed script and stylesheet paths into the built HTML.
    const assets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
      .map(match => new URL(match[1], shell))
      .filter(url => url.origin === base.origin);
    await cache.addAll(assets.map(url => url.href));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('lostcoin-shell-') && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== base.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (event.request.mode === 'navigate') {
      try {
        const page = await fetch(event.request);
        if (page.ok) await cache.put(shell, page.clone());
        return page;
      } catch {
        return (await cache.match(shell)) ?? Response.error();
      }
    }
    // Built assets have hashed names, so a cached copy never goes stale.
    const cached = await cache.match(event.request);
    if (cached) return cached;
    const response = await fetch(event.request);
    if (response.ok && response.type === 'basic') await cache.put(event.request, response.clone());
    return response;
  })());
});
