// Acceptance tests for issue #13 — no wrong-colour flash at start (plan criterion 11).
//
// Contract: index.html has, in <head> and before any module script, one inline <script> (no src) that reads
// localStorage "lostcoin-appearance" and sets `data-theme` on <html> to "light" or "dark"; 'system', nothing, or any
// other value sets none. It never throws, even when storage is blocked.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const page = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
const head = page.slice(0, page.indexOf('</head>'));
const inline = [...head.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
const run = () => new Function(inline[0][1])();

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme');
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('data-theme');
  localStorage.clear();
});

it('has one inline script in <head>, before the app’s module script', () => {
  expect(inline).toHaveLength(1);
  const moduleScript = page.indexOf('type="module"');
  expect(inline[0].index!).toBeLessThan(moduleScript);
});

it.each([['light', 'light'], ['dark', 'dark']])('applies a saved %s before the app loads', (saved, attr) => {
  localStorage.setItem('lostcoin-appearance', saved);
  run();
  expect(document.documentElement.getAttribute('data-theme')).toBe(attr);
});

it.each([['system'], ['purple'], [null]])('sets nothing for %s', (saved) => {
  if (saved) localStorage.setItem('lostcoin-appearance', saved);
  run();
  expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
});

it('does not throw when storage is blocked', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  expect(run).not.toThrow();
  expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
});
