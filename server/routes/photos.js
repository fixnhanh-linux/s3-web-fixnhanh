import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { Upload } from '@aws-sdk/lib-storage';
import { allowed, db, log } from '../db.js';
import { config } from '../config.js';
import { requireUser } from '../auth.js';
import { noClash, s3 } from '../minio.js';
import { assertFits, room } from '../uploads.js';
import { planOf, touch } from '../usage.js';
import { fail, hit, limit, randomToken } from '../util.js';

/* Nhận ảnh từ app Phím tắt có sẵn trên iPhone. Mỗi tài khoản có một liên kết bí mật chỉ gửi vào được:
   không xem, không xoá, không ghi đè. Ảnh trùng nội dung thì bỏ qua, nên phím tắt cứ gửi lại vài ngày gần nhất cũng không sao. */
db.run(`CREATE TABLE IF NOT EXISTS photo_links(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE, bucket TEXT NOT NULL,
  received INTEGER NOT NULL DEFAULT 0, last_at INTEGER, error TEXT NOT NULL DEFAULT '', error_at INTEGER, created_at INTEGER NOT NULL)`);
db.run(`CREATE TABLE IF NOT EXISTS photo_seen(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, bucket TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY(user_id, bucket, hash)) WITHOUT ROWID`);

const FOLDER = 'Ảnh iPhone';
const HOLD = path.join(config.dataDir, 'anh-tam');
fs.rmSync(HOLD, { recursive: true, force: true }); // file dở của lần chạy trước
fs.mkdirSync(HOLD, { recursive: true });

/** Nhận dạng theo nội dung, vì phím tắt không gửi kèm tên và có khi khai sai kiểu. */
export function kindOf(b) {
  const at = (i, n) => b.toString('latin1', i, i + n);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['jpg', 'image/jpeg'];
  if (at(0, 8) === '\x89PNG\r\n\x1a\n') return ['png', 'image/png'];
  if (/^GIF8[79]a$/.test(at(0, 6))) return ['gif', 'image/gif'];
  if (at(0, 4) === 'RIFF' && at(8, 4) === 'WEBP') return ['webp', 'image/webp'];
  if (at(0, 4) === 'II*\0' || at(0, 4) === 'MM\0*') return ['dng', 'image/x-adobe-dng'];
  if (at(4, 4) === 'ftyp') {
    const brand = at(8, 4);
    if (/^(hei[cxms]|hev[cx]|mif1|msf1)$/.test(brand)) return ['heic', 'image/heic'];
    if (/^avi[fs]$/.test(brand)) return ['avif', 'image/avif'];
    return brand === 'qt  ' ? ['mov', 'video/quicktime'] : ['mp4', 'video/mp4'];
  }
  if (/^(wide|mdat|moov|free)$/.test(at(4, 4))) return ['mov', 'video/quicktime'];
  return null;
}
const pad = (n) => String(n).padStart(2, '0');
/** Giờ chụp ghi trong ảnh; không có thì lấy giờ nhận, theo giờ Việt Nam. */
export function takenAt(head, now = new Date()) {
  const m = /((?:19|20)\d\d):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):([0-5]\d):([0-5]\d)/.exec(head.toString('latin1'));
  if (m) return m.slice(1);
  const d = new Date(now.getTime() + 7 * 36e5);
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map(pad);
}

/* ---- Bật, đổi, tắt trong web ---- */
const r = Router();
const view = (l) => (l ? { url: `${config.appUrl}/anh/${l.token}`, bucket: l.bucket, folder: `${FOLDER}/`, received: l.received, lastAt: l.last_at, error: l.error, errorAt: l.error_at } : null);
const linkOf = (id) => db.get('SELECT * FROM photo_links WHERE user_id=?', id);
r.get('/photo-link', requireUser, (req, res) => res.json({ link: view(linkOf(req.user.id)) }));
r.post('/photo-link', requireUser, (req, res) => {
  const b = db.get('SELECT name FROM buckets WHERE name=? AND user_id=?', String(req.body.bucket), req.user.id) || fail(404, 'Không tìm thấy bucket.');
  db.run('INSERT INTO photo_links(user_id,token,bucket,created_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET bucket=excluded.bucket', req.user.id, randomToken(24), b.name, Date.now());
  if (req.body.renew === true) db.run('UPDATE photo_links SET token=? WHERE user_id=?', randomToken(24), req.user.id);
  log(req, req.user.id, 'photo.link', b.name);
  res.json({ link: view(linkOf(req.user.id)) });
});
r.delete('/photo-link', requireUser, (req, res) => { db.run('DELETE FROM photo_links WHERE user_id=?', req.user.id); res.json({ ok: true }); });
export default r;

