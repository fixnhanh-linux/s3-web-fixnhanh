import { applyUserState } from './usage.js';
import { alertAdmins, sendAll } from './alert.js';
import { config } from './config.js';
import { db, log, setSetting } from './db.js';
import fs from 'node:fs';
import path from 'node:path';
import { block, lists, rules, setMode, tighten, unblock } from './guard.js';
import { notify } from './notify.js';
import { hashPassword, password } from './util.js';

/* App FixNhanh Máy Chủ gọi file này ngay trên máy chủ: docker compose exec -T app node server/tro-ly.js <việc>.
   Ai chạy được lệnh này thì đã có toàn quyền trên máy, nên không hỏi đăng nhập. Mật khẩu chỉ nhận qua ống vào, không qua tham số. Trả về một dòng JSON. */
const n = (q, ...a) => db.get(q, ...a).n;
const input = async () => { let s = ''; for await (const c of process.stdin) s += c; return s; };
const one = (id) => { const u = db.get('SELECT id,email,role,status FROM users WHERE id=?', Number(id)); if (!u) throw new Error('Không còn khách này.'); return u; };
const jobs = {
  khach: () => ({
    users: db.all(`SELECT u.id,u.email,u.name,u.role,u.status,u.last_login login,p.name plan,COALESCE(u.quota_override,p.quota_bytes) quota,
      (SELECT COALESCE(SUM(used_bytes),0) FROM buckets b WHERE b.user_id=u.id) used,(SELECT COALESCE(SUM(objects),0) FROM buckets b WHERE b.user_id=u.id) files
      FROM users u JOIN plans p ON p.id=u.plan_id WHERE u.status<>'deleting' ORDER BY u.status='pending' DESC, used DESC, u.id LIMIT 500`),
    total: n("SELECT COUNT(*) n FROM users WHERE status<>'deleting'"), bytes: n('SELECT COALESCE(SUM(used_bytes),0) n FROM buckets'), files: n('SELECT COALESCE(SUM(objects),0) n FROM buckets'),
    pending: n("SELECT COUNT(*) n FROM users WHERE status='pending'"), requests: n("SELECT COUNT(*) n FROM plan_requests WHERE status='pending'"), reports: n("SELECT COUNT(*) n FROM reports WHERE status='open'"),
  }),
  async trangthai(id, to) {
    const u = one(id); if (!['active', 'banned'].includes(to)) throw new Error('Trạng thái không hợp lệ.'); if (u.role === 'admin') throw new Error('Không khoá được quản trị viên từ đây.');
    db.run('UPDATE users SET status=? WHERE id=?', to, u.id); if (to === 'banned') db.run('DELETE FROM sessions WHERE user_id=?', u.id);
    if (u.status === 'pending' && to === 'active') notify(u.id, 'Tài khoản đã được duyệt', 'Bạn có thể tạo kho và tải file lên ngay.', '/');
    log(null, null, to === 'banned' ? 'admin.ban' : 'admin.unban', `${u.email} (từ app Máy Chủ)`); await applyUserState(u.id); return { email: u.email };
  },
  async matkhau(id) {
    const u = one(id); if (u.role !== 'admin') throw new Error('Chỉ đặt lại cho quản trị viên.');
    const pass = await hashPassword(password(await input()));
    db.run("UPDATE users SET pass=?, totp_on=0, totp_secret=NULL, status='active' WHERE id=?", pass, u.id); db.run('DELETE FROM sessions WHERE user_id=?', u.id);
    log(null, null, 'admin.password', `${u.email} (từ app Máy Chủ)`); return { email: u.email };
  },
  chongpha: () => { let live = null; try { live = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'chong-pha.json'), 'utf8')); } catch { /* trang vừa bật */ } const { mode, tight } = rules(); return { live, mode, tight, ...lists(60) }; },
  chan: (ip, hours) => { const g = block(ip, Number(hours)); log(null, null, 'admin.guard-block', `${g} (từ app Máy Chủ)`); return { ip: g }; },
  bochan: (ip) => { const g = unblock(ip); log(null, null, 'admin.guard-unblock', `${g} (từ app Máy Chủ)`); return { ip: g }; },
  siet: (on) => { tighten(on === '1'); return {}; },
  chedo: (m) => { setMode(m); return {}; },
  async bao() { const { title, body } = JSON.parse(await input()); await sendAll('server', String(title).slice(0, 120), String(body).slice(0, 300), '/admin/system'); return {}; },
  /** Thử thông tin email trước khi lưu. Để trống mật khẩu thì dùng mật khẩu đang có, chỉ khi vẫn là máy chủ và tài khoản cũ. */
  async thumail() {
    const v = JSON.parse(await input()), t = (k, max = 200) => String(v[k] ?? '').trim().slice(0, max), host = t('host'), port = Number(v.port), user = t('user'), to = t('to'), was = config.smtp;
    if (!/^[a-z0-9.-]+$/i.test(host) || !(port > 0 && port < 65536)) throw new Error('Máy chủ hoặc cổng email không hợp lệ.'); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error('Địa chỉ nhận thư thử không hợp lệ.');
    const pass = String(v.pass ?? '') || (was?.host === host && was.auth?.user === user ? was.auth.pass : ''); if (user && !pass) throw new Error('Hãy nhập mật khẩu email.');
    const { default: mailer } = await import('nodemailer'); const m = mailer.createTransport({ host, port, secure: port === 465, auth: user ? { user, pass } : undefined, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 });
    try { await m.sendMail({ from: t('from') || user, to, subject: 'Thư thử từ trang S3', text: 'Email của trang đã gửi được. Khách sẽ nhận thư xác minh và thư đặt lại mật khẩu từ địa chỉ này.' }); } catch (e) { throw new Error(e.code === 'EAUTH' ? 'Sai tài khoản hoặc mật khẩu email. Gmail cần mật khẩu ứng dụng, không dùng mật khẩu thường.' : ['ECONNECTION', 'ETIMEDOUT', 'EDNS', 'ESOCKET', 'ECONNREFUSED'].includes(e.code) ? 'Không nối được máy chủ email. Kiểm tra tên máy chủ và cổng.' : `Máy chủ email từ chối: ${String(e.message).slice(0, 200)}`); }
    return {};
  },
  /** Đã tắt chép file gửi nhanh ra ngoài: trang Gửi file thôi báo có giữ bản. */ thoigiu() { setSetting('drop_keep', 0); return {}; },
  async qr(text) { const { default: qr } = await import('qrcode'); const m = qr.create(String(text), { errorCorrectionLevel: 'M' }).modules; return { size: m.size, bits: Array.from(m.data, Number).join('') }; },
  async kham() { return { db: db.get('PRAGMA quick_check').quick_check === 'ok', now: Date.now(), mail: Boolean(config.smtp?.host), admins: n("SELECT COUNT(*) n FROM users WHERE role='admin' AND status='active'"), no2fa: n("SELECT COUNT(*) n FROM users WHERE role='admin' AND status='active' AND totp_on=0") }; },
};
const [, , job, ...args] = process.argv;
try { if (!Object.hasOwn(jobs, job)) throw new Error('Không có việc này.'); console.log(JSON.stringify({ ok: true, ...(await jobs[job](...args)) })); process.exit(0); } catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); process.exit(1); }
