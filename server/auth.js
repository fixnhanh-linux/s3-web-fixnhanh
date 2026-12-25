import { db } from './db.js';
import { config } from './config.js';
import { fail, randomToken, sha256 } from './util.js';

const TTL = 30 * 864e5;
const secure = config.appUrl.startsWith('https:');
// Tiền tố __Host-: trang ở tên miền con khác (kho S3 chứa trang web của khách) không cài đè được phiên đăng nhập.
const COOKIE = secure ? '__Host-sid' : 'sid';
const cookieOpts = { httpOnly: true, sameSite: 'lax', secure, path: '/' };

const readCookie = (req) => req.headers.cookie?.match(secure ? /(?:^|;\s*)__Host-sid=([\w-]+)/ : /(?:^|;\s*)sid=([\w-]+)/)?.[1];

export function startSession(req, res, userId) {
  const token = randomToken();
  const now = Date.now();
  db.run('INSERT INTO sessions(id,user_id,ip,ua,created_at,expires_at) VALUES(?,?,?,?,?,?)',
    sha256(token), userId, req.ip, String(req.headers['user-agent'] || '').slice(0, 300), now, now + TTL);
  db.run('UPDATE users SET last_login=? WHERE id=?', now, userId);
  res.cookie(COOKIE, token, { ...cookieOpts, maxAge: TTL });
}
export function endSession(req, res) {
  if (req.sessionId) db.run('DELETE FROM sessions WHERE id=?', req.sessionId);
  res.clearCookie(COOKIE, cookieOpts);
}

export function loadUser(req, _res, next) {
  const t = readCookie(req);
  if (t) {
    const id = sha256(t);
    const s = db.get('SELECT user_id,expires_at FROM sessions WHERE id=? AND expires_at>?', id, Date.now());
    const u = s && db.get('SELECT * FROM users WHERE id=?', s.user_id);
    if (u && u.status === 'active') {
      req.user = u; req.sessionId = id;
      // App Windows tự sao lưu cả năm không ai mở: còn dùng thì phiên tự gia hạn. Trình duyệt vẫn hết hạn sau 30 ngày.
      if (s.expires_at < Date.now() + TTL / 2 && /^FixNhanh-/.test(req.headers['user-agent'] || '')) db.run('UPDATE sessions SET expires_at=? WHERE id=?', Date.now() + TTL, id);
    }
  }
  next();
}
export function requireUser(req, _res, next) {
  if (!req.user) fail(401, 'Bạn cần đăng nhập.');
  next();
}
export function requireAdmin(req, _res, next) {
  if (!req.user) fail(401, 'Bạn cần đăng nhập.');
  if (req.user.role !== 'admin') fail(403, 'Chỉ quản trị viên dùng được mục này.');
  next();
}
/** Chống CSRF: form từ trang khác không gắn được header này. */
export function csrf(req, _res, next) {
  if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-requested-with'] !== 'app') fail(403, 'Yêu cầu không hợp lệ.');
  next();
}
