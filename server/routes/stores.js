import path from 'node:path';
import { Router } from 'express';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { requireUser } from '../auth.js';
import { allowed, db, log } from '../db.js';
import { s3 } from '../minio.js';
import { notify } from '../notify.js';
import { mirror } from '../stores.js';
import { abortUpload } from '../uploads.js';
import { email, fail, hit, ipGroup } from '../util.js';

/* Chia sẻ bucket cho tài khoản khác, nhật ký của bucket, sao ngay, và trang web tĩnh. */
const r = Router();
const mine = (req) => db.get('SELECT * FROM buckets WHERE name=? AND user_id=?', req.params.name, req.user.id) || fail(404, 'Không tìm thấy bucket.');

/* ---- Phía chủ ---- */
r.get('/buckets/:name/members', requireUser, (req, res) => res.json(db.all('SELECT m.user_id id, u.email, u.name, m.can_write, m.accepted FROM bucket_members m JOIN users u ON u.id=m.user_id WHERE m.bucket=? ORDER BY u.email', mine(req).name)
  .map((m) => ({ id: m.id, email: m.email, name: m.name, canWrite: !!m.can_write, accepted: !!m.accepted }))));
r.post('/buckets/:name/members', requireUser, (req, res) => {
  const b = mine(req);
  hit(`member:${req.user.id}`, 30, 3600e3);
  const u = db.get("SELECT id, email FROM users WHERE email=? AND status='active'", email(req.body.email)) || fail(404, 'Chưa có tài khoản nào dùng email này. Người nhận cần đăng ký trước.');
  if (u.id === req.user.id) fail(400, 'Đây là email của bạn.');
  const old = db.get('SELECT 1 FROM bucket_members WHERE bucket=? AND user_id=?', b.name, u.id);
  if (!old && db.get('SELECT COUNT(*) n FROM bucket_members WHERE bucket=?', b.name).n >= 50) fail(403, 'Mỗi bucket chia sẻ cho tối đa 50 người.');
  db.run('INSERT INTO bucket_members(bucket,user_id,can_write,created_at) VALUES(?,?,?,?) ON CONFLICT(bucket,user_id) DO UPDATE SET can_write=excluded.can_write', b.name, u.id, +!!req.body.canWrite, Date.now());
  if (!old) notify(u.id, `${req.user.name} chia sẻ kho ${b.name} cho bạn`, 'Mở trang Bucket hoặc app FixNhanh Kho để nhận.', '/buckets');
  log(req, req.user.id, 'bucket.share', `${b.name}: ${u.email}, ${req.body.canWrite ? 'xem và sửa' : 'chỉ xem'}`);
  res.json({ ok: true });
});
async function leave(bucket, userId) {
  const n = db.run('DELETE FROM bucket_members WHERE bucket=? AND user_id=?', bucket, userId).changes;
  for (const u of db.all('SELECT * FROM uploads WHERE bucket=? AND actor=? AND user_id<>?', bucket, userId, userId)) await abortUpload(u);
  if (!n) fail(404, 'Không tìm thấy người này.');
}
r.delete('/buckets/:name/members/:id', requireUser, async (req, res) => {
  const b = mine(req), id = Number(req.params.id);
  await leave(b.name, id);
  log(req, req.user.id, 'bucket.unshare', `${b.name}: ${db.get('SELECT email FROM users WHERE id=?', id)?.email}`);
  res.json({ ok: true });
});

/* ---- Phía người được chia sẻ ---- */
r.get('/shared', requireUser, (req, res) => res.json(db.all("SELECT m.bucket, m.can_write, m.accepted, u.email FROM bucket_members m JOIN buckets b ON b.name=m.bucket JOIN users u ON u.id=b.user_id WHERE m.user_id=? AND u.status='active' ORDER BY m.bucket", req.user.id)
  .map((m) => ({ bucket: m.bucket, owner: m.email, canWrite: !!m.can_write, accepted: !!m.accepted }))));
r.post('/shared/:name', requireUser, (req, res) => {
  if (!db.run('UPDATE bucket_members SET accepted=1 WHERE bucket=? AND user_id=?', req.params.name, req.user.id).changes) fail(404, 'Lời mời không còn hiệu lực.');
  res.json({ ok: true });
});
r.delete('/shared/:name', requireUser, async (req, res) => { await leave(req.params.name, req.user.id); res.json({ ok: true }); });

