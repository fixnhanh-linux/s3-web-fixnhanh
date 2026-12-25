import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { DeleteObjectsCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { backupTo, db, log, settings } from '../db.js';
import { config } from '../config.js';
import { requireAdmin } from '../auth.js';
import { bucketOps, downloadUrl, iam, s3 } from '../minio.js';
import { applyUserState, planOf, scanBucket, syncKeys, touch, usageOf } from '../usage.js';
import { removeBucket } from '../users.js';
import { abortUpload, assertFits } from '../uploads.js';
import { boxFileView, deliver, removeBoxFiles } from '../boxfiles.js';
import { scanning, wake } from '../scanner.js';
import { expand } from '../zip.js';
import { notify } from '../notify.js';
import { mailEnabled, sendMail } from '../mailer.js';
import { email, fail, hashPassword, int, objectKey, password, str } from '../util.js';

/* Phần quản trị mở rộng. Mọi can thiệp vào tài khoản khách đều ghi nhật ký. */
const r = Router();
r.use('/admin', requireAdmin);
const like = (v) => `%${String(v || '').replace(/[%_\\]/g, '\\$&')}%`;
const day = (t) => new Date(t).toLocaleDateString('sv');

/* ---- Biểu đồ tổng quan ---- */
r.get('/admin/series', (_req, res) => {
  const days = Array.from({ length: 30 }, (_, i) => day(Date.now() - (29 - i) * 864e5));
  const signups = new Map();
  for (const u of db.all('SELECT created_at FROM users WHERE created_at>?', Date.now() - 31 * 864e5)) signups.set(day(u.created_at), (signups.get(day(u.created_at)) || 0) + 1);
  // Ngày nào không đo thì lấy số gần nhất trước đó của từng người.
  const rows = db.all('SELECT user_id,day,bytes FROM usage_history ORDER BY day');
  const last = new Map();
  let i = 0;
  const out = days.map((d) => {
    for (; i < rows.length && rows[i].day <= d; i++) last.set(rows[i].user_id, rows[i].bytes);
    return { day: d, users: signups.get(d) || 0, bytes: [...last.values()].reduce((a, b) => a + b, 0) };
  });
  res.json({ days: out, plans: db.all('SELECT p.name, COUNT(u.id) users FROM plans p LEFT JOIN users u ON u.plan_id=p.id GROUP BY p.id ORDER BY p.quota_bytes') });
});

/* ---- Khách hàng ---- */
const target = (req) => db.get('SELECT * FROM users WHERE id=?', Number(req.params.id)) || fail(404, 'Không tìm thấy khách hàng.');

r.post('/admin/users', async (req, res) => {
  const mail = email(req.body.email);
  const name = str(req.body.name, 'Tên', { max: 80 });
  const role = req.body.role === 'admin' ? 'admin' : 'user';
  const plan = db.get('SELECT * FROM plans WHERE id=?', int(req.body.planId, 'Gói')) || fail(404, 'Không tìm thấy gói.');
  if (db.get('SELECT 1 FROM users WHERE email=?', mail)) fail(409, 'Email này đã có tài khoản.');
  const given = req.body.password;
  const pass = given ? password(given) : crypto.randomBytes(9).toString('base64url');
  const hash = await hashPassword(pass);
  const id = Number(db.run('INSERT INTO users(email,name,pass,role,plan_id,verified,created_at) VALUES(?,?,?,?,?,1,?)', mail, name, hash, role, plan.id, Date.now()).lastInsertRowid);
  log(req, req.user.id, 'admin.user-create', `${mail} (${plan.name}${role === 'admin' ? ', quản trị' : ''})`);
  res.json({ id, password: given ? undefined : pass });
});

r.post('/admin/users/bulk', async (req, res) => {
  const { ids, action } = req.body;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200) fail(400, 'Chọn từ 1 đến 200 khách hàng.');
  if (!['ban', 'activate', 'plan'].includes(action)) fail(400, 'Thao tác không hợp lệ.');
  const plan = action === 'plan' ? db.get('SELECT * FROM plans WHERE id=?', int(req.body.planId, 'Gói')) || fail(404, 'Không tìm thấy gói.') : null;
  let done = 0;
  for (const id of ids.map(Number)) {
    const u = db.get("SELECT * FROM users WHERE id=? AND status<>'deleting'", id);
    if (!u || (u.id === req.user.id && action === 'ban')) continue;
    if (plan) db.run('UPDATE users SET plan_id=? WHERE id=?', plan.id, id);
    else db.run('UPDATE users SET status=? WHERE id=?', action === 'ban' ? 'banned' : 'active', id);
    if (action === 'activate' && u.status === 'pending') notify(id, 'Tài khoản đã được duyệt', 'Chào mừng bạn. Hãy tạo bucket đầu tiên.', '/buckets');
    if (action === 'ban') db.run('DELETE FROM sessions WHERE user_id=?', id);
    await applyUserState(id);
    done++;
  }
  log(req, req.user.id, `admin.bulk-${action}`, `${done} tài khoản${plan ? ` → ${plan.name}` : ''}`);
  res.json({ done });
});

