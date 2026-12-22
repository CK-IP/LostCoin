// @vitest-environment node
// Review round 2 tests for issue #3 (written before the fixes). Same simulated service-worker
// environment as sw-round1.test.ts, plus background work (event.waitUntil) that tests can wait for.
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
    Object.defineProperty(res, 'redirected', { value: true });
    Object.defineProperty(res, 'url', { value: BASE });
  }
  return res;
}

function setup() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const background: Promise<unknown>[] = []; // work the worker keeps alive with event.waitUntil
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
        const body = await res.arrayBuffer(); // like a browser: the whole body is read before it is stored
        map.set(new URL(keyOf(r), BASE).href, new Response(body, res));
      },
      async add(r: string) {
        const res = await fakeFetch(r);
        if (!res.ok) throw new TypeError(`Request failed: ${r}`); // like a browser's Cache.add
        map.set(new URL(r, BASE).href, new Response(await res.arrayBuffer(), res));
      },
      async addAll(list: string[]) {
        // Like a browser: nothing is stored unless every file loads.
        const loaded: [string, Response][] = [];
        for (const r of list) {
          const res = await fakeFetch(r);
          if (!res.ok) throw new TypeError(`Request failed: ${r}`);
          loaded.push([new URL(r, BASE).href, new Response(await res.arrayBuffer(), res)]);
        }
        for (const [key, res] of loaded) map.set(key, res);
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
    listeners.fetch({
      request: req,
      respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: (p: Promise<unknown>) => background.push(p),
    });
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

  const settle = () => Promise.allSettled(background.splice(0));
  return { self, stores, routes, network, lifecycle, navigate, request, serveVersion, allKeys, shellEntries, settle };
}



const within = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<'timed out'>((resolve) => setTimeout(() => resolve('timed out'), ms))]);

describe('round 2 — an online open shows the page at once; saving the update happens in the background', () => {
  it('the page is returned even while a new file download is stuck', async () => {
    const sw = setup();
    sw.serveVersion('v1');
    await sw.lifecycle('install');
    await sw.lifecycle('activate');
    sw.serveVersion('v2');
    // The new script download stalls until we release it:
    let release!: () => void;
    const stuck = new Promise<void>((resolve) => (release = resolve));
    sw.routes.set(`${BASE}assets/index-v2.js`, () => {
      const body = new ReadableStream({
        async start(controller) {
          await stuck;
          controller.enqueue(new TextEncoder().encode('console.log("v2")'));
          controller.close();
        },
      });
      return new Response(body, { headers: { 'content-type': 'text/javascript' } });
    });

    const result = await within(sw.navigate(BASE), 200);
    expect(result).not.toBe('timed out');
    expect(await (result as Response).text()).toContain('index-v2.js');
    release();
  });

  it('after the background work finishes, v2 and its files open offline', async () => {
    const sw = setup();
    sw.serveVersion('v1');
    await sw.lifecycle('install');
    await sw.lifecycle('activate');
    sw.serveVersion('v2');
    await sw.navigate(BASE);
    await sw.settle();
    sw.network.online = false;
    expect(await ((await sw.navigate(BASE)) as Response).text()).toContain('index-v2.js');
    const js = (await sw.request({ url: `${BASE}assets/index-v2.js`, method: 'GET', mode: 'no-cors' })) as Response;
    expect(await js.text()).toContain('v2');
  });

  it('files already saved are not downloaded again on each open', async () => {
    const sw = setup();
    sw.serveVersion('v1');
    await sw.lifecycle('install');
    await sw.lifecycle('activate');
    sw.network.calls.length = 0;
    await sw.navigate(BASE);
    await sw.settle();
    expect(sw.network.calls).toEqual([BASE]);
  });

  it('a failed background save keeps the old version for offline', async () => {
    const sw = setup();
    sw.serveVersion('v1');
    await sw.lifecycle('install');
    await sw.lifecycle('activate');
    sw.serveVersion('v2');
    sw.routes.delete(`${BASE}assets/index-v2.js`);
    await sw.navigate(BASE);
    await sw.settle();
    sw.network.online = false;
    expect(await ((await sw.navigate(BASE)) as Response).text()).toContain('index-v1.js');
  });
});
