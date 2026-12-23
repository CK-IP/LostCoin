// @vitest-environment node
// Acceptance tests for issue #14 — growing notes boxes, even heading wrap, guidance for later runs (C5, C6, C8).
//
// Contract:
// - src/ui/app.css has a top-level rule whose selector is exactly `textarea`, with
//   field-sizing: content; min-block-size: calc(3lh + 1.4rem + 2px); max-block-size: calc(10lh + 1.4rem + 2px).
// - A top-level rule whose selector list includes h1 and h2 sets text-wrap: balance.
// - .track.json `guides` lists "docs/domain.md" and "modern-web-guidance".
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(__dirname, '../src/ui/app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// Top-level rules as [selector, body]; at-rules are skipped.
function rules(text: string): [string, string][] {
  const out: [string, string][] = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    let depth = 1;
    let j = open + 1;
    while (j < text.length && depth) {
      if (text[j] === '{') depth++;
      else if (text[j] === '}') depth--;
      j++;
    }
    const selector = text.slice(i, open).trim();
    if (!selector.startsWith('@')) out.push([selector, text.slice(open + 1, j - 1)]);
    i = j;
  }
  return out;
}
const selectors = (s: string) => s.split(',').map((x) => x.replace(/\s+/g, ' ').trim());
function decls(b: string): Record<string, string> {
  return Object.fromEntries(b.split(';').map((d) => d.split(/:(.*)/s)).filter(([k, v]) => k && v !== undefined)
    .map(([k, v]) => [k.trim(), v.replace(/\s+/g, ' ').trim()]));
}
const merged = (match: (sels: string[]) => boolean) =>
  Object.assign({}, ...rules(css).filter(([sel]) => match(selectors(sel))).map(([, b]) => decls(b)));

describe('C5 — notes boxes grow with their text, up to 10 lines', () => {
  it('the textarea rule sizes to its content between 3 and 10 lines', () => {
    const d = merged((sels) => sels.length === 1 && sels[0] === 'textarea');
    expect(d['field-sizing']).toBe('content');
    expect(d['min-block-size']).toBe('calc(3lh + 1.4rem + 2px)');
    expect(d['max-block-size']).toBe('calc(10lh + 1.4rem + 2px)');
  });
});

describe('C6 — headings wrap into even lines', () => {
  it.each(['h1', 'h2'])('%s has text-wrap: balance', (h) => {
    expect(merged((sels) => sels.includes(h))['text-wrap']).toBe('balance');
  });
});

describe('C8 — later runs read the modern web guide', () => {
  it('.track.json guides list domain.md and modern-web-guidance', () => {
    const settings = JSON.parse(readFileSync(resolve(__dirname, '../../.track.json'), 'utf8'));
    expect(settings.guides).toEqual(expect.arrayContaining(['docs/domain.md', 'modern-web-guidance']));
  });
});
