/**
 * Draws the home-screen icon, styles/icon.png, from styles/icon.svg.
 *
 * Phones want a PNG for the icon of a page added to the home screen. The SVG stays the
 * one drawing of the mark: this reads its square, line and circles and paints them at
 * 180 pixels. The square is painted to the edges because the phone rounds the corners.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';

const SIZE = 180;
const SAMPLES = 4;

const svg = await readFile(new URL('../styles/icon.svg', import.meta.url), 'utf8');
const attrs = (tag) =>
  [...svg.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'g'))].map(([, text]) =>
    Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v])),
  );
const rgb = (hex) => {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value;
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16));
};

const [, , box] = attrs('svg')[0].viewBox.split(' ').map(Number);
const [rect] = attrs('rect');
const [line] = attrs('line');
const circles = attrs('circle');
if (!rect || !line || !circles.length) throw new Error('styles/icon.svg has changed shape');

const paper = rgb(rect.fill);
const ink = rgb(circles[0].fill);
const [x1, y1, x2, y2] = [line.x1, line.y1, line.x2, line.y2].map(Number);
const half = Number(line['stroke-width']) / 2;

/** Whether a point of the drawing is on the mark rather than the square behind it. */
function marked(x, y) {
  for (const c of circles) if (Math.hypot(x - c.cx, y - c.cy) <= Number(c.r)) return true;
  const [dx, dy] = [x2 - x1, y2 - y1];
  const along = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy);
  if (along < 0 || along > 1) return false;
  return Math.hypot(x - (x1 + along * dx), y - (y1 + along * dy)) <= half;
}

const row = 1 + SIZE * 3;
const pixels = Buffer.alloc(SIZE * row);
for (let py = 0; py < SIZE; py++) {
  for (let px = 0; px < SIZE; px++) {
    let hits = 0;
    for (let sy = 0; sy < SAMPLES; sy++)
      for (let sx = 0; sx < SAMPLES; sx++)
        if (
          marked(
            ((px + (sx + 0.5) / SAMPLES) * box) / SIZE,
            ((py + (sy + 0.5) / SAMPLES) * box) / SIZE,
          )
        )
          hits++;
    const share = hits / SAMPLES ** 2;
    for (let c = 0; c < 3; c++)
      pixels[py * row + 1 + px * 3 + c] = Math.round(paper[c] + (ink[c] - paper[c]) * share);
  }
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}

const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header.set([8, 2, 0, 0, 0], 8);

await writeFile(
  new URL('../styles/icon.png', import.meta.url),
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]),
);
console.log(`styles/icon.png  ${SIZE} × ${SIZE}`);
