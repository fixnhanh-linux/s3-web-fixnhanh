import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';
import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { config } from './config.js';
import { db, setSetting } from './db.js';
import { s3 } from './minio.js';

/* Chép file ra thư mục thường để mở thẳng bằng Windows: fixnhanh files <thư mục> gui,khach. Chạy trong container riêng, thư mục đích gắn vào /ra.
   Chỉ chép một chiều. Không xoá gì ở đích; file bạn xoá ở đích không bị chép lại, file bạn đã sửa không bị ghi đè. */
const [, , kinds = '', root = '/ra'] = process.argv, want = new Set(kinds.split(','));
const KEEP = Number(process.env.CHEP_GIU ?? 10 * 1024 ** 3), MARK = path.join(root, '.fixnhanh'), TMP = path.join(root, '.dang-chep');
const say = (t) => console.log(t), end = (t, code = 1) => { say(t); process.exit(code); };
process.on('SIGTERM', () => end('dung', 0)); // tiến trình số 1 của container phải tự nghe lệnh dừng
process.stdout.on('error', () => process.exit(1)); // app đã thoát

/* ---- Tên file hợp với Windows ---- */
const cut = (s, max) => { let o = ''; for (const c of s) { if (Buffer.byteLength(o + c) > max) break; o += c; } return o; };
export function safe(name) {
  let s = name.toWellFormed().replace(/[\x00-\x1f\x7f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g, '_');
  if (Buffer.byteLength(s) > 180) { const e = path.extname(s); s = Buffer.byteLength(e) < 20 ? cut(s, 178 - Buffer.byteLength(e)) + e : cut(s, 178); }
  s = s.replace(/[. ]+$/, '').replace(/^ +/, '') || '_';
  return /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\.|$| )/i.test(s) || ['.fixnhanh', '.dang-chep'].includes(s.toLowerCase()) ? `_${s}` : s;
}
export function place(top, key) {
  const p = [...top, ...key.split('/')].map(safe); if (p.join('/').length <= 200) return p;
  return [...top.map(safe), 'Duong dan dai', safe(`${crypto.createHash('sha256').update(key).digest('hex').slice(0, 10)} ${key.split('/').pop()}`)];
}
const again = (name, i) => { if (!i) return name; const e = path.extname(name); return `${name.slice(0, name.length - e.length)} (${i + 1})${e}`; };
const look = (f) => fs.lstatSync(f, { throwIfNoEntry: false });