r.get('/admin/users/:id', (req, res) => {
  const { pass, totp_secret, ...u } = target(req);
  res.json({
    user: u, plan: planOf(u.id), usage: usageOf(u.id),
    buckets: db.all('SELECT name,public,public_locked,versioning,used_bytes bytes,objects,created_at FROM buckets WHERE user_id=? ORDER BY used_bytes DESC', u.id),
    keys: db.all('SELECT access_key,name,perm,buckets,enabled,locked,expires_at,created_at FROM keys WHERE user_id=? ORDER BY created_at DESC', u.id),
    shares: db.all('SELECT id,bucket,key,downloads,max_downloads,expires_at FROM shares WHERE user_id=? ORDER BY id DESC LIMIT 100', u.id),
    boxes: db.all('SELECT id,title,bucket,prefix,received,expires_at FROM boxes WHERE user_id=? ORDER BY id DESC', u.id),
    sessions: db.all('SELECT ip,ua,created_at FROM sessions WHERE user_id=? AND expires_at>? ORDER BY created_at DESC', u.id, Date.now()),
    logs: db.all('SELECT id,action,detail,ip,created_at FROM logs WHERE user_id=? ORDER BY id DESC LIMIT 30', u.id),
    history: db.all("SELECT day,bytes,objects FROM usage_history WHERE user_id=? AND day>=date('now','localtime','-29 day') ORDER BY day", u.id),
  });
});
r.delete('/admin/users/:id/sessions', (req, res) => {
  const u = target(req);
  db.run('DELETE FROM sessions WHERE user_id=? AND id<>?', u.id, req.sessionId);
  log(req, req.user.id, 'admin.kick', u.email);
  res.json({ ok: true });
});
r.post('/admin/users/:id/notify', (req, res) => {
  const u = target(req);
  notify(u.id, str(req.body.title, 'Tiêu đề', { max: 120 }), String(req.body.body || '').slice(0, 1000));
  log(req, req.user.id, 'admin.notify', `${u.email}: ${req.body.title}`);
  res.json({ ok: true });
});

