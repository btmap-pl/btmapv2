// App icons for the installable web app (PWA, iPhone home screen), drawn from public/favicon.svg.
// Run: node scripts/build-icons.mjs
import sharp from 'sharp';
import { readFileSync } from 'node:fs';

const svg = readFileSync('public/favicon.svg', 'utf8');
// Full-bleed square (iOS and Android round the corners themselves): the green background without
// the rounded rect, the glyph at [scale] of the size, centred.
const square = (scale) => {
  const glyph = svg.replace(/<rect[^>]*\/>/, '').replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const inset = (64 - 64 * scale) / 2;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#176f5b"/>` +
    `<g transform="translate(${inset} ${inset}) scale(${scale})">${glyph}</g></svg>`,
  );
};
const out = [
  ['public/icons/icon-192.png', 192, square(1)],
  ['public/icons/icon-512.png', 512, square(1)],
  // Maskable: the glyph inside the 80% safe zone.
  ['public/icons/maskable-512.png', 512, square(0.78)],
  ['public/icons/apple-touch-icon.png', 180, square(0.92)],
];
for (const [file, size, src] of out) {
  await sharp(src, { density: 600 }).resize(size, size).png().toFile(file);
  console.log(file, size);
}
