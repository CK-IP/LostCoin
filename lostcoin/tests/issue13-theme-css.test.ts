// @vitest-environment node
// Acceptance tests for issue #13 — the light and dark colours in app.css (plan criteria 5, 6, 7, 7b, 8, 9).
//
// Contract (src/ui/app.css):
// - A `:root { … }` rule defines every colour token as light-dark(light, dark), exactly once across the raw file,
//   with today's light value and the approved dark value, plus `color-scheme: light dark` and `accent-color: var(--primary)`.
// - `:root[data-theme="dark"] { … }` contains only `color-scheme: dark`.
// - `:root[data-theme="light"] { … }` contains only `color-scheme: light`.
// - No prefers-color-scheme block is present.
// - Outside :root (and the forced-colors block) no rule names a colour by hex or by name; all use tokens.
// - `.icon-button` has no border; `:focus-visible` keeps an outline in var(--focus).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rawCss = readFileSync(resolve(__dirname, '../src/ui/app.css'), 'utf8');
const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');

// Top-level rules as [selector or at-rule prelude, body]; at-rule bodies keep their inner rules as text.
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
    out.push([text.slice(i, open).trim(), text.slice(open + 1, j - 1)]);
    i = j;
  }
  return out;
}
const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/'/g, '"').trim();
function body(selector: string, text = css): string {
  const found = rules(text).filter(([sel]) => norm(sel).split(',').map((s) => s.trim()).includes(norm(selector)));
  expect(found.length, `rule ${selector}`).toBeGreaterThan(0);
  return found.map(([, b]) => b).join(';');
}
function decls(b: string): Record<string, string> {
  return Object.fromEntries(b.split(';').map((d) => d.split(/:(.*)/s)).filter(([k, v]) => k && v !== undefined)
    .map(([k, v]) => [k.trim(), v.trim().toLowerCase()]));
}
function tokens(look: 'light' | 'dark'): Record<string, string> {
  const root = decls(body(':root'));
  return Object.fromEntries(Object.keys(LIGHT).map((k) => {
    const pair = /^light-dark\(\s*(#[0-9a-f]{3,8})\s*,\s*(#[0-9a-f]{3,8})\s*\)$/.exec(root[k] ?? '');
    expect(pair, k).not.toBeNull();
    return [k, pair![look === 'light' ? 1 : 2]];
  }));
}

const LIGHT: Record<string, string> = {
  '--bg': '#f5f4ee', '--surface': '#fffefa', '--panel': '#e7eddf', '--text': '#183c36', '--muted': '#52655e',
  '--primary': '#245747', '--on-primary': '#ffffff', '--danger': '#a52328', '--negative': '#b01923',
  '--input-border': '#708177', '--card-border': '#c0cec3', '--divider': '#cbd3cb', '--entry-border': '#bdcabb',
  '--empty-border': '#a6b7aa', '--shadow': '#183c3608', '--focus': '#a34c00', '--backdrop': '#122d26a6',
};
const DARK: Record<string, string> = {
  '--bg': '#0e1d19', '--surface': '#162a25', '--panel': '#1f3a33', '--text': '#e8efe9', '--muted': '#a7b9b1',
  '--primary': '#8fd3b4', '--on-primary': '#0e1d19', '--danger': '#ff9289', '--negative': '#ff9a91',
  '--input-border': '#7c968e', '--card-border': '#36524a', '--divider': '#2a423c', '--entry-border': '#36524a',
  '--empty-border': '#4a6a61', '--shadow': '#00000033', '--focus': '#ffb15c', '--backdrop': '#000000b3',
};
// Every colour in app.css before this change (16 hex values and `white`).
const TODAY = ['#183c36', '#f5f4ee', '#cbd3cb', '#52655e', '#245747', '#a52328', '#a34c00', '#fffefa', '#708177',
  '#c0cec3', '#183c3608', '#a6b7aa', '#e7eddf', '#b01923', '#bdcabb', '#122d26a6', '#ffffff'];

describe('criterion 5 — light keeps every colour of today, dark uses the approved colours', () => {
  it('light arguments hold today’s values', () => {
    const light = tokens('light');
    for (const [k, v] of Object.entries(LIGHT)) expect(light[k], k).toBe(v);
    const values = new Set(Object.keys(LIGHT).map((k) => light[k]));
    for (const c of TODAY) expect(values.has(c), c).toBe(true);
  });

  it('dark arguments hold the approved values', () => {
    const dark = tokens('dark');
    for (const [k, v] of Object.entries(DARK)) expect(dark[k], k).toBe(v);
  });

  it('declares tokens once and switches themes using only color-scheme', () => {
    for (const k of Object.keys(LIGHT)) {
      const declarations = rawCss.match(new RegExp(`(^|[^\\w-])${k}\\s*:`, 'g')) ?? [];
      expect(declarations.length, k).toBe(1);
    }
    expect(css).not.toMatch(/@media\b[^{]*\bprefers-color-scheme\b/i);
    for (const selector of [':root[data-theme="light"]', ':root[data-theme="dark"]']) {
      expect(Object.keys(decls(body(selector))), selector).toEqual(['color-scheme']);
    }
  });
});

describe('criteria 6, 7b — built-in controls follow the look', () => {
  it('sets color-scheme for System, Light and Dark', () => {
    expect(decls(body(':root'))['color-scheme']).toBe('light dark');
    expect(decls(body(':root[data-theme="light"]'))['color-scheme']).toBe('light');
    expect(decls(body(':root[data-theme="dark"]'))['color-scheme']).toBe('dark');
  });

  it('tick boxes and round buttons use the button colour', () => {
    expect(decls(body(':root'))['accent-color']).toBe('var(--primary)');
  });
});

describe('criterion 7 — contrast in both looks', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const pairs: [string, string, number][] = [
    ['--text', '--bg', 4.5], ['--text', '--surface', 4.5], ['--text', '--panel', 4.5],
    ['--muted', '--bg', 4.5], ['--muted', '--surface', 4.5], ['--muted', '--panel', 4.5],
    ['--on-primary', '--primary', 4.5],
    ['--primary', '--bg', 4.5], ['--primary', '--surface', 4.5], ['--primary', '--panel', 4.5],
    ['--danger', '--bg', 4.5], ['--danger', '--surface', 4.5],
    ['--negative', '--bg', 4.5], ['--negative', '--surface', 4.5], ['--negative', '--panel', 4.5],
    ['--input-border', '--surface', 3], ['--focus', '--bg', 3],
  ];
  it.each(['light', 'dark'] as const)('%s', (look) => {
    const t = tokens(look);
    const low = pairs.map(([fg, bg, need]) => [fg, bg, ratio(t[fg], t[bg]), need] as const)
      .filter(([, , r, need]) => !(r >= need)).map(([fg, bg, r]) => `${fg} on ${bg}: ${r.toFixed(2)}`);
    expect(low).toEqual([]);
  });
});

describe('criterion 8 — every rule uses the colour tokens', () => {
  it('names no colour outside the token rules', () => {
    const offenders: string[] = [];
    for (const [sel, b] of rules(css)) {
      const s = norm(sel);
      if (s === ':root') continue;
      if (/^@media\s*\(\s*forced-colors/.test(s)) continue;
      const inner = s.startsWith('@') ? rules(b) : [[sel, b] as [string, string]];
      for (const [isel, ib] of inner) {
        for (const [k, v] of Object.entries(decls(ib))) {
          if (/#[0-9a-f]{3,8}\b|\b(white|black)\b|rgba?\(|hsla?\(/.test(v)) offenders.push(`${norm(isel)} { ${k}: ${v} }`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('criterion 9 — icon buttons have no border, focus stays visible', () => {
  it('removes the icon-button border', () => {
    const d = decls(body('.icon-button'));
    const border = d.border ?? d['border-width'] ?? d['border-style'] ?? d['border-color'];
    expect(border).toMatch(/^(0|none|0 none|transparent|0px)$/);
  });

  it('keeps the keyboard focus outline in the focus colour', () => {
    expect(decls(body(':focus-visible')).outline).toMatch(/var\(--focus\)/);
  });
});