/* ---- Bucket của khách ---- */
r.param('bucketName', (req, _res, next, name) => {
  req.target = db.get('SELECT b.*, u.email, u.status FROM buckets b JOIN users u ON u.id=b.user_id WHERE b.name=?', name) || fail(404, 'Không tìm thấy bucket.');
  next();
});
r.patch('/admin/buckets/:bucketName', async (req, res) => {
  const b = req.target;
  const lock = !!req.body.locked;
  if (lock) await bucketOps.setPublic(b.name, false);
  db.run(`UPDATE buckets SET public_locked=?${lock ? ", public=0, public_paths='', site=0" : ''} WHERE name=?`, +lock, b.name);
  if (lock) notify(b.user_id, 'Bucket bị chuyển về riêng tư', `${b.name}: ${String(req.body.reason || 'Quản trị viên đã tắt quyền công khai.').slice(0, 300)}`);
  log(req, req.user.id, lock ? 'admin.bucket-lock' : 'admin.bucket-unlock', `${b.name} (${b.email})`);
  res.json({ ok: true });
});
r.delete('/admin/buckets/:bucketName', async (req, res) => {
  const b = req.target;
  if (req.body.confirm !== b.name) fail(400, 'Nhập đúng tên bucket để xác nhận xoá.');
  await removeBucket(b);
  notify(b.user_id, 'Bucket đã bị quản trị viên xoá', `${b.name}${req.body.reason ? `: ${String(req.body.reason).slice(0, 300)}` : ''}`);
  log(req, req.user.id, 'admin.bucket-delete', `${b.name} (${b.email})`);
  res.json({ ok: true });
});
r.post('/admin/buckets/:bucketName/scan', async (req, res) => { await scanBucket(req.target.name); res.json({ ok: true }); });
r.get('/admin/buckets/:bucketName/objects', async (req, res) => {
  const p = await s3.send(new ListObjectsV2Command({ Bucket: req.target.name, Prefix: String(req.query.prefix || ''), Delimiter: '/', MaxKeys: 300, ContinuationToken: req.query.next || undefined }));
  res.json({ owner: req.target.email, ownerId: req.target.user_id, public: !!req.target.public, locked: !!req.target.public_locked, folders: (p.CommonPrefixes || []).map((c) => c.Prefix), next: p.NextContinuationToken,
    files: (p.Contents || []).filter((o) => !o.Key.endsWith('/')).map((o) => ({ key: o.Key, size: o.Size, modified: o.LastModified })) });
});
r.post('/admin/buckets/:bucketName/open', async (req, res) => {
  const key = objectKey(req.body.key);
  log(req, req.user.id, 'admin.file-view', `${req.target.name}/${key} (${req.target.email})`);
  res.json({ url: await downloadUrl(req.target.name, key, { inline: true, expires: 300 }) });
});
r.post('/admin/buckets/:bucketName/delete', async (req, res) => {
  const { name, user_id: owner, email: who } = req.target;
  const key = objectKey(req.body.key, { folder: String(req.body.key).endsWith('/') });
  const keys = [...(await expand(name, [key])).keys()];
  for (let i = 0; i < keys.length; i += 1000) await s3.send(new DeleteObjectsCommand({ Bucket: name, Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } }));
  for (const k of new Set([key, ...keys])) for (const t of ['shares', 'favorites']) db.run(`DELETE FROM ${t} WHERE bucket=? AND key=?`, name, k);
  touch(name);
  notify(owner, 'File bị quản trị viên xoá', `${name}/${key}${req.body.reason ? `: ${String(req.body.reason).slice(0, 300)}` : ''}`);
  log(req, req.user.id, 'admin.file-delete', `${name}/${key} (${who}), ${keys.length} file`);
  res.json({ deleted: keys.length });
});

/* ---- Key, liên kết, hộp của khách ---- */
r.get('/admin/keys', (req, res) => res.json(db.all(`SELECT k.access_key,k.name,k.perm,k.buckets,k.enabled,k.locked,k.expires_at,k.created_at,u.email,u.id user_id FROM keys k JOIN users u ON u.id=k.user_id
  WHERE k.access_key LIKE ?1 ESCAPE '\\' OR k.name LIKE ?1 ESCAPE '\\' OR u.email LIKE ?1 ESCAPE '\\' ORDER BY k.created_at DESC LIMIT 200`, like(req.query.q))));
