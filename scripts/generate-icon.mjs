import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const svgPath = path.resolve('public', 'favicon.svg');
const buildDir = path.resolve('build');
fs.mkdirSync(buildDir, { recursive: true });

const svgBuffer = fs.readFileSync(svgPath);

// 1. Generate 256x256 PNG
await sharp(svgBuffer).resize(256, 256).png().toFile(path.join(buildDir, 'icon.png'));

// 2. Generate multi-resolution Windows ICO (16, 32, 48, 64, 128, 256) with embedded PNGs
const sizes = [16, 32, 48, 64, 128, 256];
const pngBuffers = await Promise.all(
  sizes.map((s) => sharp(svgBuffer).resize(s, s).png().toBuffer())
);

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // ICO type
header.writeUInt16LE(sizes.length, 4);

const entries = [];
let offset = 6 + sizes.length * 16;

for (let i = 0; i < sizes.length; i++) {
  const s = sizes[i];
  const buf = pngBuffers[i];
  const entry = Buffer.alloc(16);
  entry.writeUInt8(s === 256 ? 0 : s, 0);
  entry.writeUInt8(s === 256 ? 0 : s, 1);
  entry.writeUInt8(0, 2); // color palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(buf.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  offset += buf.length;
}

const icoBuffer = Buffer.concat([header, ...entries, ...pngBuffers]);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuffer);
console.log('Generated build/icon.png and build/icon.ico successfully.');