/* ---- Nhật ký: chỉ tính từ lúc bucket này được tạo, vì tên cũ có thể từng thuộc người khác ---- */
r.get('/buckets/:name/log', requireUser, (req, res) => {
  const b = mine(req), n = b.name, len = n.length + 1;
  res.json(db.all(`SELECT email, action, detail, created_at FROM logs WHERE created_at>=? AND (action LIKE 'bucket.%' OR action LIKE 'file.%' OR action LIKE 'trash.%' OR action LIKE 'share.%' OR action LIKE 'box.%')
    AND (detail=? OR substr(detail,1,?)=? OR substr(detail,1,?)=? OR instr(detail,?)>0) ORDER BY id DESC LIMIT 1000`, b.created_at, n, len, `${n}/`, len, `${n}:`, `file → ${n}/`)
    .map((l) => ({ email: l.email, action: l.action, detail: l.detail, at: l.created_at })));
});

r.post('/buckets/:name/mirror', requireUser, async (req, res) => {
  const b = mine(req);
  if (!b.mirror_to) fail(400, 'Bucket này chưa bật tự sao.');
  hit(`mirror:${req.user.id}`, 10, 60000);
  res.json(await mirror(b.name));
});
export default r;

/* ---- Trang web tĩnh: /w/<bucket>/ ----
   Trang của khách nằm cùng tên miền với web này. "sandbox" không kèm allow-same-origin buộc trình duyệt coi nó là
   trang lạ: không đọc được cookie, bộ nhớ hay API của người đang đăng nhập. */
const SANDBOX = 'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads';
const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', txt: 'text/plain; charset=utf-8', xml: 'application/xml', pdf: 'application/pdf', mp4: 'video/mp4', mp3: 'audio/mpeg', wasm: 'application/wasm' };
const missing = (e) => /NoSuchKey|NotFound|NoSuchBucket/.test(e.name) || e.$metadata?.httpStatusCode === 404;
export async function sendSite(req, res) {
  hit(`site:${ipGroup(req.ip)}`, 1200, 60000);
  const m = /^\/w\/([a-z0-9-]+)(\/.*)?$/.exec(req.path);
  const b = m && db.get("SELECT b.* FROM buckets b JOIN users u ON u.id=b.user_id WHERE b.name=? AND b.site=1 AND b.public=1 AND b.public_locked=0 AND b.no_public=0 AND u.status='active'", m[1]);
  res.set({ 'Content-Security-Policy': SANDBOX, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  const text = (code, t) => res.status(code).type('text/plain; charset=utf-8').send(t);
  if (!b || !allowed('allow_public') || allowed('maintenance')) return text(404, 'Trang không tồn tại.');
  if (!m[2]) return res.redirect(301, `/w/${b.name}/`);
  let key;
  try { key = decodeURIComponent(m[2].slice(1)); } catch { return text(400, 'Địa chỉ không hợp lệ.'); }
  const get = (Key, extra) => s3.send(new GetObjectCommand({ Bucket: b.name, Key, ...extra }));
  const send = async (o, name, code) => {
    const ext = path.extname(name).slice(1).toLowerCase(), type = TYPES[ext] || o.ContentType || 'application/octet-stream';
    res.status(code).set({ 'Content-Type': type, 'Content-Length': String(o.ContentLength), 'Accept-Ranges': 'bytes', ETag: o.ETag, ...(o.ContentRange && { 'Content-Range': o.ContentRange }) });
    if (req.method === 'HEAD') { o.Body.destroy(); return res.end(); }
    res.on('close', () => o.Body.destroy()); o.Body.on('error', () => res.destroy()); o.Body.pipe(res);
  };
  const name = !key || key.endsWith('/') ? `${key}index.html` : key;
  try {
    const o = await get(name, { Range: req.headers.range, IfNoneMatch: req.headers['if-none-match'] });
    return await send(o, name, o.ContentRange ? 206 : 200);
  } catch (e) {
    if (e.$metadata?.httpStatusCode === 304) return res.status(304).end();
    if (e.$metadata?.httpStatusCode === 416) return res.status(416).end();
    if (!missing(e)) throw e;
  }
  if (name === key) { // gõ thiếu dấu / ở cuối tên thư mục
    const o = await get(`${key}/index.html`).catch((e) => { if (!missing(e)) throw e; });
    if (o) { o.Body.destroy(); return res.redirect(302, `/w/${b.name}/${key.split('/').map(encodeURIComponent).join('/')}/`); }
  }
  const own = await get('404.html').catch((e) => { if (!missing(e)) throw e; });
  return own ? send(own, '404.html', 404) : text(404, name === 'index.html' ? 'Kho này chưa có file index.html.' : 'Không tìm thấy trang.');
}