/* ---- Cổng nhận. Đứng ngoài /api vì phím tắt không gửi kèm phiên đăng nhập, và thân yêu cầu là chính file ảnh. ---- */
export const inbox = Router();
const active = new Map();
inbox.get('/:token', (_req, res) => res.type('text').send('Liên kết này dành cho app Phím tắt trên iPhone, không mở bằng trình duyệt.'));
inbox.post('/:token', limit('photo', 6000, 36e5), async (req, res) => {
  const l = db.get("SELECT l.* FROM photo_links l JOIN users u ON u.id=l.user_id WHERE l.token=? AND u.status='active'", req.params.token) || fail(404, 'Liên kết gửi ảnh không còn dùng được. Mở trang để lấy liên kết mới.');
  const user = l.user_id;
  try {
    if (allowed('maintenance')) fail(503, 'Trang đang bảo trì. Vui lòng quay lại sau.');
    hit(`photo:${user}`, 3000, 36e5);
    const running = active.get(user) || 0;
    if (running >= 3) fail(429, 'Đang nhận nhiều ảnh cùng lúc. Lần sau phím tắt sẽ gửi lại.');
    active.set(user, running + 1);
    try { res.json(await take(req, l)); } finally { if (active.get(user) > 1) active.set(user, active.get(user) - 1); else active.delete(user); }
  } catch (e) {
    db.run('UPDATE photo_links SET error=?, error_at=? WHERE user_id=?', e.status ? e.message : 'Gửi bị ngắt giữa chừng hoặc máy chủ gặp lỗi.', Date.now(), user);
    if (req.destroyed && !req.complete) return;
    throw e;
  }
});

async function take(req, l) {
  const b = db.get('SELECT * FROM buckets WHERE name=? AND user_id=?', l.bucket, l.user_id) || fail(404, 'Kho nhận ảnh không còn. Mở trang để chọn kho khác.');
  if (b.frozen) fail(403, `Kho ${b.name} đang khoá, chưa nhận thêm file được.`);
  const said = Number(req.headers['content-length']) || 0;
  if (said) assertFits(l.user_id, said);
  // Không khai kích thước thì giữ chỗ hết mức tối đa, để nhiều lượt cùng lúc không vượt hạn mức.
  const max = said || Math.min(planOf(l.user_id).max_file_bytes, room(l.user_id));
  if (max <= 0) fail(413, 'Bạn đã hết dung lượng.');
  const disk = await fs.promises.statfs(HOLD);
  if (said + 2 ** 30 > disk.bavail * disk.bsize) fail(507, 'Ổ đĩa máy chủ gần đầy, chưa nhận thêm ảnh được.');

  const id = crypto.randomUUID(), file = path.join(HOLD, id), hash = crypto.createHash('sha256');
  db.run("INSERT INTO uploads(id,user_id,bucket,key,size,kind,created_at) VALUES(?,?,?,?,?,'import',?)", id, l.user_id, b.name, `${FOLDER}/`, max, Date.now());
  try {
    let size = 0, head = Buffer.alloc(0), kind;
    const meter = new Transform({ transform(c, _e, cb) {
      size += c.length;
      hash.update(c);
      if (head.length < 2 ** 20) head = Buffer.concat([head, c]);
      if (kind === undefined && head.length >= 12) kind = kindOf(head);
      if (kind === null) return cb(Object.assign(new Error('khong phai anh'), { wrong: true }));
      cb(size > max ? Object.assign(new Error('qua lon'), { big: true }) : null, c);
    } });
    try { await pipeline(req, meter, fs.createWriteStream(file)); } catch (e) {
      if (e.wrong) fail(415, 'Phím tắt gửi chưa đúng ảnh. Ở bước Nội dung yêu cầu, hãy chọn Tệp rồi chọn Mục lặp lại.');
      if (e.big) fail(413, 'File vượt giới hạn hoặc không đủ dung lượng trống.');
      throw e;
    }
    if (!kind) fail(415, 'Phím tắt chưa gửi kèm ảnh. Ở bước Nội dung yêu cầu, hãy chọn Tệp rồi chọn Mục lặp lại.');
    const sum = hash.digest('hex'), done = () => db.run("UPDATE photo_links SET last_at=?, error='', error_at=NULL WHERE user_id=?", Date.now(), l.user_id);
    // Ghi sổ trước khi gửi, để hai lượt giống nhau chạy cùng lúc cũng chỉ lưu một bản.
    if (!db.run('INSERT OR IGNORE INTO photo_seen(user_id,bucket,hash) VALUES(?,?,?)', l.user_id, b.name, sum).changes) { done(); return { ok: true, duplicate: true }; }
    try {
      const [y, mo, d, h, mi, s] = takenAt(kind[1].startsWith('image/') ? head : Buffer.alloc(0)), key = `${FOLDER}/${y}/${mo}/${y}-${mo}-${d} ${h}.${mi}.${s} ${sum.slice(0, 8)}.${kind[0]}`;
      await noClash(b.name, key);
      await new Upload({ client: s3, partSize: 16 * 2 ** 20, queueSize: 2, params: { Bucket: b.name, Key: key, Body: fs.createReadStream(file), ContentType: kind[1] } }).done();
      db.run('UPDATE buckets SET used_bytes=used_bytes+?, objects=objects+1 WHERE name=?', size, b.name);
      touch(b.name);
      db.run('UPDATE photo_links SET received=received+1 WHERE user_id=?', l.user_id);
      done();
      return { ok: true, name: key.split('/').pop() };
    } catch (e) { db.run('DELETE FROM photo_seen WHERE user_id=? AND bucket=? AND hash=?', l.user_id, b.name, sum); throw e; }
  } finally {
    db.run('DELETE FROM uploads WHERE id=?', id);
    await fs.promises.rm(file, { force: true });
  }
}
