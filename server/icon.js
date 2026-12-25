import zlib from 'node:zlib';
/* Vẽ logo ra PNG theo màu của trang. Điện thoại cần PNG, không nhận SVG làm icon app. */
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const BARS = [[23, 50, 18, 'w'], [18.5, 38, 32, 'm'], [14, 22, 46, 'w']];
const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(body)); return Buffer.concat([n, body, c]); };
const cache = new Map();
/** full: nền kín hết ô vuông, logo thu nhỏ để hệ điều hành tự cắt góc. */
export function iconPng(size, { main, mark, bar = '#ffffff' }, full) {
  const id = `${size}${main}${mark}${bar}${!!full}`;
  if (cache.has(id)) return cache.get(id);
  const bg = rgb(main), col = { w: rgb(bar), m: rgb(mark) }, u = 64 / size, zoom = full ? 1.25 : 1;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const cover = (d) => Math.min(1, Math.max(0, 0.5 - d / u));
  for (let y = 0, o = 0; y < size; y++) {
    o++;
    for (let x = 0; x < size; x++, o += 4) {
      const px = (x + 0.5) * u, py = (y + 0.5) * u;
      const qx = Math.abs(px - 32) - 16, qy = Math.abs(py - 32) - 16;
      const alpha = full ? 1 : cover(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 16);
      const lx = (px - 32) * zoom + 32, ly = (py - 32) * zoom + 32;
      let c = bg;
      for (const [x1, x2, by, k] of BARS) { const a = cover((Math.hypot(lx - Math.min(Math.max(lx, x1), x2), ly - by) - 5) / zoom); if (a) c = c.map((v, i) => v + (col[k][i] - v) * a); }
      raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; raw[o + 3] = alpha * 255;
    }
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  if (cache.size > 40) cache.clear();
  cache.set(id, png);
  return png;
}
