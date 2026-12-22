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
// Fit the entire coin inside the adaptive icon's central 66% safe zone.
const foreground = `<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 108 108">
  <svg x="19" y="19" width="70" height="70" viewBox="0 0 128 128">
    ${drawing('coin.svg').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')}
  </svg>
</svg>`;
for (const [density, size, foregroundSize] of [
  ['mdpi', 48, 108], ['hdpi', 72, 162], ['xhdpi', 96, 216],
  ['xxhdpi', 144, 324], ['xxxhdpi', 192, 432],
]) {
  const folder = `mipmap-${density}`;
  const launcher = new Resvg(drawing('app-icon.svg'), { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeAndroid(folder, 'ic_launcher.png', launcher);
  writeAndroid(folder, 'ic_launcher_round.png', launcher);
  writeAndroid(folder, 'ic_launcher_foreground.png',
    new Resvg(foreground, { fitTo: { mode: 'width', value: foregroundSize } }).render().asPng());
}
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
  writeAndroid('mipmap-anydpi-v26', name, adaptive);
}
