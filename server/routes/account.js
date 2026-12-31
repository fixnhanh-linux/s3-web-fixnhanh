import { Router } from 'express';
import QRCode from 'qrcode';
import { db, log, settings, siteColor } from '../db.js';
import { scanning } from '../scanner.js';
import { config } from '../config.js';
import { mailEnabled, sendMail } from '../mailer.js';
import { startSession, endSession, requireUser } from '../auth.js';
import { checkPassword, checkTotp, email, fail, hashPassword, hit, int, ipGroup, limit, newTotpSecret, password, randomToken, sha256, str } from '../util.js';
import { planOf, usageOf } from '../usage.js';
import { alertAdmins, maskEmail } from '../alert.js';
import { notify } from '../notify.js';
import { deleteUser } from '../users.js';
import { desktop, desktopStore } from '../desktop.js';
import { latest } from '../update.js';

const r = Router();
const MIN = 60000;

function issueToken(userId, type, ttl) {
  const t = randomToken();
  db.run('DELETE FROM tokens WHERE user_id=? AND type=?', userId, type);
  db.run('INSERT INTO tokens(hash,user_id,type,expires_at) VALUES(?,?,?,?)', sha256(t), userId, type, Date.now() + ttl);
  return t;
}
function takeToken(token, type) {
  const t = db.get('SELECT * FROM tokens WHERE hash=? AND type=? AND expires_at>?', sha256(String(token || '')), type, Date.now());
  if (!t) fail(400, 'Liên kết đã hết hạn hoặc đã được dùng. Hãy yêu cầu liên kết mới.');
  db.run('DELETE FROM tokens WHERE hash=?', t.hash);
  return t.user_id;
}
const sendVerify = (u) => sendMail(u.email, 'Xác minh email',
  `Chào ${u.name},\n\nMở liên kết sau để kích hoạt tài khoản (hiệu lực 24 giờ):\n${config.appUrl}/verify/${issueToken(u.id, 'verify', 864e5)}\n`);

r.get('/config', (_req, res) => {
  const s = settings();
  res.json({
    siteName: s.site_name, color: siteColor(), registration: s.registration === '1', announcement: s.announcement, maintenance: s.maintenance === '1', contact: s.contact, terms: s.terms,
    drops: { mode: s.drop_mode, maxBytes: s.drop_max_mb * 1048576, maxDays: Number(s.drop_days), scan: scanning(), keep: s.drop_keep === '1' },
    desktop, desktopStore, features: { public: s.allow_public === '1', boxes: s.allow_boxes === '1', import: s.allow_import === '1' }, mail: mailEnabled,
    s3Url: config.s3.publicUrl, region: config.s3.region,
    plans: db.all('SELECT id,name,description,quota_bytes,max_file_bytes,max_buckets,max_keys,is_default,requestable FROM plans ORDER BY quota_bytes'),
  });
});

r.post('/register', limit('register', 10, 60 * MIN), async (req, res) => {
  if (settings().registration !== '1') fail(403, 'Trang đang tạm đóng đăng ký.');
  const mail = email(req.body.email);
  const blocked = settings().blocked_domains.toLowerCase().split(/[\s,;]+/).filter(Boolean);
  const host = mail.split('@')[1];
  if (blocked.some((d) => host === d || host.endsWith(`.${d}`))) fail(403, 'Trang không nhận đăng ký từ nhà cung cấp email này.');
  const waiting = settings().approve_signup === '1';
  const name = str(req.body.name, 'Tên', { max: 80 });
  const pass = await hashPassword(password(req.body.password));
  if (db.get('SELECT 1 FROM users WHERE email=?', mail)) fail(409, 'Email này đã được đăng ký.');
  const plan = db.get('SELECT id FROM plans WHERE is_default=1');
  const id = Number(db.run('INSERT INTO users(email,name,pass,plan_id,verified,created_at) VALUES(?,?,?,?,?,?)',
    mail, name, pass, plan.id, mailEnabled ? 0 : 1, Date.now()).lastInsertRowid);
  log(req, id, 'register');
  if (waiting) db.run("UPDATE users SET status='pending' WHERE id=?", id);
  alertAdmins('signup', waiting ? 'Có khách mới chờ duyệt' : 'Có khách mới đăng ký', maskEmail(mail), waiting ? '/admin/users?status=pending' : '/admin/users', { bell: waiting });
  if (mailEnabled) {
    await sendVerify({ id, email: mail, name }).catch((e) => console.error('mail', e.message));
    return res.json({ needVerify: true, needApproval: waiting });
  }
  if (waiting) return res.json({ needApproval: true });
  startSession(req, res, id);
  res.json({ ok: true });
});

