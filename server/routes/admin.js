import { Router } from 'express';
import { db, log, settings, setSetting } from '../db.js';
import { COLORS } from '../colors.js';
import { requireAdmin } from '../auth.js';
import { applyUserState, planOf } from '../usage.js';
import { notify } from '../notify.js';
import { removeDrop } from '../drops.js';
import { deleteUser } from '../users.js';
import { mailEnabled, sendMail } from '../mailer.js';
import { email, fail, hashPassword, int, password, str } from '../util.js';

const r = Router();
r.use('/admin', requireAdmin);

r.get('/admin/stats', (_req, res) => {
  const n = (sql) => db.get(sql).n;
  res.json({
    users: n('SELECT COUNT(*) n FROM users'), newUsers: db.get('SELECT COUNT(*) n FROM users WHERE created_at>?', Date.now() - 7 * 864e5).n,
    buckets: n('SELECT COUNT(*) n FROM buckets'), objects: n('SELECT COALESCE(SUM(objects),0) n FROM buckets'),
    bytes: n('SELECT COALESCE(SUM(used_bytes),0) n FROM buckets'),
    promised: n('SELECT COALESCE(SUM(COALESCE(u.quota_override,p.quota_bytes)),0) n FROM users u JOIN plans p ON p.id=u.plan_id'),
    pendingRequests: n("SELECT COUNT(*) n FROM plan_requests WHERE status='pending'"), openReports: n("SELECT COUNT(*) n FROM reports WHERE status='open'"),
    top: db.all('SELECT u.email, SUM(b.used_bytes) bytes FROM buckets b JOIN users u ON u.id=b.user_id GROUP BY u.id HAVING SUM(b.used_bytes)>0 ORDER BY 2 DESC LIMIT 8'),
  });
});

r.get('/admin/users', (req, res) => {
  const q = `%${String(req.query.q || '').replace(/[%_\\]/g, '\\$&')}%`;
  const page = int(req.query.page || 0, 'Trang');
  const status = ['active', 'pending', 'banned'].includes(req.query.status) ? req.query.status : '';
  const plan = Number(req.query.plan) || 0;
  const order = { used: 'bytes DESC', login: 'u.last_login DESC' }[req.query.sort] || 'u.id DESC';
  const where = `(u.email LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\')${status ? ` AND u.status='${status}'` : ''}${plan ? ` AND u.plan_id=${plan}` : ''}`;
  res.json({
    total: db.get(`SELECT COUNT(*) n FROM users u WHERE ${where}`, q, q).n,
    users: db.all(`SELECT u.id,u.email,u.name,u.role,u.status,u.verified,u.totp_on,u.plan_id,u.created_at,u.last_login,p.name plan,COALESCE(u.quota_override,p.quota_bytes) quota_bytes,
      (SELECT COALESCE(SUM(used_bytes),0) FROM buckets WHERE user_id=u.id) bytes, (SELECT COUNT(*) FROM buckets WHERE user_id=u.id) buckets
      FROM users u JOIN plans p ON p.id=u.plan_id WHERE ${where} ORDER BY ${order} LIMIT 50 OFFSET ?`, q, q, page * 50),
  });
});
const target = (req) => db.get('SELECT * FROM users WHERE id=?', Number(req.params.id)) || fail(404, 'Không tìm thấy người dùng.');

