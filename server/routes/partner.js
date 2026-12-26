import crypto from 'node:crypto';
import express, { Router } from 'express';
import { db, log, settings } from '../db.js';
import { config } from '../config.js';
import { startSession } from '../auth.js';
import { applyUserState, planOf, usageOf } from '../usage.js';
import { deleteUser } from '../users.js';
import { fail, hashPassword, hit, int, ipGroup, randomToken, sha256, str } from '../util.js';
import buckets from './buckets.js';
import keys from './keys.js';

/* Cổng cho website bán hàng (web VPS) tạo và quản lý kho cho khách của nó. Máy chủ gọi máy chủ, tắt khi chưa đặt PARTNER_TOKEN.
   Tài khoản tạo ở đây có email giả nên không trùng, không đụng tới khách tự đăng ký; họ vào web này bằng liên kết dùng một lần. */
const TOKEN = process.env.PARTNER_TOKEN || '';
if (TOKEN && TOKEN.length < 32) throw new Error('PARTNER_TOKEN cần ít nhất 32 ký tự.');
db.run(`CREATE TABLE IF NOT EXISTS partner_accounts(
  ref TEXT PRIMARY KEY, user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE, active INTEGER NOT NULL DEFAULT 1)`);

const r = Router();
const tickets = new Map(); // mã vào web -> { user, until }

r.get('/enter/:token', (req, res) => {
  hit(`enter:${ipGroup(req.ip)}`, 60, 60000);
  const id = sha256(req.params.token), t = tickets.get(id);
  tickets.delete(id);
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  if (!t || t.until < Date.now() || !db.get("SELECT 1 FROM users WHERE id=? AND status='active'", t.user)) return res.redirect(303, '/login');
  startSession(req, res, t.user);
  log(req, t.user, 'login', 'Từ website bán hàng');
  res.redirect(303, '/buckets');
});

r.use((req, _res, next) => {
  if (!TOKEN) fail(404, 'Không tìm thấy.');
  const got = Buffer.from(sha256(/^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1] ?? ''));
  if (!crypto.timingSafeEqual(got, Buffer.from(sha256(TOKEN)))) { hit(`partner:${ipGroup(req.ip)}`, 20, 60000); fail(401, 'Khoá kết nối không đúng.'); }
  next();
}, express.json({ limit: '100kb' }), (req, res, next) => { req.body ??= {}; res.set('Cache-Control', 'no-store'); next(); });

r.get('/plans', (_req, res) => res.json({
  siteName: settings().site_name, s3Url: config.s3.publicUrl, region: config.s3.region,
  plans: db.all('SELECT id,name,quota_bytes,max_file_bytes,max_buckets,max_keys FROM plans ORDER BY quota_bytes'),
}));

r.param('ref', (req, _res, next, ref) => {
  if (!/^[\w-]{8,64}$/.test(ref)) fail(400, 'Mã tài khoản không hợp lệ.');
  req.account = db.get('SELECT a.ref, a.active, u.* FROM partner_accounts a JOIN users u ON u.id=a.user_id WHERE a.ref=?', ref);
  next();
});
const need = (req) => req.account || fail(404, 'Không tìm thấy tài khoản.');
const view = (id) => {
  const u = db.get('SELECT plan_id,status,over_quota FROM users WHERE id=?', id), p = planOf(id), use = usageOf(id);
  return { planId: u.plan_id, status: u.status, overQuota: !!u.over_quota, quotaBytes: p.quota_bytes, maxBuckets: p.max_buckets, maxKeys: p.max_keys,
    bytes: use.bytes, objects: use.objects, buckets: use.buckets, keys: db.get('SELECT COUNT(*) n FROM keys WHERE user_id=?', id).n };
};

const saving = new Set();
/** Tạo hoặc cập nhật. Gọi lại bao nhiêu lần cũng ra cùng kết quả, nên bên gọi cứ thử lại khi lỗi. */
r.put('/accounts/:ref', async (req, res) => {
  const { ref } = req.params, active = req.body.active ? 1 : 0;
  const name = str(req.body.name, 'Tên', { max: 80 });
  const plan = db.get('SELECT * FROM plans WHERE id=?', int(req.body.planId, 'Gói')) || fail(404, 'Không tìm thấy gói.');
  if (saving.has(ref)) fail(409, 'Tài khoản này đang được cập nhật.');
  saving.add(ref);
  try {
    let id = req.account?.id;
    if (!id) {
      const pass = await hashPassword(randomToken());
      db.run('BEGIN IMMEDIATE');
      try {
        id = Number(db.run('INSERT INTO users(email,name,pass,plan_id,verified,note,created_at) VALUES(?,?,?,?,1,?,?)', `${ref.toLowerCase()}@web-vps.invalid`, name, pass, plan.id, 'Khách của web VPS. Gói và hạn dùng do web VPS quản lý.', Date.now()).lastInsertRowid);
        db.run('INSERT INTO partner_accounts(ref,user_id) VALUES(?,?)', ref, id);
        db.run('COMMIT');
      } catch (e) { db.run('ROLLBACK'); throw e; }
      log(req, id, 'register', 'Từ website bán hàng');
    }
    db.run('UPDATE users SET name=?, plan_id=? WHERE id=?', name, plan.id, id);
    // Chỉ đổi khi bên bán hàng đổi ý, để không mở lại tài khoản mà quản trị viên ở đây đã khoá.
    if (active !== (req.account?.active ?? 1)) {
      db.run('UPDATE users SET status=? WHERE id=?', active ? 'active' : 'banned', id);
      db.run('UPDATE partner_accounts SET active=? WHERE ref=?', active, ref);
      if (!active) db.run('DELETE FROM sessions WHERE user_id=?', id);
      log(req, id, active ? 'admin.unban' : 'admin.ban', 'Từ website bán hàng');
    }
    await applyUserState(id);
    res.json(view(id));
  } finally { saving.delete(ref); }
});
r.get('/accounts/:ref', (req, res) => res.json(view(need(req).id)));
r.delete('/accounts/:ref', async (req, res) => {
  if (req.body.confirm !== req.params.ref) fail(400, 'Thiếu xác nhận xoá.');
  if (req.account) { await deleteUser(req.account.id); log(req, null, 'admin.delete-user', req.account.email); }
  res.json({ ok: true });
});
const working = (req) => { const u = need(req); if (u.status !== 'active') fail(403, 'Kho đang bị khoá.'); return u; };
r.post('/accounts/:ref/enter', (req, res) => {
  const u = working(req), t = randomToken(), now = Date.now();
  for (const [k, v] of tickets) if (v.until < now) tickets.delete(k);
  tickets.set(sha256(t), { user: u.id, until: now + 60000 });
  res.json({ url: `${config.appUrl}/api/partner/enter/${t}` });
});
// Bucket và access key dùng lại đúng phần khách đang dùng trên web này, với cùng giới hạn của gói.
r.use('/accounts/:ref/api', (req, _res, next) => { req.user = working(req); next(); }, keys, buckets);
r.use((_req, _res) => fail(404, 'Không tìm thấy.'));
export default r;
