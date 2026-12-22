// @vitest-environment node
// Acceptance tests for issue #4 — criteria 18 and 19 (no Google secrets anywhere; the built app talks to Google).
// Needs the production build: test.sh runs `npm run build` before the tests.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const app = resolve(__dirname, '..');
const dist = join(app, 'dist');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (f === 'node_modules' || f === 'dist' ? [] : files(p)) : [p];
  });
}
const builtJs = () =>
  files(dist)
    .filter((p) => p.endsWith('.js'))
    .map((p) => readFileSync(p, 'utf8'))
    .join('\n');

describe('criterion 19 — the built app connects to Google only through its sign-in and Calendar addresses', () => {
  it("contains Google's sign-in page and the Calendar API", () => {
    const js = builtJs();
    expect(js).toContain('https://accounts.google.com/o/oauth2/v2/auth');
    expect(js).toContain('https://www.googleapis.com/calendar/v3');
    expect(js).toContain('https://www.googleapis.com/auth/calendar.app.created');
  });

  it('asks for no broader Google access than the LostCoin calendar', () => {
    const scopes = [...builtJs().matchAll(/https:\/\/www\.googleapis\.com\/auth\/[a-z.]+/g)].map((m) => m[0]);
    expect(new Set(scopes)).toEqual(new Set(['https://www.googleapis.com/auth/calendar.app.created']));
  });

  it('loads no outside script', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
  });
});

describe('criterion 18 — no Google passwords, secrets or app IDs in the code, the repo files or the build', () => {
  it.each([
    ['source', join(app, 'src')],
    ['build', dist],
    ['docs', resolve(app, '..', 'docs')],
  ])('%s holds no Google app ID or client secret', (_label, dir) => {
    const offenders: string[] = [];
    for (const f of files(dir).filter((p) => /\.(ts|tsx|js|html|css|json|md|webmanifest)$/.test(p))) {
      const text = readFileSync(f, 'utf8');
      if (/[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com/i.test(text)) offenders.push(`${f}: app ID`);
      if (/client_secret|GOCSPX-/i.test(text)) offenders.push(`${f}: client secret`);
    }
    expect(offenders).toEqual([]);
  });
});