r.post('/login', limit('login', 30, 15 * MIN), async (req, res) => {
  const mail = email(req.body.email);
  const u = db.get('SELECT * FROM users WHERE email=?', mail);
  // Nơi từng đăng nhập được đếm riêng, để người lạ cố tình nhập sai không khoá được chủ tài khoản.
  const here = ipGroup(req.ip);
  const known = u && db.all("SELECT DISTINCT ip FROM logs WHERE user_id=? AND action IN ('login','register')", u.id).some((l) => ipGroup(l.ip || '') === here);
  hit(`login:${mail}${known ? `:${here}` : ''}`, 10, 15 * MIN);
  const ok = await checkPassword(req.body.password || '', u?.pass || `${'00'.repeat(16)}:${'00'.repeat(64)}`);
  if (!u || !ok) fail(401, 'Email hoặc mật khẩu không đúng.');
  if (u.status === 'pending') fail(403, 'Tài khoản đang chờ quản trị viên duyệt.');
  if (u.status !== 'active') fail(403, 'Tài khoản đang bị khoá. Liên hệ quản trị viên để được hỗ trợ.');
  // Chỉ báo sau khi mật khẩu đã đúng, nên không giúp dò ra ai là quản trị viên.
  if (req.body.portal === 'admin' && u.role !== 'admin') fail(403, 'Tài khoản này không có quyền quản trị. Hãy chọn thẻ Khách hàng để đăng nhập.');
  if (!u.verified) {
    hit(`verify:${mail}`, 5, 60 * MIN);
    await sendVerify(u).catch((e) => console.error('mail', e.message));
    fail(403, 'Email chưa được xác minh. Chúng tôi vừa gửi lại liên kết, hãy kiểm tra hộp thư.');
  }
  if (u.totp_on) {
    if (!req.body.code) return res.json({ need2fa: true });
    if (!checkTotp(u.totp_secret, req.body.code)) fail(401, 'Mã xác thực không đúng hoặc đã hết hạn.');
  }
  startSession(req, res, u.id);
  if (u.last_login && !db.get("SELECT 1 FROM logs WHERE user_id=? AND ip=? AND action IN ('login','register')", u.id, req.ip)) {
    notify(u.id, 'Đăng nhập từ địa chỉ mới', `IP ${req.ip}. Nếu không phải bạn, hãy đổi mật khẩu ngay.`, '/account');
    if (u.role === 'admin') alertAdmins('login', 'Quản trị viên đăng nhập từ địa chỉ mới', `${maskEmail(u.email)}, IP ${req.ip}. Nếu không phải bạn, hãy đổi mật khẩu ngay.`, '/account', { bell: false });
  }
  log(req, u.id, 'login', req.body.portal === 'admin' ? 'Cổng quản trị' : '');
  res.json({ ok: true, role: u.role });
});

r.post('/logout', (req, res) => { endSession(req, res); res.json({ ok: true }); });

r.post('/verify', limit('verify', 20, 15 * MIN), (req, res) => {
  const id = takeToken(req.body.token, 'verify');
  db.run('UPDATE users SET verified=1 WHERE id=?', id);
  res.json({ ok: true });
});
r.post('/forgot', limit('forgot', 5, 60 * MIN), (req, res) => {
  if (!mailEnabled) fail(400, 'Trang chưa cấu hình email. Hãy liên hệ quản trị viên để đặt lại mật khẩu.');
  const u = db.get('SELECT * FROM users WHERE email=?', email(req.body.email));
  // Không chờ gửi xong và trả lời giống nhau để không lộ email nào có tài khoản.
  if (u) sendMail(u.email, 'Đặt lại mật khẩu',
    `Chào ${u.name},\n\nMở liên kết sau để đặt mật khẩu mới (hiệu lực 1 giờ):\n${config.appUrl}/reset/${issueToken(u.id, 'reset', 60 * MIN)}\n\nNếu bạn không yêu cầu, hãy bỏ qua email này.\n`)
    .catch((e) => console.error('mail', e.message));
  res.json({ ok: true });
});
r.post('/reset', limit('reset', 20, 15 * MIN), async (req, res) => {
  const pass = await hashPassword(password(req.body.password));
  const id = takeToken(req.body.token, 'reset');
  db.run('UPDATE users SET pass=?, verified=1 WHERE id=?', pass, id);
  db.run('DELETE FROM sessions WHERE user_id=?', id);
  log(req, id, 'password.reset');
  res.json({ ok: true });
});

/* ---- Cần đăng nhập ---- */
r.get('/me', (req, res) => {
  if (!req.user) return res.json({ user: null });
  const u = req.user;
  res.json({
    user: { id: u.id, email: u.email, name: u.name, role: u.role, totp: !!u.totp_on, overQuota: !!u.over_quota, createdAt: u.created_at },
    plan: planOf(u.id), usage: usageOf(u.id),
    todo: u.role === 'admin' ? {
      signups: db.get("SELECT COUNT(*) n FROM users WHERE status='pending'").n,
      requests: db.get("SELECT COUNT(*) n FROM plan_requests WHERE status='pending'").n,
      reports: db.get("SELECT COUNT(*) n FROM reports WHERE status='open'").n,
      updates: latest() ? 1 : 0,
    } : undefined,
    unread: db.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read=0', u.id).n,
    keys: db.get('SELECT COUNT(*) n FROM keys WHERE user_id=?', u.id).n,
  });
});
r.get('/usage/history', requireUser, (req, res) => {
  res.json(db.all("SELECT day,bytes,objects FROM usage_history WHERE user_id=? AND day>=date('now','localtime','-29 day') ORDER BY day", req.user.id));
});
r.get('/logs', requireUser, (req, res) => {
  const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
  res.json(db.all('SELECT id,action,detail,ip,created_at FROM logs WHERE user_id=? AND id<? ORDER BY id DESC LIMIT 50', req.user.id, before));
});

