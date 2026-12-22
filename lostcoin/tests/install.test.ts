// @vitest-environment node
// Acceptance tests for issue #3 — installable app files and publishing (criteria 1, 2, 3, 7, 8, 9).
// Needs the production build: test.sh runs `npm run build` before the tests.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const app = resolve(__dirname, '..');
const dist = join(app, 'dist');
const repo = resolve(app, '..');
const GREEN = '#245747';

function pngSize(path: string) {
  const bytes = readFileSync(path);
  const signature = bytes.subarray(0, 8).toString('hex');
  expect(signature, `${path} is not a PNG`).toBe('89504e470d0a1a0a');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

type Icon = { src: string; sizes: string; type: string; purpose?: string };

describe('criterion 1 — the manifest describes an installable app', () => {
  const manifestPath = join(dist, 'manifest.webmanifest');

  it('is in the build with the right name, paths and display mode', () => {
    expect(existsSync(manifestPath)).toBe(true);
    const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
    expect(m.name).toBe('LostCoin');
    expect(m.short_name).toBe('LostCoin');
    expect(m.start_url).toBe('./');
    expect(m.scope).toBe('./');
    expect(m.display).toBe('standalone');
    expect(m.theme_color.toLowerCase()).toBe(GREEN);
    expect(m.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('lists 192 and 512 icons plus a maskable 512, all relative and real PNGs of that size', () => {
    const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const icons: Icon[] = m.icons;
    const has = (size: string, purpose: string) =>
      icons.some((i) => i.sizes === size && (i.purpose ?? 'any').split(' ').includes(purpose));
    expect(has('192x192', 'any')).toBe(true);
    expect(has('512x512', 'any')).toBe(true);
    expect(has('512x512', 'maskable')).toBe(true);
    for (const icon of icons) {
      expect(icon.src.startsWith('/')).toBe(false);
      expect(icon.src).not.toMatch(/^https?:/);
      expect(icon.type).toBe('image/png');
      const file = join(dist, icon.src);
      expect(existsSync(file), `${icon.src} missing from the build`).toBe(true);
      const [w, h] = icon.sizes.split('x').map(Number);
      expect(pngSize(file)).toEqual({ width: w, height: h });
    }
  });

  it('the icons can be made again from a script in the repo', () => {
    expect(existsSync(join(app, 'scripts', 'make-icons.mjs'))).toBe(true);
  });
});

describe('criteria 2 and 3 — the page links everything with relative addresses', () => {
  const html = () => readFileSync(join(dist, 'index.html'), 'utf8');

  it('links the manifest, theme colour, apple-touch icon and favicon', () => {
    const page = html();
    const href = (rel: string) => page.match(new RegExp(`<link[^>]*rel="${rel}"[^>]*href="([^"]+)"`))?.[1]
      ?? page.match(new RegExp(`<link[^>]*href="([^"]+)"[^>]*rel="${rel}"`))?.[1];
    const manifest = href('manifest');
    expect(manifest).toBeTruthy();
    expect(existsSync(join(dist, manifest!))).toBe(true);
    expect(page).toMatch(new RegExp(`<meta[^>]*name="theme-color"[^>]*content="${GREEN}"`, 'i'));
    const touch = href('apple-touch-icon');
    expect(touch).toBeTruthy();
    expect(pngSize(join(dist, touch!))).toEqual({ width: 180, height: 180 });
    const favicon = href('icon');
    expect(favicon).toBeTruthy();
    expect(existsSync(join(dist, favicon!))).toBe(true);
  });

  it('uses no root-absolute addresses, so it works under /LostCoin/', () => {
    const page = html();
    expect(page).not.toMatch(/(src|href)="\//);
    const m = readFileSync(join(dist, 'manifest.webmanifest'), 'utf8');
    expect(m).not.toMatch(/"\//);
  });
});

describe('criterion 7 — publishing workflow', () => {
  const path = join(repo, '.github', 'workflows', 'pages.yml');
  const wf = () => readFileSync(path, 'utf8');

  it('exists and runs on pushes to main and by hand', () => {
    expect(existsSync(path)).toBe(true);
    expect(wf()).toMatch(/push:\s*\n\s*branches:\s*(\[\s*['"]?main['"]?\s*\]|\n\s*-\s*['"]?main['"]?)/);
    expect(wf()).toMatch(/workflow_dispatch/);
  });

  it('runs the full check before publishing the build folder', () => {
    const text = wf();
    const check = text.indexOf('sh lostcoin/test.sh');
    const upload = text.indexOf('actions/upload-pages-artifact');
    expect(check).toBeGreaterThan(-1);
    expect(upload).toBeGreaterThan(check);
    expect(text).toMatch(/path:\s*['"]?lostcoin\/dist['"]?/);
    expect(text).toMatch(/actions\/deploy-pages/);
  });

  it('pins Node, caches on the lock file, and keeps permissions minimal', () => {
    const text = wf();
    expect(text).toMatch(/node-version:\s*['"]?\d+/);
    expect(text).toMatch(/cache-dependency-path:\s*['"]?lostcoin\/package-lock\.json/);
    expect(text).toMatch(/contents:\s*read/);
    expect(text).toMatch(/pages:\s*write/);
    expect(text).toMatch(/id-token:\s*write/);
    expect(text).not.toMatch(/contents:\s*write/);
    expect(text).toMatch(/group:\s*['"]?pages['"]?/);
    expect(text).toMatch(/cancel-in-progress:\s*false/);
  });
});

describe('criterion 9 — install steps in plain words', () => {
  it('README gives the exact app address with its trailing slash and the install steps', () => {
    const readme = readFileSync(join(app, 'README.md'), 'utf8');
    expect(readme).toContain('https://ck-ip.github.io/LostCoin/');
    expect(readme).toMatch(/Install|Add to Home screen/i);
    expect(readme).toMatch(/offline|no signal|airplane/i);
  });
});
