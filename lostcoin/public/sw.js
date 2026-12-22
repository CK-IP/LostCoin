// Pages load network-first, so a new release is picked up when online; the
// cached copy is the offline fallback. Bump the version to drop old caches.
const CACHE = 'lostcoin-shell-v2';
const base = new URL('./', self.location);
const shell = base.href;
const isAppPage = url => url.origin === base.origin &&
  (url.pathname === base.pathname || url.pathname === new URL('index.html', base).pathname);

// Redirected responses cannot be used for offline navigation in every browser.
async function shellCopy(response) {
  if (!response.redirected) return response.clone();
  return new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const response = await fetch(shell, { cache: 'reload' });
    if (!response.ok) throw new Error('App shell could not be cached');
    const html = await response.clone().text();
    await cache.put(shell, await shellCopy(response));
    // Vite writes hashed script and stylesheet paths into the built HTML.
    const assets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
      .map(match => new URL(match[1], base))
      .filter(url => url.origin === base.origin && !isAppPage(url));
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
  if (event.request.mode === 'navigate' && !isAppPage(new URL(event.request.url))) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (event.request.mode === 'navigate') {
      try {
        const page = await fetch(event.request);
        if (page.ok) await cache.put(shell, await shellCopy(page.clone()));
        return page;
      } catch {
        return (await cache.match(shell)) || Response.error();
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