const theKey = (req) => db.get('SELECT k.*, u.email FROM keys k JOIN users u ON u.id=k.user_id WHERE access_key=?', req.params.ak) || fail(404, 'Không tìm thấy key.');
r.patch('/admin/keys/:ak', async (req, res) => {
  const k = theKey(req);
  const locked = !!req.body.locked;
  db.run('UPDATE keys SET locked=? WHERE access_key=?', +locked, k.access_key);
  await syncKeys(k.user_id);
  notify(k.user_id, locked ? 'Access key bị quản trị viên khoá' : 'Access key đã được mở khoá', k.name, '/keys');
  log(req, req.user.id, locked ? 'admin.key-lock' : 'admin.key-unlock', `${k.access_key} (${k.email})`);
  res.json({ ok: true });
});
r.delete('/admin/keys/:ak', async (req, res) => {
  const k = theKey(req);
  await iam.remove(k.access_key);
  db.run('DELETE FROM keys WHERE access_key=?', k.access_key);
  notify(k.user_id, 'Access key đã bị quản trị viên xoá', k.name, '/keys');
  log(req, req.user.id, 'admin.key-delete', `${k.access_key} (${k.email})`);
  res.json({ ok: true });
});
r.get('/admin/shares', (req, res) => res.json(db.all(`SELECT s.id,s.token,s.bucket,s.key,s.pass IS NOT NULL has_pass,s.downloads,s.max_downloads,s.expires_at,s.created_at,u.email,u.id user_id FROM shares s JOIN users u ON u.id=s.user_id
  WHERE s.bucket LIKE ?1 ESCAPE '\\' OR s.key LIKE ?1 ESCAPE '\\' OR s.token LIKE ?1 ESCAPE '\\' OR u.email LIKE ?1 ESCAPE '\\' ORDER BY s.id DESC LIMIT 200`, like(req.query.q))));
r.delete('/admin/shares/:id', (req, res) => {
  const s = db.get('SELECT * FROM shares WHERE id=?', Number(req.params.id)) || fail(404, 'Không tìm thấy liên kết.');
  db.run('DELETE FROM shares WHERE id=?', s.id);
  notify(s.user_id, 'Liên kết chia sẻ bị quản trị viên gỡ', `${s.bucket}/${s.key}`, '/shares');
  log(req, req.user.id, 'admin.share-remove', `${s.bucket}/${s.key}`);
  res.json({ ok: true });
});
r.get('/admin/boxes', (req, res) => res.json(db.all(`SELECT b.id,b.token,b.title,b.bucket,b.prefix,b.received,b.max_files,b.expires_at,b.created_at,u.email,u.id user_id FROM boxes b JOIN users u ON u.id=b.user_id
  WHERE b.title LIKE ?1 ESCAPE '\\' OR b.bucket LIKE ?1 ESCAPE '\\' OR u.email LIKE ?1 ESCAPE '\\' ORDER BY b.id DESC LIMIT 200`, like(req.query.q))));
