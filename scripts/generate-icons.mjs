/* Renders the toolbar icons (a gauge on a clay rounded square) to PNG with no
 * image dependencies: shapes are evaluated per pixel with 4×4 supersampling and
 * written as RGBA PNGs via zlib. Run: npm run icons */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/icons');
mkdirSync(out, { recursive: true });

const BG = [201, 100, 66]; // #C96442
const FG = [255, 255, 255];

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Shapes in a unit square (0..1).
const inRoundedSquare = (x, y) => {
  const r = 0.22;
  const dx = Math.max(r - x, 0, x - (1 - r));
  const dy = Math.max(r - y, 0, y - (1 - r));
  return dx * dx + dy * dy <= r * r;
};
const CX = 0.5;
const CY = 0.6;
const START = (215 * Math.PI) / 180; // gauge sweeps 250°, clockwise from lower-left
const SWEEP = (250 * Math.PI) / 180;
const FILL = 0.62;

function arcHit(x, y, r0, r1, frac) {
  const dx = x - CX;
  const dy = CY - y;
  const d = Math.hypot(dx, dy);
  if (d < r0 || d > r1) return false;
  let a = Math.atan2(dy, dx); // counter-clockwise from +x
  let t = START - a; // clockwise distance from start
  while (t < 0) t += 2 * Math.PI;
  while (t >= 2 * Math.PI) t -= 2 * Math.PI;
  return t <= SWEEP * frac;
}

function capHit(x, y, r0, r1, angle) {
  const rm = (r0 + r1) / 2;
  const px = CX + rm * Math.cos(angle);
  const py = CY - rm * Math.sin(angle);
  return Math.hypot(x - px, y - py) <= (r1 - r0) / 2;
}

function sample(x, y, size) {
  if (!inRoundedSquare(x, y)) return null;
  const thick = size <= 16 ? 0.13 : 0.1;
  const r1 = 0.33;
  const r0 = r1 - thick;
  const endAngle = START - SWEEP * FILL;
  const trackEnd = START - SWEEP;
  const needleLen = 0.2;
  // needle from center toward fill end
  const nx = CX + needleLen * Math.cos(endAngle);
  const ny = CY - needleLen * Math.sin(endAngle);
  const t = Math.max(0, Math.min(1, ((x - CX) * (nx - CX) + (y - CY) * (ny - CY)) / (needleLen * needleLen)));
  const needle = Math.hypot(x - (CX + t * (nx - CX)), y - (CY + t * (ny - CY))) <= thick * 0.42;
  const hub = Math.hypot(x - CX, y - CY) <= thick * 0.75;

  if (arcHit(x, y, r0, r1, FILL) || capHit(x, y, r0, r1, START) || capHit(x, y, r0, r1, endAngle) || needle || hub) {
    return [...FG, 255];
  }
  if (arcHit(x, y, r0, r1, 1) || capHit(x, y, r0, r1, trackEnd)) return [...FG, 105];
  return [...BG, 255];
}

function render(size) {
  const SS = 4;
  const buf = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const s = sample((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, size);
          if (!s) continue;
          // composite FG-with-alpha over BG inside the square
          const fa = s[3] / 255;
          r += s[0] * fa + BG[0] * (1 - fa);
          g += s[1] * fa + BG[1] * (1 - fa);
          b += s[2] * fa + BG[2] * (1 - fa);
          a += 1;
        }
      }
      const i = (py * size + px) * 4;
      if (a) {
        buf[i] = Math.round(r / a);
        buf[i + 1] = Math.round(g / a);
        buf[i + 2] = Math.round(b / a);
      }
      buf[i + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return png(size, buf);
}

for (const size of [16, 32, 48, 128]) {
  writeFileSync(resolve(out, `icon${size}.png`), render(size));
}
console.log(`Icons written to ${out}`);