r.patch('/admin/users/:id', async (req, res) => {
  const u = target(req);
  const b = req.body;
  if (u.id === req.user.id && (b.status || b.role)) fail(400, 'Bạn không thể tự khoá hoặc đổi quyền của mình.');
  if (b.status !== undefined) {
    if (!['active', 'banned'].includes(b.status)) fail(400, 'Trạng thái không hợp lệ.');
    db.run('UPDATE users SET status=? WHERE id=?', b.status, u.id);
    if (u.status === 'pending' && b.status === 'active') {
      notify(u.id, 'Tài khoản đã được duyệt', 'Chào mừng bạn. Hãy tạo bucket đầu tiên.', '/buckets');
      if (mailEnabled) sendMail(u.email, 'Tài khoản đã được duyệt', 'Bạn có thể đăng nhập và sử dụng ngay.').catch((e) => console.error('mail', e.message));
    }
    if (b.status === 'banned') db.run('DELETE FROM sessions WHERE user_id=?', u.id);
    log(req, req.user.id, `admin.${b.status === 'banned' ? 'ban' : 'unban'}`, u.email);
  }
  if (b.role !== undefined) {
    if (!['user', 'admin'].includes(b.role)) fail(400, 'Quyền không hợp lệ.');
    db.run('UPDATE users SET role=? WHERE id=?', b.role, u.id);
    log(req, req.user.id, 'admin.role', `${u.email} → ${b.role}`);
  }
  if (b.planId !== undefined) {
    const p = db.get('SELECT * FROM plans WHERE id=?', int(b.planId, 'Gói')) || fail(404, 'Không tìm thấy gói.');
    db.run('UPDATE users SET plan_id=? WHERE id=?', p.id, u.id);
    log(req, req.user.id, 'admin.plan', `${u.email} → ${p.name}`);
  }
  if (b.name !== undefined) db.run('UPDATE users SET name=? WHERE id=?', str(b.name, 'Tên', { max: 80 }), u.id);
  if (b.email !== undefined && b.email !== u.email) {
    const mail = email(b.email);
    if (db.get('SELECT 1 FROM users WHERE email=? AND id<>?', mail, u.id)) fail(409, 'Email này đã có tài khoản.');
    db.run('UPDATE users SET email=? WHERE id=?', mail, u.id);
    log(req, req.user.id, 'admin.email', `${u.email} → ${mail}`);
  }
  if (b.note !== undefined) db.run('UPDATE users SET note=? WHERE id=?', String(b.note).slice(0, 1000), u.id);
  if (b.quotaOverride !== undefined) {
    const v = b.quotaOverride === null ? null : int(b.quotaOverride, 'Hạn mức riêng', { min: 1 });
    db.run('UPDATE users SET quota_override=? WHERE id=?', v, u.id);
    log(req, req.user.id, 'admin.quota', `${u.email} → ${v === null ? 'theo gói' : `${(v / 1024 ** 3).toFixed(2)} GB`}`);
  }
  if (b.verified) db.run('UPDATE users SET verified=1 WHERE id=?', u.id);
  if (b.disable2fa) {
    db.run('UPDATE users SET totp_on=0, totp_secret=NULL WHERE id=?', u.id);
    log(req, req.user.id, 'admin.2fa-off', u.email);
  }
  if (b.password !== undefined) {
    db.run('UPDATE users SET pass=? WHERE id=?', await hashPassword(password(b.password)), u.id);
    db.run('DELETE FROM sessions WHERE user_id=? AND id<>?', u.id, req.sessionId);
    log(req, req.user.id, 'admin.password', u.email);
  }
  if (b.status !== undefined || b.planId !== undefined || b.quotaOverride !== undefined) await applyUserState(u.id);
  res.json({ ok: true });
});
r.delete('/admin/users/:id', async (req, res) => {
  const u = target(req);
  if (u.id === req.user.id) fail(400, 'Bạn không thể tự xoá mình.');
  if (req.body?.confirm !== u.email) fail(400, 'Nhập đúng email để xác nhận xoá.');
  await deleteUser(u.id);
  log(req, req.user.id, 'admin.delete-user', u.email);
  res.json({ ok: true });
});

r.get('/admin/buckets', (req, res) => {
  const q = `%${String(req.query.q || '').replace(/[%_\\]/g, '\\$&')}%`;
  res.json(db.all("SELECT b.name,b.public,b.public_locked,u.id user_id,b.versioning,b.used_bytes bytes,b.objects,b.created_at,u.email FROM buckets b JOIN users u ON u.id=b.user_id WHERE b.name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' ORDER BY b.used_bytes DESC LIMIT 200", q, q));
});

/* ---- Gói ---- */
const planBody = (b) => [str(b.name, 'Tên gói', { max: 40 }), String(b.description || '').slice(0, 200),
  int(b.quota_bytes, 'Dung lượng', { min: 1 }), int(b.max_file_bytes, 'Kích thước file', { min: 1 }),
  int(b.max_buckets, 'Số bucket', { max: 10000 }), int(b.max_keys, 'Số key', { max: 10000 }), +!!b.requestable];
const dup = (e) => { if (/UNIQUE/.test(e.message)) fail(409, 'Đã có gói trùng tên.'); throw e; };
const makeDefault = (id) => { db.run('UPDATE plans SET is_default=(id=?)', id); };

r.post('/admin/plans', (req, res) => {
  const v = planBody(req.body);
  let id;
  try { id = Number(db.run('INSERT INTO plans(name,description,quota_bytes,max_file_bytes,max_buckets,max_keys,requestable) VALUES(?,?,?,?,?,?,?)', ...v).lastInsertRowid); } catch (e) { dup(e); }
  if (req.body.is_default) makeDefault(id);
  log(req, req.user.id, 'admin.plan-create', v[0]);
  res.json({ ok: true });
});
r.put('/admin/plans/:id', async (req, res) => {
  const id = Number(req.params.id);
  const old = db.get('SELECT * FROM plans WHERE id=?', id) || fail(404, 'Không tìm thấy gói.');
  const v = planBody(req.body);
  try { db.run('UPDATE plans SET name=?,description=?,quota_bytes=?,max_file_bytes=?,max_buckets=?,max_keys=?,requestable=? WHERE id=?', ...v, id); } catch (e) { dup(e); }
  if (req.body.is_default) makeDefault(id);
  log(req, req.user.id, 'admin.plan-update', v[0]);
  if (old.quota_bytes !== v[2]) for (const u of db.all('SELECT id FROM users WHERE plan_id=?', id)) await applyUserState(u.id);
  res.json({ ok: true });
});
r.delete('/admin/plans/:id', (req, res) => {
  const p = db.get('SELECT * FROM plans WHERE id=?', Number(req.params.id)) || fail(404, 'Không tìm thấy gói.');
  if (p.is_default) fail(400, 'Không thể xoá gói mặc định.');
  if (db.get('SELECT 1 FROM users WHERE plan_id=?', p.id)) fail(409, 'Vẫn còn người dùng ở gói này. Hãy chuyển họ sang gói khác trước.');
  db.run('DELETE FROM plans WHERE id=?', p.id);
  log(req, req.user.id, 'admin.plan-delete', p.name);
  res.json({ ok: true });
});