const confirmPassword = async (req) => {
  hit(`confirm:${req.user.id}`, 10, 15 * MIN);
  if (!(await checkPassword(req.body.password || '', req.user.pass))) fail(403, 'Mật khẩu hiện tại không đúng.');
};
r.patch('/me', requireUser, (req, res) => {
  db.run('UPDATE users SET name=? WHERE id=?', str(req.body.name, 'Tên', { max: 80 }), req.user.id);
  res.json({ ok: true });
});
r.post('/me/password', requireUser, async (req, res) => {
  await confirmPassword(req);
  db.run('UPDATE users SET pass=? WHERE id=?', await hashPassword(password(req.body.newPassword)), req.user.id);
  db.run('DELETE FROM sessions WHERE user_id=? AND id<>?', req.user.id, req.sessionId);
  log(req, req.user.id, 'password.change');
  res.json({ ok: true });
});
r.post('/me/2fa/setup', requireUser, async (req, res) => {
  if (req.user.totp_on) fail(400, 'Xác thực 2 bước đang bật.');
  const secret = newTotpSecret();
  db.run('UPDATE users SET totp_secret=? WHERE id=?', secret, req.user.id);
  const issuer = settings().site_name;
  const uri = `otpauth://totp/${encodeURIComponent(`${issuer}:${req.user.email}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;
  res.json({ secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
});
r.post('/me/2fa/enable', requireUser, (req, res) => {
  hit(`confirm:${req.user.id}`, 10, 15 * MIN);
  if (!req.user.totp_secret || !checkTotp(req.user.totp_secret, req.body.code)) fail(400, 'Mã xác thực không đúng. Kiểm tra lại giờ trên điện thoại.');
  db.run('UPDATE users SET totp_on=1 WHERE id=?', req.user.id);
  log(req, req.user.id, '2fa.enable');
  res.json({ ok: true });
});
r.post('/me/2fa/disable', requireUser, async (req, res) => {
  await confirmPassword(req);
  db.run('UPDATE users SET totp_on=0, totp_secret=NULL WHERE id=?', req.user.id);
  log(req, req.user.id, '2fa.disable');
  res.json({ ok: true });
});
r.get('/me/sessions', requireUser, (req, res) => {
  res.json(db.all('SELECT id,ip,ua,created_at FROM sessions WHERE user_id=? AND expires_at>? ORDER BY created_at DESC', req.user.id, Date.now())
    .map((s) => ({ ...s, current: s.id === req.sessionId })));
});
r.delete('/me/sessions/:id', requireUser, (req, res) => {
  db.run('DELETE FROM sessions WHERE id=? AND user_id=?', req.params.id, req.user.id);
  res.json({ ok: true });
});
r.post('/me/delete', requireUser, async (req, res) => {
  await confirmPassword(req);
  if (req.user.role === 'admin') fail(400, 'Không thể tự xoá tài khoản quản trị.');
  await deleteUser(req.user.id);
  log(req, null, 'account.delete', req.user.email);
  endSession(req, res);
  res.json({ ok: true });
});

/* ---- Xin nâng gói ---- */
r.get('/plan-requests', requireUser, (req, res) => {
  res.json(db.all('SELECT r.id,r.status,r.reason,r.created_at,p.name plan FROM plan_requests r JOIN plans p ON p.id=r.plan_id WHERE r.user_id=? ORDER BY r.id DESC LIMIT 20', req.user.id));
});
r.post('/plan-requests', requireUser, (req, res) => {
  const plan = db.get('SELECT * FROM plans WHERE id=? AND requestable=1', int(req.body.planId, 'Gói'));
  if (!plan) fail(404, 'Gói này không nhận đăng ký.');
  if (plan.id === req.user.plan_id) fail(400, 'Bạn đang dùng gói này.');
  if (db.get("SELECT 1 FROM plan_requests WHERE user_id=? AND status='pending'", req.user.id)) fail(409, 'Bạn đã có một yêu cầu đang chờ duyệt.');
  const reason = str(req.body.reason, 'Mục đích sử dụng', { min: 10, max: 1000 });
  db.run('INSERT INTO plan_requests(user_id,plan_id,reason,created_at) VALUES(?,?,?,?)', req.user.id, plan.id, reason, Date.now());
  alertAdmins('request', 'Khách xin nâng gói', `${maskEmail(req.user.email)} → ${plan.name}`, '/admin/requests');
  log(req, req.user.id, 'plan.request', plan.name);
  res.json({ ok: true });
});

export default r;
