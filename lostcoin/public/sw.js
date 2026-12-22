// Pages and un-hashed files (manifest, icons) load network-first, so a new release
// is picked up when online; the cached copy is the offline fallback. A new page is
// saved as the offline page only after its hashed assets are saved too; this happens
// in the background, so an online open never waits on it, and files already saved
// are not downloaded again. Files under
// assets/ have hashed names, so they are cache-first. Changing the version only
// clears older LostCoin caches.
const CACHE = 'lostcoin-shell-v2';
const base = new URL('./', self.location);
const shell = base.href; // the app page is always stored under the base address
const indexPath = new URL('index.html', base).pathname;
const assetsPath = new URL('assets/', base).pathname;
const isAppPage = url => url.pathname === base.pathname || url.pathname === indexPath;

// Store the app page. Browsers refuse a redirected response for an offline page
// load, so a redirected one is saved as a fresh copy.
function putShell(cache, response) {
  return cache.put(shell, response.redirected ? new Response(response.body, response) : response);
}

// Save the new app page as the offline page, but only once every script and
// stylesheet it links to (Vite writes hashed paths into the built HTML) is saved.
async function saveShell(cache, response) {
  const html = await response.clone().text();
  const assets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map(match => new URL(match[1], base))
    .filter(url => url.origin === base.origin && !isAppPage(url));
  const missing = [];
  for (const href of new Set(assets.map(url => url.href))) {
    if (!(await cache.match(href))) missing.push(href);
  }
  await cache.addAll(missing); // all-or-nothing: if any fails, the page is not saved
  await putShell(cache, response);
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const response = await fetch(shell, { cache: 'reload' });
    if (!response.ok) throw new Error('App shell could not be cached');
    await saveShell(cache, response);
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
    const cache = await caches.open(CACHE);
    if (navigate) {
      let page;
      try {
        page = await fetch(event.request);
      } catch {
        return (await cache.match(shell)) || Response.error();
      }
      // Saving the page for offline happens in the background, so a slow download
      // never blocks opening the app. If the new files cannot be saved, the old
      // offline page stays.
      if (page.ok) event.waitUntil(saveShell(cache, page.clone()).catch(() => {}));
      return page;
    }
    // Built assets have hashed names, so a cached copy never goes stale.
    if (url.pathname.startsWith(assetsPath)) {
      const cached = await cache.match(event.request);
      if (cached) return cached;
      const response = await fetch(event.request);
      if (response.ok && response.type === 'basic') await cache.put(event.request, response.clone());
      return response;
    }
    // Other files keep the same name between releases: fresh when online, saved copy offline.
    try {
      const response = await fetch(event.request);
      if (response.ok && response.type === 'basic') await cache.put(event.request, response.clone());
      return response;
    } catch {
      return (await cache.match(event.request)) || Response.error();
    }
  })());
});
