import { Router } from 'express';
import { allowed, db, log } from '../db.js';
import { config } from '../config.js';
import { requireUser } from '../auth.js';
import { alone, fail, guard, hashPassword, hit, int, limit, objectKey, randomToken, str } from '../util.js';
import { abortUpload, beginUpload, partUrl, room } from '../uploads.js';
import { boxFileView, completeBoxUpload, holdKey, removeBoxFiles } from '../boxfiles.js';
import { DROP_BUCKET } from '../drops.js';
import { MAX_SCAN, scanning } from '../scanner.js';
import { notify } from '../notify.js';
import { planOf } from '../usage.js';
import { listAll } from '../zip.js';
import { access } from '../stores.js';
import { cancelJob, jobsOf, startImport } from '../importer.js';

const r = Router();
const own = (req, name) => db.get('SELECT * FROM buckets WHERE name=? AND user_id=?', String(name), req.user.id) || fail(404, 'Không tìm thấy bucket.');
const folder = (p) => { const s = String(p || '').replace(/^\/+|\/+$/g, ''); return s ? objectKey(`${s}/`, { folder: true }) : ''; };

/* ---- Hộp nhận file ---- */
const link = (t) => `${config.appUrl}/nhan/${t}`;
r.get('/boxes', requireUser, (req, res) => res.json(db.all('SELECT * FROM boxes WHERE user_id=? ORDER BY id DESC', req.user.id).map((b) => ({
  id: b.id, url: link(b.token), title: b.title, bucket: b.bucket, prefix: b.prefix, hasPassword: !!b.pass, maxFiles: b.max_files, received: b.received, expiresAt: b.expires_at }))));
r.post('/boxes', requireUser, async (req, res) => {
  if (!allowed('allow_boxes')) fail(403, 'Trang đang tắt tính năng hộp nhận file.');
  const { name } = own(req, req.body.bucket);
  if (db.get('SELECT COUNT(*) n FROM boxes WHERE user_id=?', req.user.id).n >= 50) fail(403, 'Mỗi tài khoản có tối đa 50 hộp nhận file.');
  const title = str(req.body.title, 'Tiêu đề', { max: 100 });
  const token = randomToken(12);
  db.run('INSERT INTO boxes(token,user_id,bucket,prefix,title,note,pass,max_files,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', token, req.user.id, name, folder(req.body.prefix), title,
    String(req.body.note || '').slice(0, 500), req.body.password ? await hashPassword(str(req.body.password, 'Mật khẩu', { min: 4 })) : null, int(req.body.maxFiles || 0, 'Số file', { max: 1e6 }) || null,
    int(req.body.hours || 0, 'Thời hạn', { max: 87600 }) ? Date.now() + req.body.hours * 36e5 : null, Date.now());
  log(req, req.user.id, 'box.create', `${title} → ${name}`);
  res.json({ url: link(token) });
});
r.get('/box-files', requireUser, (req, res) => res.json(db.all('SELECT * FROM box_files WHERE user_id=? ORDER BY created_at DESC LIMIT 200', req.user.id).map(boxFileView)));
r.delete('/box-files/:id', requireUser, async (req, res) => {
  await removeBoxFiles([db.get("SELECT * FROM box_files WHERE id=? AND user_id=? AND scan='bad'", req.params.id, req.user.id) || fail(404, 'Không tìm thấy file.')]);
  res.json({ ok: true });
});
r.delete('/boxes/:id', requireUser, async (req, res) => {
  const b = db.get('SELECT id FROM boxes WHERE id=? AND user_id=?', Number(req.params.id), req.user.id) || fail(404, 'Không tìm thấy hộp.');
  for (const u of db.all('SELECT * FROM uploads WHERE box_id=?', b.id)) await abortUpload(u);
  db.run('DELETE FROM boxes WHERE id=?', b.id);
  res.json({ ok: true });
});

