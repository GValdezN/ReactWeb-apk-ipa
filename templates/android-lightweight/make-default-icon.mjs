// Genera default-icon.png (512x512) sin dependencias. Es un diseño propio y neutro.
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const N = 512;
const raw = Buffer.alloc(N * (N * 4 + 1));
const inside = (x, y, x0, y0, x1, y1, r) => {
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    let c = [31, 78, 121, 255];
    if (inside(x, y, 166, 96, 346, 416, 28)) c = [255, 255, 255, 255];
    if (x >= 186 && x < 326 && y >= 128 && y < 364) c = [120, 190, 214, 255];
    if ((x - 256) ** 2 + (y - 390) ** 2 <= 10 ** 2) c = [31, 78, 121, 255];
    raw.set(c, y * (N * 4 + 1) + 1 + x * 4);
  }
}
const chunk = (t, d) => {
  const b = Buffer.concat([Buffer.from(t, 'latin1'), d]);
  const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(b) >>> 0);
  return Buffer.concat([len, b, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr.set([8, 6, 0, 0, 0], 8);
writeFileSync(new URL('../default-icon.png', import.meta.url), Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
]));