/* ---- Sổ những file đã chép, gắn với đúng thư mục đích ---- */
let book, id;
function open() {
  try { id = /^[0-9a-f]{24}$/.exec(fs.readFileSync(MARK, 'utf8').trim())?.[0]; } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (!id) { id = crypto.randomBytes(12).toString('hex'); fs.writeFileSync(MARK, id); } // thư mục mới, hoặc ổ mới thay: chép lại từ đầu
  book = new DatabaseSync(path.join(config.dataDir, 'chep-ra.db'));
  book.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS chep(noi TEXT, src TEXT, etag TEXT, file TEXT, thap TEXT, size INTEGER, mtime INTEGER, at INTEGER, PRIMARY KEY(noi, src)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS chep_thap ON chep(noi, thap); CREATE INDEX IF NOT EXISTS chep_at ON chep(noi, at)`);
}
/** Thư mục cha. Đã có file trùng tên thì thêm số. */
function folder(parts) {
  let d = '';
  for (const p of parts) for (let i = 0; ; i++) { const n = path.posix.join(d, again(p, i)), s = look(path.join(root, n)); if (s && !s.isDirectory()) continue; if (!s) fs.mkdirSync(path.join(root, n)); d = n; break; }
  return d;
}
const mine = (r, s) => s.isFile() && s.size === r.size && Math.floor(s.mtimeMs) === r.mtime;
async function same(f, s, o) {
  if (!s.isFile() || s.size !== o.size) return false; if (Math.abs(s.mtimeMs - o.at) < 2000) return true; if (!/^[0-9a-f]{32}$/.test(o.etag)) return false;
  const h = crypto.createHash('md5'); await pipeline(fs.createReadStream(f), h); return h.digest('hex') === o.etag;
}
let copied = 0, bytes = 0, seen = 0, fails = 0, row = 0, told = 0, why = '';
class Stop extends Error {}
/** o: { src, bucket, key, etag, size, at, parts } */
async function copy(o) {
  seen++; const was = book.prepare('SELECT * FROM chep WHERE noi=? AND src=?').get(id, o.src); if (was?.etag === o.etag) return;
  const v = fs.statfsSync(root), left = v.bavail * v.bsize; if (left - o.size < KEEP) throw new Stop(`Ổ đích sắp đầy, còn ${(left / 1024 ** 3).toFixed(1)} GB. Đã dừng chép.`);
  const dir = folder(o.parts.slice(0, -1)); let rel, done = false;
  for (let i = 0; ; i++) {
    rel = path.posix.join(dir, again(o.parts.at(-1), i)); const s = look(path.join(root, rel));
    const r = book.prepare('SELECT src FROM chep WHERE noi=? AND thap=?').get(id, rel.toLowerCase()); if (r && r.src !== o.src && s) continue;
    if (!s || (was?.file === rel && mine(was, s))) break; if (!r && await same(path.join(root, rel), s, o)) { done = true; break; }
  }
  const to = path.join(root, rel);
  if (!done) {
    const r = await s3.send(new GetObjectCommand({ Bucket: o.bucket, Key: o.key, ...(o.match && { IfMatch: o.match }) }));
    let next = Date.now() + 3000, got = 0;
    await pipeline(r.Body, async function* (from) { for await (const c of from) { got += c.length; if (Date.now() > next) { next = Date.now() + 3000; say(`dang ${got} ${o.size} ${rel}`); } yield c; } }, fs.createWriteStream(TMP));
    if (fs.statSync(TMP).size !== o.size) throw new Error('Tải về thiếu.');
    try { fs.utimesSync(TMP, new Date(o.at), new Date(o.at)); } catch { /* ổ không cho đặt giờ */ }
    fs.renameSync(TMP, to); copied++; bytes += o.size;
  }
  const s = fs.statSync(to); book.prepare('INSERT OR REPLACE INTO chep VALUES(?,?,?,?,?,?,?,?)').run(id, o.src, o.etag, rel, rel.toLowerCase(), s.size, Math.floor(s.mtimeMs), Date.now());
  if (!done) say(`moi ${rel}`); else if (Date.now() - told > 3000) { told = Date.now(); say(`xem ${seen}`); }
}
async function attempt(o) {
  try { await copy(o); row = 0; } catch (e) {
    if (e instanceof Stop || ['ENOSPC', 'EROFS', 'EIO', 'ENODEV', 'ENOTCONN'].includes(e.code)) throw e;
    if (['NoSuchKey', 'NotFound', 'NoSuchBucket', 'PreconditionFailed'].includes(e.name)) return; // vừa bị xoá hoặc đổi, lần sau xem lại
    fails++; why = `${o.parts.at(-1)}: ${e.message}`; say(`loi ${o.parts.join('/')}: ${e.message}`); if (++row >= 5) throw e;
  }
}
async function sent() {
  const day = (t) => new Date(t + 7 * 36e5).toISOString().slice(0, 10);
  for (const f of db.all("SELECT f.id, f.bucket, f.key, f.name, f.size, d.created_at FROM drop_files f JOIN drops d ON d.id=f.drop_id WHERE f.done=1 AND f.scan IN ('','clean') ORDER BY f.rowid"))
    await attempt({ src: `gui\n${f.id}`, bucket: f.bucket, key: f.key, etag: 'gui', size: f.size, at: f.created_at, parts: ['Gui-file', day(f.created_at), safe(f.name)] });
}
async function stores() {
  for (const b of db.all('SELECT b.id, b.name, u.email FROM buckets b JOIN users u ON u.id=b.user_id ORDER BY b.id')) {
    let next;
    do {
      let r; try { r = await s3.send(new ListObjectsV2Command({ Bucket: b.name, ContinuationToken: next })); } catch (e) { if (e.name === 'NoSuchBucket') break; throw e; }
      for (const f of r.Contents ?? []) if (!f.Key.endsWith('/')) await attempt({ src: `${b.id}\n${f.Key}`, bucket: b.name, key: f.Key, match: f.ETag, etag: f.ETag.replaceAll('"', ''), size: f.Size, at: f.LastModified.getTime(), parts: place(['Khach', b.email, b.name], f.Key) });
      next = r.IsTruncated ? r.NextContinuationToken : null;
    } while (next);
  }
}
const recent = () => { for (const r of book.prepare('SELECT file, size, at FROM chep WHERE noi=? ORDER BY at DESC LIMIT 100').all(id)) say(`gan ${r.at} ${r.size} ${r.file}`); };

if (path.basename(process.argv[1] ?? '') === 'chep-ra.js') {
  let bad = '';
  try {
    if (![...want].every((k) => ['gui', 'khach'].includes(k))) throw new Error('Không rõ cần chép gì.');
    open(); setSetting('drop_keep', want.has('gui') ? 1 : 0); // trang Gửi file nói rõ với người gửi
    if (want.has('gui')) await sent(); if (want.has('khach')) await stores();
  } catch (e) {
    bad = e instanceof Stop ? e.message : ['EACCES', 'EPERM', 'EROFS'].includes(e.code) ? 'Không ghi được vào thư mục đã chọn.' : e.code === 'ENOSPC' ? 'Ổ đích đã đầy.' : e.code === 'ECONNREFUSED' || e.code === 'ENOTFOUND' ? 'Kho S3 chưa chạy.' : e.message || String(e.code ?? e);
  }
  try { fs.rmSync(TMP, { force: true }); if (book) recent(); } catch { /* ổ vừa rút */ }
  say(`xong ${copied} ${bytes} ${fails} ${seen}`); if (bad || fails) end(`hong ${bad || `Có ${fails} file chưa chép được. ${why}`}`); process.exit(0);
}
