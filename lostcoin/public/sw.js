// Pages load network-first, so a new release is picked up when online; the
// cached copy is the offline fallback. Hashed asset names keep assets fresh;
// changing the version only clears older LostCoin caches.
const CACHE = 'lostcoin-shell-v2';
const base = new URL('./', self.location);
const shell = base.href; // the app page is always stored under the base address
const indexPath = new URL('index.html', base).pathname;
const isAppPage = url => url.pathname === base.pathname || url.pathname === indexPath;

// Store the app page. Browsers refuse a redirected response for an offline page
// load, so a redirected one is saved as a fresh copy.
function putShell(cache, response) {
  return cache.put(shell, response.redirected ? new Response(response.body, response) : response);
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const response = await fetch(shell, { cache: 'reload' });
    if (!response.ok) throw new Error('App shell could not be cached');
    const html = await response.clone().text();
    await putShell(cache, response);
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
  const url = new URL(event.request.url);
  const navigate = event.request.mode === 'navigate';
  // Only same-origin reads; of page loads, only the app's own page.
  if (event.request.method !== 'GET' || url.origin !== base.origin || (navigate && !isAppPage(url))) return;
  event.respondWith((async () => {
    if (navigate) {
      try {
        const page = await fetch(event.request);
        if (page.ok) await putShell(await caches.open(CACHE), page.clone());
        return page;
      } catch {
        return (await (await caches.open(CACHE)).match(shell)) || Response.error();
      }
    }
    // Built assets have hashed names, so a cached copy never goes stale.
    const cache = await caches.open(CACHE);
    const cached = await cache.match(event.request);
    if (cached) return cached;
    const response = await fetch(event.request);
    if (response.ok && response.type === 'basic') await cache.put(event.request, response.clone());
    return response;
  })());
});