const full = (b) => b.max_files && b.received + db.get('SELECT COUNT(*) n FROM uploads WHERE box_id=?', b.id).n >= b.max_files;
function openBox(token) {
  if (!allowed('allow_boxes')) fail(403, 'Trang đang tắt tính năng hộp nhận file.');
  const b = db.get("SELECT b.*, u.name owner FROM boxes b JOIN users u ON u.id=b.user_id WHERE b.token=? AND u.status='active'", token) || fail(404, 'Hộp nhận file không tồn tại hoặc đã đóng.');
  if (b.expires_at && b.expires_at < Date.now()) fail(410, 'Hộp nhận file đã hết hạn.');
  return b;
}
r.get('/public/boxes/:token', limit('box', 120, 60000), (req, res) => {
  const b = openBox(req.params.token);
  res.json({ title: b.title, note: b.note, owner: b.owner, needPassword: !!b.pass, maxFile: Math.min(planOf(b.user_id).max_file_bytes, scanning() ? MAX_SCAN : Infinity), scan: scanning(), expiresAt: b.expires_at, full: !!full(b) });
});
r.post('/public/boxes/:token/uploads', limit('boxup', 300, 60 * 60000), async (req, res) => {
  const b = openBox(req.params.token);
  if (b.pass) await guard(`boxpw:${b.id}`, req, req.body.password, b.pass);
  if (full(b)) fail(410, 'Hộp đã nhận đủ số file.');
  const raw = String(req.body.name || '').split(/[\\/]/).pop();
  // Thêm mã ngắn để người gửi không bao giờ ghi đè được file sẵn có.
  const name = raw.replace(/(\.[^.]{1,10})?$/, (e) => `-${randomToken(4)}${e}`);
  const size = int(req.body.size, 'Kích thước file');
  if (scanning() && size > MAX_SCAN) fail(413, `Mỗi file tối đa ${MAX_SCAN / 1048576} MB để quét virus được.`);
  // Phần người lạ đang giữ chỗ không quá nửa chỗ trống, nên chủ kho lúc nào cũng còn dùng được.
  const held = db.get('SELECT COALESCE(SUM(size),0) n FROM uploads WHERE user_id=? AND box_id IS NOT NULL', b.user_id).n;
  if (held + size > (room(b.user_id) + held) / 2) fail(413, 'Hộp hiện không đủ chỗ cho file này. Hãy thử lại sau hoặc báo cho chủ hộp.');
  res.json(await beginUpload({ userId: b.user_id, bucket: b.bucket, key: objectKey(b.prefix + name), size, type: req.body.type, boxId: b.id, hold: scanning() && ((id) => ({ Bucket: DROP_BUCKET, Key: holdKey(id) })) }));
});
const boxUpload = (req) => db.get('SELECT * FROM uploads WHERE id=? AND box_id IS NOT NULL', req.params.id) || fail(404, 'Lượt tải lên không còn hiệu lực.');
r.get('/public/box-uploads/:id/part/:n', async (req, res) => res.json({ url: await partUrl(boxUpload(req), req.params.n) }));
r.post('/public/box-uploads/:id/complete', alone(async (req, res) => {
  await completeBoxUpload(req, boxUpload(req));
  res.json({ ok: true });
}));
r.delete('/public/box-uploads/:id', alone(async (req, res) => { await abortUpload(boxUpload(req)); res.json({ ok: true }); }));

/* ---- Nhập từ URL ---- */
r.get('/imports', requireUser, (req, res) => res.json(jobsOf(req.user.id)));
r.post('/imports', requireUser, (req, res) => {
  if (!allowed('allow_import')) fail(403, 'Trang đang tắt tính năng nhập từ URL.');
  hit(`import:${req.user.id}`, 60, 60 * 60000);
  res.json(startImport(req, own(req, req.body.bucket).name, folder(req.body.prefix), req.body.url, req.body.name));
});
r.delete('/imports/:id', requireUser, (req, res) => { cancelJob(req.params.id, req.user.id); res.json({ ok: true }); });

