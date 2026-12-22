// @vitest-environment node
// Acceptance tests for issue #1 — criterion 17 (no network, offline start-up) and criterion 20 (settings).
// Needs the production build: test.sh runs `npm run build` before the tests.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const app = resolve(__dirname, '..');
const dist = join(app, 'dist');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

// Hosts that appear only inside library error/namespace strings, never fetched, plus — by the person's ruling
// on issue #4 ("the app contacts only Google, and only after you connect") — Google's sign-in and Calendar addresses.
const ALLOWED_HOSTS = new Set([
  'react.dev',
  'reactjs.org',
  'www.w3.org',
  'fb.me',
  'accounts.google.com',
  'www.googleapis.com',
  'oauth2.googleapis.com',
]);

describe('criterion 17 — the built app reaches nothing but Google (issue #4 ruling)', () => {
  it('the production build exists (run `npm run build` first)', () => {
    expect(existsSync(join(dist, 'index.html'))).toBe(true);
  });

  it('built files contain no outside web addresses except library namespace strings and Google', () => {
    const offenders: string[] = [];
    for (const f of files(dist).filter((p) => /\.(js|html|css|json|webmanifest)$/.test(p))) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
        if (!ALLOWED_HOSTS.has(m[1].toLowerCase())) offenders.push(`${f.slice(dist.length)}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('ships a service worker and registers it, so the app opens with no signal after the first visit', () => {
    expect(existsSync(join(dist, 'sw.js'))).toBe(true);
    const js = files(dist)
      .filter((p) => p.endsWith('.js') && !p.endsWith('sw.js'))
      .map((p) => readFileSync(p, 'utf8'))
      .join('\n');
    expect(js).toMatch(/serviceWorker\.register\(/);
    const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
    expect(sw).toMatch(/caches\.open\(/);
    expect(sw).toMatch(/addEventListener\(\s*["']fetch["']/);
  });
});

describe('criterion 20 — /track settings', () => {
  it('.track.json keeps the guides and declares the test command', () => {
    const cfg = JSON.parse(readFileSync(resolve(app, '..', '.track.json'), 'utf8'));
    expect(cfg.guides).toContain('docs/domain.md');
    expect(cfg.test_cmd).toBe('sh lostcoin/test.sh');
  });
});
