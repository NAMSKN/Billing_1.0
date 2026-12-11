// Renders build/icons/lekka-app-icon.svg into app-icon.png (512) and a
// multi-size Windows app-icon.ico (PNG-compressed entries). Offline and
// deterministic. Run: node scripts/make-icon.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'build', 'icons');
const svg = readFileSync(join(dir, 'lekka-app-icon.svg'));
const SIZES = [16, 24, 32, 48, 64, 128, 256];

const render = (size) =>
  sharp(svg, { density: Math.max(72, size * 4) })
    .resize(size, size)
    .png()
    .toBuffer();

writeFileSync(join(dir, 'app-icon.png'), await render(512));

const images = await Promise.all(SIZES.map(render));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(images.length, 4);
const entries = Buffer.alloc(16 * images.length);
let offset = header.length + entries.length;
images.forEach((png, i) => {
  const size = SIZES[i];
  const at = i * 16;
  entries.writeUInt8(size === 256 ? 0 : size, at); // width (0 = 256)
  entries.writeUInt8(size === 256 ? 0 : size, at + 1); // height
  entries.writeUInt16LE(1, at + 4); // colour planes
  entries.writeUInt16LE(32, at + 6); // bits per pixel
  entries.writeUInt32LE(png.length, at + 8);
  entries.writeUInt32LE(offset, at + 12);
  offset += png.length;
});
writeFileSync(join(dir, 'app-icon.ico'), Buffer.concat([header, entries, ...images]));
console.log(`wrote app-icon.png and app-icon.ico (${SIZES.join(', ')})`);