/* ---- Ghim ---- */
r.get('/favorites', requireUser, (req, res) => res.json(db.all('SELECT bucket,key FROM favorites WHERE user_id=? ORDER BY created_at DESC', req.user.id)));
r.post('/favorites', requireUser, (req, res) => {
  const name = str(req.body.bucket, 'Kho', { max: 63 });
  const key = objectKey(req.body.key, { folder: String(req.body.key).endsWith('/') });
  if (req.body.on) {
    access(name, req.user.id); // kho được chia sẻ cũng ghim được
    if (db.get('SELECT COUNT(*) n FROM favorites WHERE user_id=?', req.user.id).n >= 200) fail(403, 'Bạn ghim được tối đa 200 mục.');
    db.run('INSERT OR IGNORE INTO favorites(user_id,bucket,key,created_at) VALUES(?,?,?,?)', req.user.id, name, key, Date.now());
  } else db.run('DELETE FROM favorites WHERE user_id=? AND bucket=? AND key=?', req.user.id, name, key);
  res.json({ ok: true });
});

/* ---- Thông báo ---- */
r.get('/notifications', requireUser, (req, res) => res.json(db.all('SELECT id,title,body,link,n,read,created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50', req.user.id)));
r.post('/notifications/read', requireUser, (req, res) => { db.run('UPDATE notifications SET read=1 WHERE user_id=?', req.user.id); res.json({ ok: true }); });

/* ---- Tìm khắp nơi ---- */
r.get('/search', requireUser, async (req, res) => {
  hit(`search:${req.user.id}`, 60, 60000);
  const q = str(req.query.q, 'Từ khoá', { max: 100 }).toLowerCase();
  const out = [];
  for (const { name } of db.all('SELECT name FROM buckets WHERE user_id=? ORDER BY name', req.user.id)) {
    let n = 0;
    for await (const o of listAll(name)) {
      if (o.Key.toLowerCase().includes(q)) out.push({ bucket: name, key: o.Key, size: o.Size });
      if (out.length >= 30 || ++n >= 20000) break;
    }
    if (out.length >= 30) break;
  }
  res.json(out);
});

/* ---- Phân tích dung lượng ---- */
const KINDS = [['Ảnh', /\.(jpe?g|png|gif|webp|avif|svg|heic|bmp|psd|raw)$/i], ['Video', /\.(mp4|mov|mkv|webm|avi|m4v|ts)$/i], ['Âm thanh', /\.(mp3|wav|flac|ogg|m4a|aac)$/i],
  ['Tài liệu', /\.(pdf|docx?|xlsx?|pptx?|txt|md|csv|odt|epub)$/i], ['File nén', /\.(zip|rar|7z|t?gz|tar|zst|xz|bz2)$/i], ['Mã nguồn và dữ liệu', /\.(js|ts|py|php|java|go|rs|c|cpp|html|css|json|xml|ya?ml|sql|db|log)$/i]];
r.get('/insights', requireUser, async (req, res) => {
  hit(`insights:${req.user.id}`, 20, 60000);
  const kinds = new Map(), same = new Map();
  let top = [], n = 0, partial = false;
  outer: for (const { name: bucket } of db.all('SELECT name FROM buckets WHERE user_id=?', req.user.id)) {
    for await (const o of listAll(bucket)) {
      if (o.Key.endsWith('/')) continue;
      if (++n > 100000) { partial = true; break outer; }
      const f = { bucket, key: o.Key, size: o.Size, modified: o.LastModified };
      const kind = KINDS.find(([, re]) => re.test(o.Key))?.[0] || 'Khác';
      const k = kinds.get(kind) || { kind, bytes: 0, files: 0 };
      k.bytes += o.Size; k.files++; kinds.set(kind, k);
      top.push(f);
      if (top.length > 500) top = top.sort((a, b) => b.size - a.size).slice(0, 15);
      if (o.Size) { const id = `${o.ETag}:${o.Size}`; if (same.has(id)) same.get(id).push(f); else same.set(id, [f]); }
    }
  }
  const dups = [...same.values()].filter((g) => g.length > 1).map((g) => ({ size: g[0].size, wasted: g[0].size * (g.length - 1), files: g.sort((a, b) => a.modified - b.modified).slice(0, 100) }))
    .sort((a, b) => b.wasted - a.wasted);
  res.json({ partial, kinds: [...kinds.values()].sort((a, b) => b.bytes - a.bytes), top: top.sort((a, b) => b.size - a.size).slice(0, 15), wasted: dups.reduce((s, d) => s + d.wasted, 0), dups: dups.slice(0, 50) });
});
export default r;