const heldFile = (req) => db.get('SELECT * FROM box_files WHERE id=?', req.params.id) || fail(404, 'File không còn ở khu cách ly.');
r.get('/admin/box-files', (req, res) => res.json(db.all('SELECT f.*, u.email FROM box_files f JOIN users u ON u.id=f.user_id ORDER BY f.created_at DESC LIMIT 200').map((f) => ({ ...boxFileView(f), email: f.email, user_id: f.user_id, ip: f.ip }))));
r.post('/admin/box-files/:id', async (req, res) => {
  const f = heldFile(req), name = `${f.title}: ${f.key.split('/').pop()}${f.virus ? ` (${f.virus})` : ''}`;
  if (f.scan !== 'bad') fail(409, 'File đang chờ quét.');
  // Từ đây file lại chiếm chỗ trong gói của khách.
  assertFits(f.user_id, f.size);
  if (req.body.allow) {
    await deliver(f);
  } else {
    if (!scanning()) fail(409, 'Quét virus đang tắt.');
    db.run("UPDATE box_files SET scan='wait', virus='' WHERE id=?", f.id); wake();
  }
  db.run('UPDATE boxes SET received=received+1 WHERE id=?', f.box_id);
  log(req, req.user.id, req.body.allow ? 'admin.virus-allow' : 'admin.virus-rescan', name);
  res.json({ ok: true });
});
r.delete('/admin/box-files/:id', async (req, res) => {
  const f = heldFile(req);
  await removeBoxFiles([f]);
  if (f.scan === 'wait') db.run('UPDATE boxes SET received=MAX(0,received-1) WHERE id=?', f.box_id);
  log(req, req.user.id, 'admin.box-file-remove', `${f.title}: ${f.key.split('/').pop()}`);
  res.json({ ok: true });
});
r.delete('/admin/boxes/:id', async (req, res) => {
  const b = db.get('SELECT * FROM boxes WHERE id=?', Number(req.params.id)) || fail(404, 'Không tìm thấy hộp.');
  for (const u of db.all('SELECT * FROM uploads WHERE box_id=?', b.id)) await abortUpload(u);
  db.run('DELETE FROM boxes WHERE id=?', b.id);
  notify(b.user_id, 'Hộp nhận file bị quản trị viên đóng', b.title, '/boxes');
  log(req, req.user.id, 'admin.box-remove', `${b.title} (${b.bucket})`);
  res.json({ ok: true });
});

/* ---- Gửi thông báo ---- */
r.post('/admin/broadcast', (req, res) => {
  const title = str(req.body.title, 'Tiêu đề', { max: 120 });
  const body = String(req.body.body || '').slice(0, 1000);
  const planId = req.body.planId ? int(req.body.planId, 'Gói') : null;
  const list = db.all("SELECT id,email FROM users WHERE status='active' AND (?1 IS NULL OR plan_id=?1)", planId);
  for (const u of list) notify(u.id, title, body);
  if (req.body.mail) {
    if (!mailEnabled) fail(400, 'Đã gửi trong web, nhưng chưa cấu hình SMTP nên không gửi được email.');
    (async () => { for (const u of list) await sendMail(u.email, title, body).catch((e) => console.error('mail', e.message)); })();
  }
  log(req, req.user.id, 'admin.broadcast', `${title} → ${list.length} người`);
  res.json({ sent: list.length });
});

/* ---- Máy chủ ---- */
r.get('/admin/system', async (_req, res) => {
  const info = await iam.info().catch((e) => { console.error(e.message); return null; });
  const drives = (info?.servers || []).flatMap((s) => s.drives || []);
  const sum = (k) => drives.reduce((n, d) => n + (d[k] || 0), 0);
  const n = (sql, ...a) => db.get(sql, ...a).n;
  res.json({
    minio: info && { version: info.servers?.[0]?.version, uptime: info.servers?.[0]?.uptime, drives: drives.length, healthy: drives.filter((d) => d.state === 'ok').length, total: sum('totalspace'), used: sum('usedspace'), free: sum('availspace') },
    app: { node: process.version, uptime: Math.round(process.uptime()), memory: process.memoryUsage().rss, db: ['', '-wal'].reduce((n, x) => n + (fs.statSync(path.join(config.dataDir, `app.db${x}`), { throwIfNoEntry: false })?.size || 0), 0) },
    promised: n('SELECT COALESCE(SUM(COALESCE(u.quota_override,p.quota_bytes)),0) n FROM users u JOIN plans p ON p.id=u.plan_id'),
    uploads: n('SELECT COUNT(*) n FROM uploads'), stale: n('SELECT COUNT(*) n FROM uploads WHERE created_at<?', Date.now() - 36e5),
    sessions: n('SELECT COUNT(DISTINCT user_id) n FROM sessions WHERE expires_at>?', Date.now()),
    mail: mailEnabled, appUrl: config.appUrl, s3Url: config.s3.publicUrl, https: config.appUrl.startsWith('https:'), scanSeconds: config.usageScanSeconds,
  });
});
r.post('/admin/system/rescan', async (req, res) => {
  let done = 0;
  for (const b of db.all('SELECT name FROM buckets')) await scanBucket(b.name).then(() => done++, (e) => console.error('scan', b.name, e.message));
  log(req, req.user.id, 'admin.rescan', `${done} bucket`);
  res.json({ done });
});
r.post('/admin/system/clean-uploads', async (req, res) => {
  const list = db.all("SELECT * FROM uploads WHERE created_at<? AND kind='web'", Date.now() - 36e5);
  for (const u of list) await abortUpload(u);
  log(req, req.user.id, 'admin.clean-uploads', `${list.length} lượt`);
  res.json({ done: list.length });
});
r.post('/admin/system/test-mail', async (req, res) => {
  if (!mailEnabled) fail(400, 'Chưa cấu hình SMTP trong file .env.');
  await sendMail(req.user.email, 'Thử gửi email', 'Cấu hình SMTP đang hoạt động.').catch((e) => fail(400, `Không gửi được: ${e.message}`));
  res.json({ ok: true });
});
r.get('/admin/backup', async (req, res) => {
  const file = path.join(config.dataDir, `backup-${crypto.randomUUID()}.db`);
  backupTo(file);
  log(req, req.user.id, 'admin.backup');
  res.download(file, `sao-luu-${day(Date.now())}.db`, () => fs.rm(file, { force: true }, () => {}));
});

