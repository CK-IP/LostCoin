// @vitest-environment node
// Issue #12, the person's ruling after the icon preview: the coin's square centre hole stays dark green.
//
// Contract: in every mipmap-*/ic_launcher_foreground.png the square around the centre (±4 of the adaptive icon's
// 108 units) is opaque dark green #083B30 — the gold background must not show through the hole.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';

const res = join(resolve(__dirname, '..'), 'android', 'app', 'src', 'main', 'res');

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

describe('the coin hole is dark green', () => {
  it.each(['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'])('mipmap-%s foreground', (density) => {
    const png = decodePng(join(res, `mipmap-${density}`, 'ic_launcher_foreground.png'));
    const unit = png.width / 108;
    const centre = png.width / 2;
    const bad: string[] = [];
    for (let dx = -4; dx <= 4; dx += 2) {
      for (let dy = -4; dy <= 4; dy += 2) {
        const [r, g, b, a] = png.rgba(Math.floor(centre + dx * unit), Math.floor(centre + dy * unit));
        const darkGreen = a >= 250 && Math.abs(r - 0x08) <= 12 && Math.abs(g - 0x3b) <= 12 && Math.abs(b - 0x30) <= 12;
        if (!darkGreen) bad.push(`(${dx},${dy}): rgba(${r},${g},${b},${a})`);
      }
    }
    expect(bad).toEqual([]);
  });
});
