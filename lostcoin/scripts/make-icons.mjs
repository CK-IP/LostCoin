// Draws the PNG icons from the coin drawings in public/icons (run: npm run icons).
// app-icon.svg (the coin on dark green, full square) gives the home-screen, maskable and Apple icons;
// the coin stays inside the maskable safe zone (a centred circle of 80% width), so cropping never cuts it.
// coin.svg (the coin alone, no background) gives the browser-tab icon.
import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const icons = new URL('../public/icons/', import.meta.url);
const drawing = (name) => readFileSync(new URL(name, icons), 'utf8');

const outputs = [
  ['app-icon.svg', 'icon-192.png', 192],
  ['app-icon.svg', 'icon-512.png', 512],
  ['app-icon.svg', 'maskable-512.png', 512],
  ['app-icon.svg', 'apple-touch-icon.png', 180],
  ['coin.svg', 'favicon-32.png', 32],
];

for (const [source, file, size] of outputs) {
  const png = new Resvg(drawing(source), { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeFileSync(new URL(file, icons), png);
  console.log(`icons/${file} (${size}×${size})`);
}