/* ---- Xuất CSV ---- */
// Ô bắt đầu bằng = + - @ bị Excel hiểu là công thức, nên thêm dấu nháy phía trước.
const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
const csv = (res, name, head, rows) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}-${day(Date.now())}.csv"` });
  res.send(`\ufeff${[head, ...rows].map((x) => x.map(cell).join(',')).join('\r\n')}`);
};
const iso = (t) => (t ? new Date(t).toISOString() : '');
r.get('/admin/export/users', (req, res) => {
  log(req, req.user.id, 'admin.export', 'khách hàng');
  csv(res, 'khach-hang', ['ID', 'Email', 'Tên', 'Quyền', 'Trạng thái', 'Gói', 'Hạn mức (byte)', 'Đã dùng (byte)', 'Bucket', 'Ngày tạo', 'Đăng nhập cuối', 'Ghi chú'],
    db.all(`SELECT u.*, p.name plan, COALESCE(u.quota_override,p.quota_bytes) quota, (SELECT COALESCE(SUM(used_bytes),0) FROM buckets WHERE user_id=u.id) bytes, (SELECT COUNT(*) FROM buckets WHERE user_id=u.id) buckets FROM users u JOIN plans p ON p.id=u.plan_id ORDER BY u.id`)
      .map((u) => [u.id, u.email, u.name, u.role, u.status, u.plan, u.quota, u.bytes, u.buckets, iso(u.created_at), iso(u.last_login), u.note]));
});
const logWhere = "(?1='' OR action LIKE ?1 || '%') AND (email LIKE ?2 ESCAPE '\\' OR detail LIKE ?2 ESCAPE '\\' OR ip LIKE ?2 ESCAPE '\\' OR (?2='%%'))";
r.get('/admin/export/logs', (req, res) => {
  log(req, req.user.id, 'admin.export', 'nhật ký');
  csv(res, 'nhat-ky', ['Thời gian', 'Tài khoản', 'Việc', 'Chi tiết', 'IP'],
    db.all(`SELECT * FROM logs WHERE ${logWhere} ORDER BY id DESC LIMIT 50000`, String(req.query.kind || ''), like(req.query.q)).map((l) => [iso(l.created_at), l.email, l.action, l.detail, l.ip]));
});
r.get('/admin/logs', (req, res) => {
  res.json(db.all(`SELECT * FROM logs WHERE ${logWhere} AND id<?3 ORDER BY id DESC LIMIT 100`, String(req.query.kind || ''), like(req.query.q), Number(req.query.before) || Number.MAX_SAFE_INTEGER));
});
export default r;
