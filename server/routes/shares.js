import { Router } from 'express';
import QRCode from 'qrcode';
import { HeadObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { db, log } from '../db.js';
import { config } from '../config.js';
import { requireUser } from '../auth.js';
import { s3, downloadUrl } from '../minio.js';
import { prepareZip, sendZip, takeZip } from '../zip.js';
import { alertAdmins } from '../alert.js';
import { notify } from '../notify.js';
import { access } from '../stores.js';
import { fail, guard, hashPassword, int, limit, objectKey, randomToken, str } from '../util.js';

const r = Router();
const qr = (text) => QRCode.toDataURL(text, { margin: 1, width: 320 });
const link = (t) => `${config.appUrl}/s/${t}`;

r.get('/shares', requireUser, (req, res) => res.json(db.all('SELECT * FROM shares WHERE user_id=? ORDER BY id DESC', req.user.id)
  .map((s) => ({ id: s.id, url: link(s.token), bucket: s.bucket, key: s.key, hasPassword: !!s.pass, expiresAt: s.expires_at, maxDownloads: s.max_downloads, downloads: s.downloads, createdAt: s.created_at }))));

r.post('/shares', requireUser, async (req, res) => {
  const folder = String(req.body.key).endsWith('/');
  const key = objectKey(req.body.key, { folder });
  const bucket = String(req.body.bucket);
  if (!db.get('SELECT 1 FROM buckets WHERE name=? AND user_id=?', bucket, req.user.id)) fail(404, 'Không tìm thấy bucket.');
  if (folder) {
    const l = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: key, MaxKeys: 1 }));
    if (!l.KeyCount) fail(404, 'Không tìm thấy thư mục.');
  } else await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  const hours = int(req.body.hours || 0, 'Thời hạn', { max: 87600 });
  const max = int(req.body.maxDownloads || 0, 'Số lượt tải', { max: 1e6 });
  const pass = req.body.password ? await hashPassword(str(req.body.password, 'Mật khẩu', { min: 4 })) : null;
  const token = randomToken(12);
  db.run('INSERT INTO shares(token,user_id,bucket,key,pass,expires_at,max_downloads,created_at) VALUES(?,?,?,?,?,?,?,?)',
    token, req.user.id, bucket, key, pass, hours ? Date.now() + hours * 36e5 : null, max || null, Date.now());
  log(req, req.user.id, 'share.create', `${bucket}/${key}`);
  res.json({ url: link(token), qr: await qr(link(token)) });
});
r.get('/shares/:id/qr', requireUser, async (req, res) => {
  const s = db.get('SELECT token FROM shares WHERE id=? AND user_id=?', Number(req.params.id), req.user.id) || fail(404, 'Không tìm thấy liên kết.');
  res.json({ qr: await qr(link(s.token)) });
});
r.delete('/shares/:id', requireUser, (req, res) => {
  db.run('DELETE FROM shares WHERE id=? AND user_id=?', Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

/* ---- Phía người nhận, không cần đăng nhập ---- */
function open(token) {
  const s = db.get("SELECT s.*, u.name owner FROM shares s JOIN users u ON u.id=s.user_id WHERE s.token=? AND u.status='active'", token);
  if (!s) fail(404, 'Liên kết không tồn tại hoặc đã bị gỡ.');
  if (s.expires_at && s.expires_at < Date.now()) fail(410, 'Liên kết đã hết hạn.');
  if (s.max_downloads && s.downloads >= s.max_downloads) fail(410, 'Liên kết đã hết lượt tải.');
  return s;
}
const gone = (e) => { if (/NotFound|NoSuch/.test(e.name)) fail(404, 'File đã bị xoá.'); throw e; };

const unlock = async (s, req) => { if (s.pass) await guard(`sharepw:${s.token}`, req, req.body.password, s.pass); };
r.get('/public/shares/:token', limit('share', 120, 60000), async (req, res) => {
  const s = open(req.params.token);
  const folder = s.key.endsWith('/');
  // Có mật khẩu: không để lộ tên hay dung lượng trước khi mở khoá.
  if (s.pass) return res.json({ needPassword: true, folder, owner: s.owner });
  const name = s.key.replace(/\/$/, '').split('/').pop();
  if (folder) return res.json({ folder, name, owner: s.owner, expiresAt: s.expires_at });
  const h = await s3.send(new HeadObjectCommand({ Bucket: s.bucket, Key: s.key })).catch(gone);
  res.json({ name, size: h.ContentLength, type: h.ContentType, owner: s.owner, expiresAt: s.expires_at });
});
r.post('/public/shares/:token/list', limit('sharelist', 120, 60000), async (req, res) => {
  const s = open(req.params.token);
  if (!s.key.endsWith('/')) fail(400, 'Liên kết này không phải thư mục.');
  await unlock(s, req);
  const path = req.body.path ? objectKey(req.body.path, { folder: true }).replace(/\/*$/, '/') : '';
  const Prefix = s.key + path;
  const p = await s3.send(new ListObjectsV2Command({ Bucket: s.bucket, Prefix, Delimiter: '/', MaxKeys: 300, ContinuationToken: req.body.next || undefined }));
  const rel = (k) => k.slice(s.key.length);
  // Liên kết giới hạn lượt tải thì không cho xem trước, vì xem trước cũng là tải.
  const thumb = (o) => (!s.max_downloads && /\.(jpe?g|png|gif|webp|avif)$/i.test(o.Key) && o.Size < 10 * 1048576 ? downloadUrl(s.bucket, o.Key, { inline: true, expires: 900 }) : undefined);
  res.json({
    name: s.key.slice(0, -1).split('/').pop(), folders: (p.CommonPrefixes || []).map((c) => rel(c.Prefix)), next: p.NextContinuationToken,
    files: await Promise.all((p.Contents || []).filter((o) => !o.Key.endsWith('/')).map(async (o) => ({ key: rel(o.Key), size: o.Size, thumb: await thumb(o) }))),
  });
});
r.post('/public/shares/:token/download', limit('share', 120, 60000), async (req, res) => {
  const s = open(req.params.token);
  await unlock(s, req);
  const folder = s.key.endsWith('/');
  const key = folder && !req.body.zip ? s.key + objectKey(req.body.key) : s.key;
  if (!key.endsWith('/')) await s3.send(new HeadObjectCommand({ Bucket: s.bucket, Key: key })).catch(gone);
  const ok = db.run('UPDATE shares SET downloads=downloads+1 WHERE id=? AND (max_downloads IS NULL OR downloads<max_downloads)', s.id);
  if (!ok.changes) fail(410, 'Liên kết đã hết lượt tải.');
  if (s.max_downloads && s.downloads + 1 >= s.max_downloads) notify(s.user_id, 'Liên kết chia sẻ đã hết lượt tải', s.key, '/shares');
  res.json({ url: key.endsWith('/') ? `/api/public/zip/${prepareZip(null, s.bucket, [key])}` : await downloadUrl(s.bucket, key, { expires: 300 }) });
});
r.get('/public/zip/:id', limit('zip', 30, 60000), async (req, res) => {
  const z = takeZip(req.params.id, null);
  if (z.user) { access(z.bucket, z.user); if (!db.get("SELECT 1 FROM users WHERE id=? AND status='active'", z.user)) fail(404, 'Liên kết tải đã hết hạn.'); }
  await sendZip(res, z);
});
r.post('/public/shares/:token/report', limit('report', 5, 60 * 60000), (req, res) => {
  const s = open(req.params.token);
  db.run('INSERT INTO reports(token,target,owner_id,reason,contact,created_at) VALUES(?,?,?,?,?,?)', s.token, `${s.bucket}/${s.key}`, s.user_id,
    str(req.body.reason, 'Lý do', { min: 5, max: 1000 }), String(req.body.contact || '').slice(0, 200), Date.now());
  alertAdmins('report', 'Có báo cáo vi phạm mới', `Liên kết chia sẻ: ${req.body.reason}`, '/admin/reports');
  res.json({ ok: true });
});
export default r;
