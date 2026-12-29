// @vitest-environment node
// Acceptance tests for issue #15 — guards for the dark colours that are written once with light-dark()
// (plan criteria C4 and C6). Both were already green before issue #15, on purpose.
// The C6 tests need the production build: test.sh runs `npm run build` before the tests.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const assets = resolve(__dirname, '../dist/assets');

// Why: color-scheme picks the light or the dark value of every colour. One more color-scheme in any other rule would
// change the look there, and the theme tests of issue #13 read only the three rules below.
describe('C4 — only the three theme rules set color-scheme', () => {
  it('no other rule in app.css sets color-scheme', () => {
    const css = readFileSync(resolve(__dirname, '../src/ui/app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    // Every innermost rule, also inside @media, as [selector list, declarations].
    const setters = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /(^|[;\s])color-scheme\s*:/i.test(body)).map(([, selector]) => selector.trim());
    expect(setters.sort()).toEqual([':root', ':root[data-theme="dark"]', ':root[data-theme="light"]']);
  });
});

// Why: phones with an old browser engine (Chrome or WebView before 123, Safari before 17.5) do not know light-dark()
// and would drop every colour that uses it. src/ui/app.css may use light-dark(), because the production build
// rewrites it into a form that these browsers know. This guard keeps that true, for example after a change of the
// build target or the build tool.
describe('C6 — the built style sheet has no light-dark() call', () => {
  const sheets = existsSync(assets) ? readdirSync(assets).filter((f) => f.endsWith('.css')) : [];

  it('finds the built style sheet (run `npm run build` first)', () => {
    expect(sheets.length).toBeGreaterThan(0);
  });

  it('contains no light-dark( call', () => {
    expect(sheets.filter((f) => /light-dark\(/i.test(readFileSync(join(assets, f), 'utf8')))).toEqual([]);
  });
});