/* ---- Yêu cầu nâng gói, báo cáo vi phạm ---- */
r.get('/admin/requests', (_req, res) => res.json(db.all(`SELECT r.*, u.email, p.name plan, c.name current,
  (SELECT COALESCE(SUM(used_bytes),0) FROM buckets WHERE user_id=u.id) bytes
  FROM plan_requests r JOIN users u ON u.id=r.user_id JOIN plans p ON p.id=r.plan_id JOIN plans c ON c.id=u.plan_id
  ORDER BY r.status='pending' DESC, r.id DESC LIMIT 200`)));
r.post('/admin/requests/:id', async (req, res) => {
  const q = db.get("SELECT * FROM plan_requests WHERE id=? AND status='pending'", Number(req.params.id)) || fail(404, 'Yêu cầu đã được xử lý.');
  const ok = !!req.body.approve;
  db.run('UPDATE plan_requests SET status=? WHERE id=?', ok ? 'approved' : 'rejected', q.id);
  const u = db.get('SELECT * FROM users WHERE id=?', q.user_id);
  if (ok) {
    db.run('UPDATE users SET plan_id=? WHERE id=?', q.plan_id, q.user_id);
    await applyUserState(q.user_id);
  }
  log(req, req.user.id, ok ? 'admin.approve' : 'admin.reject', u.email);
  notify(q.user_id, ok ? 'Yêu cầu nâng gói đã được duyệt' : 'Yêu cầu nâng gói chưa được duyệt', `Gói hiện tại: ${planOf(q.user_id).name}`, '/plans');
  if (mailEnabled) sendMail(u.email, 'Kết quả xin nâng gói', ok ? `Yêu cầu của bạn đã được duyệt. Gói hiện tại: ${planOf(u.id).name}.` : 'Yêu cầu nâng gói của bạn chưa được duyệt lần này.').catch((e) => console.error('mail', e.message));
  res.json({ ok: true });
});
r.get('/admin/reports', (_req, res) => res.json(db.all("SELECT r.*, u.email owner, (SELECT COUNT(*) FROM shares s WHERE s.token=r.token)+(SELECT COUNT(*) FROM drops d WHERE d.token=r.token) live, r.target LIKE 'Gửi nhanh: %' is_drop FROM reports r LEFT JOIN users u ON u.id=r.owner_id ORDER BY r.status='open' DESC, r.id DESC LIMIT 200")));
r.post('/admin/reports/:id', async (req, res) => {
  const p = db.get('SELECT * FROM reports WHERE id=?', Number(req.params.id)) || fail(404, 'Không tìm thấy báo cáo.');
  if (req.body.removeShare) {
    db.run('DELETE FROM shares WHERE token=?', p.token);
    const d = db.get('SELECT id FROM drops WHERE token=?', p.token);
    if (d) await removeDrop(d.id);
  }
  db.run("UPDATE reports SET status='closed' WHERE id=?", p.id);
  log(req, req.user.id, req.body.removeShare ? 'admin.share-remove' : 'admin.report-close', p.target);
  res.json({ ok: true });
});

// Bỏ các mục bí mật của kênh báo tin (mã bot, tên kênh).
r.get('/admin/settings', (_req, res) => res.json({ ...Object.fromEntries(Object.entries(settings()).filter(([k]) => !/^(tg|ntfy)_/.test(k))), colors: COLORS }));
r.put('/admin/settings', (req, res) => {
  if (req.body.color !== undefined && !Object.hasOwn(COLORS, req.body.color)) fail(400, 'Màu không hợp lệ.');
  setSetting('site_name', str(req.body.site_name, 'Tên trang', { max: 60 }));
  setSetting('registration', req.body.registration ? 1 : 0);
  setSetting('announcement', String(req.body.announcement || '').slice(0, 500));
  for (const k of ['approve_signup', 'maintenance', 'allow_public', 'allow_boxes', 'allow_import']) if (req.body[k] !== undefined) setSetting(k, req.body[k] ? 1 : 0);
  for (const [k, max] of [['blocked_domains', 5000], ['contact', 300], ['terms', 20000]]) if (req.body[k] !== undefined) setSetting(k, String(req.body[k]).slice(0, max));
  if (req.body.color) setSetting('color', req.body.color);
  log(req, req.user.id, 'admin.settings');
  res.json({ ok: true });
});
export default r;
