// @vitest-environment node
// Acceptance tests for issue #12 — the Android launcher icon fills its shape (plan criteria 20, 21).
//
// Contract:
// - Both adaptive icons (mipmap-anydpi-v26/ic_launcher.xml and ic_launcher_round.xml) use a background colour
//   resource of their own whose value is the coin's gold #FFB61F. The colour ic_launcher_background stays the
//   dark green #083B30 (the splash screen and status bar use it).
// - Android shows the inner 72 of the adaptive icon's 108 units. In every ic_launcher_foreground.png, laid over
//   the gold background, the band from 30 to 35 units from the centre is solid coin (opaque) and gold all the way
//   round: the coin reaches the edge of the visible circle, with no dark rim.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';

const res = join(resolve(__dirname, '..'), 'android', 'app', 'src', 'main', 'res');
const read = (...parts: string[]) => readFileSync(join(res, ...parts), 'utf8');

// Every <color name="…">value</color> across values/*.xml.
function colours(): Record<string, string> {
  const found: Record<string, string> = {};
  for (const file of ['ic_launcher_background.xml', 'colors.xml']) {
    let text = '';
    try { text = read('values', file); } catch { continue; }
    for (const m of text.matchAll(/<color\s+name="([^"]+)"\s*>\s*([^<\s]+)\s*<\/color>/g)) found[m[1]] = m[2].toUpperCase();
  }
  return found;
}

// A minimal PNG reader: 8-bit RGB or RGBA, not interlaced.
function decodePng(file: string): { width: number; height: number; rgba: (x: number, y: number) => number[] } {
  const buf = readFileSync(file);
  let pos = 8;
  let width = 0, height = 0, colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      expect(data[8]).toBe(8);
      colorType = data[9];
      expect(data[12]).toBe(0);
    } else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : NaN;
  expect(Number.isNaN(bpp)).toBe(false);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[y * stride + i - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + i] : 0;
      const c = i >= bpp && y > 0 ? out[(y - 1) * stride + i - bpp] : 0;
      let v = line[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + i] = v & 255;
    }
  }
  return {
    width, height,
    rgba: (x, y) => {
      const o = y * stride + x * bpp;
      return [out[o], out[o + 1], out[o + 2], bpp === 4 ? out[o + 3] : 255];
    },
  };
}

const GOLD = [0xff, 0xb6, 0x1f];

describe('criterion 20 — the adaptive icon background is gold, the splash stays dark green', () => {
  it.each(['ic_launcher.xml', 'ic_launcher_round.xml'])('%s uses a gold background colour of its own', (file) => {
    const xml = read('mipmap-anydpi-v26', file);
    const name = xml.match(/<background\s+android:drawable="@color\/([^"]+)"/)?.[1];
    expect(name).toBeTruthy();
    expect(name).not.toBe('ic_launcher_background');
    expect(colours()[name!]).toBe('#FFB61F');
  });

  it('keeps ic_launcher_background dark green', () => {
    expect(colours().ic_launcher_background).toBe('#083B30');
  });
});

describe('criterion 21 — the coin reaches the edge of the visible circle', () => {
  it.each(['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'])('mipmap-%s foreground is gold all round its edge', (density) => {
    const png = decodePng(join(res, `mipmap-${density}`, 'ic_launcher_foreground.png'));
    expect(png.width).toBe(png.height);
    const unit = png.width / 108;
    const centre = png.width / 2;
    const bad: string[] = [];
    for (let deg = 0; deg < 360; deg += 5) {
      for (const r of [30, 32, 34, 35]) {
        const x = Math.floor(centre + Math.cos((deg * Math.PI) / 180) * r * unit);
        const y = Math.floor(centre + Math.sin((deg * Math.PI) / 180) * r * unit);
        const [pr, pg, pb, pa] = png.rgba(x, y);
        // Lay the pixel over the gold background, as the launcher does.
        const over = [pr, pg, pb].map((v, i) => Math.round((v * pa + GOLD[i] * (255 - pa)) / 255));
        const gold = over[0] >= 230 && over[1] >= 160 && over[2] <= 140;
        // The coin itself (not just the background) must be there: solid up to 35 units out.
        if (!gold || pa < 250) bad.push(`${deg}° r${r}: rgba(${pr},${pg},${pb},${pa})`);
      }
    }
    expect(bad).toEqual([]);
  });
});
