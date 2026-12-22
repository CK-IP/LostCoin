// @vitest-environment node
// Acceptance tests for issue #3 — the offline helper (service worker) in a simulated browser (criteria 4, 5, 6).
// public/sw.js is loaded with fake `self`, `caches` and `fetch`; the app lives at https://ck-ip.github.io/LostCoin/.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const BASE = 'https://ck-ip.github.io/LostCoin/';
const source = readFileSync(resolve(__dirname, '..', 'public', 'sw.js'), 'utf8');

type FakeRequest = { url: string; method: string; mode: string };
type Route = () => Response;

function page(version: string) {
  return `<!doctype html><html><head><link rel="stylesheet" href="./assets/index-${version}.css"></head>` +
    `<body><div id="root"></div><script type="module" src="./assets/index-${version}.js"></script></body></html>`;
}

function htmlResponse(body: string, redirected = false) {
  const res = new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
  if (redirected) {
    const markRedirected = (response: Response): Response => {
      Object.defineProperty(response, 'redirected', { value: true });
      Object.defineProperty(response, 'url', { value: BASE });
      const clone = response.clone.bind(response);
      response.clone = () => markRedirected(clone());
      return response;
    };
    return markRedirected(res);
  }
  return res;
}

function setup() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const background: Promise<unknown>[] = [];
  const stores = new Map<string, Map<string, Response>>();
  const routes = new Map<string, Route>();
  const network = { online: true, calls: [] as string[] };
  const keyOf = (r: string | FakeRequest | Request | URL) => (typeof r === 'string' ? r : r instanceof URL ? r.href : r.url);

  const cacheFor = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name)!;
    return {
      async match(r: string | FakeRequest) {
        const hit = map.get(new URL(keyOf(r), BASE).href);
        return hit ? hit.clone() : undefined;
      },
      async put(r: string | FakeRequest, res: Response) {
        map.set(new URL(keyOf(r), BASE).href, res);
      },
      async add(r: string) {
        const res = await fakeFetch(r);
        map.set(new URL(r, BASE).href, res);
      },
      async addAll(list: string[]) {
        for (const r of list) await this.add(r);
      },
      async keys() {
        return [...map.keys()].map((url) => ({ url }));
      },
      async delete(r: string | FakeRequest) {
        return map.delete(new URL(keyOf(r), BASE).href);
      },
    };
  };

  const caches = {
    async open(name: string) {
      return cacheFor(name);
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name: string) {
      return stores.delete(name);
    },
    async match(r: string | FakeRequest) {
      for (const name of stores.keys()) {
        const hit = await cacheFor(name).match(r);
        if (hit) return hit;
      }
      return undefined;
    },
    async has(name: string) {
      return stores.has(name);
    },
  };

  async function fakeFetch(input: string | FakeRequest | Request | URL) {
    const url = new URL(keyOf(input), BASE).href;
    network.calls.push(url);
    if (!network.online) throw new TypeError('Failed to fetch (offline)');
    const route = routes.get(url);
    const res = route ? route() : new Response('not found', { status: 404 });
    // In a browser, a same-origin response has type "basic".
    Object.defineProperty(res, 'type', { value: 'basic' });
    return res;
  }

  const self = {
    location: new URL('sw.js', BASE),
    registration: { scope: BASE },
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      listeners[type] = fn;
    },
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
  };

  new Function('self', 'caches', 'fetch', 'Response', 'URL', 'Request', source)(
    self, caches, fakeFetch, Response, URL, Request,
  );

  async function lifecycle(type: 'install' | 'activate') {
    const waits: Promise<unknown>[] = [];
    listeners[type]?.({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  }

  async function navigate(url: string): Promise<Response | 'not handled'> {
    return request({ url, method: 'GET', mode: 'navigate' });
  }

  async function request(req: FakeRequest): Promise<Response | 'not handled'> {
    let answer: Promise<Response> | undefined;
    listeners.fetch({ request: req, respondWith: (p: Promise<Response>) => (answer = p), waitUntil: (p: Promise<unknown>) => background.push(p) });
    return answer ? await answer : 'not handled';
  }

  function serveVersion(version: string, { redirectedShell = false } = {}) {
    routes.set(BASE, () => htmlResponse(page(version), redirectedShell));
    routes.set(`${BASE}index.html`, () => htmlResponse(page(version), true)); // host redirects /index.html -> /
    routes.set(`${BASE}assets/index-${version}.js`, () => new Response(`console.log("${version}")`, { headers: { 'content-type': 'text/javascript' } }));
    routes.set(`${BASE}assets/index-${version}.css`, () => new Response(`/* ${version} */`, { headers: { 'content-type': 'text/css' } }));
  }

  const allKeys = () => [...stores.values()].flatMap((m) => [...m.keys()]);
  const shellEntries = () => [...stores.values()].map((m) => m.get(BASE)).filter(Boolean) as Response[];

  const settle = () => Promise.all(background.splice(0));
  return { self, stores, routes, network, lifecycle, navigate, request, serveVersion, allKeys, shellEntries, settle };
}

describe('criterion 4 — the shell is cached under the base address and survives redirects', () => {
  it('install caches the page under the base URL (never as index.html) and its assets at resolved addresses', async () => {
    const sw = setup();
    sw.serveVersion('v1');
    await sw.lifecycle('install');
    const keys = sw.allKeys();
    expect(keys).toContain(BASE);
    expect(keys.some((k) => k.endsWith('index.html'))).toBe(false);
    expect(keys).toContain(`${BASE}assets/index-v1.js`);
    expect(keys).toContain(`${BASE}assets/index-v1.css`);
  });

  it('a redirected page is stored as a fresh, non-redirected copy on install', async () => {
    const sw = setup();
    sw.serveVersion('v1', { redirectedShell: true });
    await sw.lifecycle('install');
    const [stored] = sw.shellEntries();
    expect(stored).toBeDefined();
    expect(stored.redirected).toBe(false);
    expect(await stored.clone().text()).toContain('index-v1.js');
  });

  it('offline, both the base address and ./index.html open the cached shell (not redirected)', async () => {
    const sw = setup();
    sw.serveVersion('v1', { redirectedShell: true });
    await sw.lifecycle('install');
    await sw.lifecycle('activate');
    sw.network.online = false;
    for (const url of [BASE, `${BASE}index.html`]) {
      const res = await sw.navigate(url);
      expect(res).not.toBe('not handled');
      const response = res as Response;
      expect(response.redirected).toBe(false);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain('index-v1.js');
    }
  });

  it('an online page refresh that was redirected is also stored non-redirected', async () => {
    const sw = setup();
    sw.serveVersion('v1');
    await sw.lifecycle('install');
    sw.serveVersion('v1b', { redirectedShell: true });
    await sw.navigate(BASE);
    await sw.settle();
    const [stored] = sw.shellEntries();
    expect(stored.redirected).toBe(false);
    expect(await stored.clone().text()).toContain('index-v1b.js');
  });
});

describe('criterion 5 — new versions arrive and old caches are cleared', () => {
  it('v1 installed, v2 published: online navigation shows v2, and v2 and its assets work offline afterwards', async () => {
    const sw = setup();
    sw.serveVersion('v1');
    await sw.lifecycle('install');
    await sw.lifecycle('activate');

    sw.serveVersion('v2');
    const online = (await sw.navigate(BASE)) as Response;
    expect(await online.text()).toContain('index-v2.js');
    for (const asset of ['js', 'css']) {
      const res = await sw.request({ url: `${BASE}assets/index-v2.${asset}`, method: 'GET', mode: 'no-cors' });
      expect(res).not.toBe('not handled');
    }

    sw.network.online = false;
    const offline = (await sw.navigate(BASE)) as Response;
    expect(await offline.text()).toContain('index-v2.js');
    const js = (await sw.request({ url: `${BASE}assets/index-v2.js`, method: 'GET', mode: 'no-cors' })) as Response;
    expect(await js.text()).toContain('v2');
  });

  it('activate deletes only old LostCoin caches; other caches stay', async () => {
    const sw = setup();
    sw.stores.set('lostcoin-shell-v0-old', new Map());
    sw.stores.set('some-other-project-cache', new Map());
    sw.serveVersion('v1');
    await sw.lifecycle('install');
    const current = [...sw.stores.keys()].filter((k) => !['lostcoin-shell-v0-old', 'some-other-project-cache'].includes(k));
    expect(current.length).toBe(1);
    await sw.lifecycle('activate');
    const names = [...sw.stores.keys()];
    expect(names).not.toContain('lostcoin-shell-v0-old');
    expect(names).toContain('some-other-project-cache');
    expect(names).toContain(current[0]);
  });

  it('a new worker takes over without waiting', async () => {
    const sw = setup();
    sw.serveVersion('v1');
    await sw.lifecycle('install');
    await sw.lifecycle('activate');
    expect(sw.self.skipWaiting).toHaveBeenCalled();
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });
});

describe('criterion 6 — pages outside the app are never stored as the shell', () => {
  it('other projects on the same site and the worker file itself are not cached as the app page', async () => {
    const sw = setup();
    sw.serveVersion('v1');
    await sw.lifecycle('install');
    const before = await sw.shellEntries()[0].clone().text();
    sw.routes.set('https://ck-ip.github.io/OtherProject/', () => htmlResponse('<p>other project</p>'));
    sw.routes.set(`${BASE}sw.js`, () => new Response('// worker', { headers: { 'content-type': 'text/javascript' } }));

    await sw.navigate('https://ck-ip.github.io/OtherProject/');
    await sw.navigate(`${BASE}sw.js`);

    expect(await sw.shellEntries()[0].clone().text()).toBe(before);
    expect(sw.allKeys()).not.toContain('https://ck-ip.github.io/OtherProject/');
  });
});
