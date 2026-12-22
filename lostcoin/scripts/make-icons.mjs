// Draws the PNG icons from the coin drawings in public/icons (run: npm run icons).
// app-icon.svg (the coin on dark green, full square) gives the home-screen, maskable and Apple icons;
// the coin stays inside the maskable safe zone (a centred circle of 80% width), so cropping never cuts it.
// coin.svg (the coin alone, no background) gives the browser-tab icon.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

const res = new URL('../android/app/src/main/res/', import.meta.url);
const writeAndroid = (folder, file, content) => {
  const directory = new URL(`${folder}/`, res);
  mkdirSync(directory, { recursive: true });
  writeFileSync(new URL(file, directory), content);
};
// Extend the coin beyond the launcher's visible 72-unit circle (outer radius about 38).
const foreground = `<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 108 108">
  <svg x="13.5" y="13.5" width="81" height="81" viewBox="0 0 128 128">
    <rect x="50" y="50" width="28" height="28" rx="4" fill="#083B30"/>
    ${drawing('coin.svg').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')}
  </svg>
</svg>`;
// minSdk 26: every phone uses the adaptive icon (mipmap-anydpi-v26/*.xml, committed), so only its foreground is drawn.
for (const [density, foregroundSize] of [
  ['mdpi', 108], ['hdpi', 162], ['xhdpi', 216], ['xxhdpi', 324], ['xxxhdpi', 432],
]) {
  const folder = `mipmap-${density}`;
  writeAndroid(folder, 'ic_launcher_foreground.png',
    new Resvg(foreground, { fitTo: { mode: 'width', value: foregroundSize } }).render().asPng());
}
