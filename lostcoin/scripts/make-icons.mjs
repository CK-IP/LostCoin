import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const output = new URL('../public/icons/', import.meta.url);
const background = [0xf5, 0xf4, 0xee];
const green = [0x24, 0x57, 0x47];

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const bytes = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(bytes));
  return Buffer.concat([length, bytes, crc]);
}

function icon(size, maskable = false) {
  // Supersample the filled upper semicircle and lower outline for smooth edges.
  // The maskable mark fits entirely in the central circle of radius 40%.
  const radius = size * (maskable ? 0.35 : 0.39);
  const stroke = size * 0.045;
  const pixels = Buffer.alloc(size * (1 + size * 3));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let coverage = 0;
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const dx = x + (sx + 0.5) / 4 - size / 2;
          const dy = y + (sy + 0.5) / 4 - size / 2;
          const distance = Math.hypot(dx, dy);
          if (distance <= radius && (dy <= 0 || distance >= radius - stroke)) coverage++;
        }
      }
      const offset = y * (1 + size * 3) + 1 + x * 3;
      for (let channel = 0; channel < 3; channel++) {
        pixels[offset + channel] = Math.round(background[channel] + (green[channel] - background[channel]) * coverage / 16);
      }
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // 8-bit RGB, no alpha: full-bleed background.
  header[9] = 2;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(output, { recursive: true });
for (const [name, size, maskable] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180],
  ['favicon-32.png', 32],
]) {
  writeFileSync(new URL(name, output), icon(size, maskable));
}
