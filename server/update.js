import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { alertAdmins } from './alert.js';
import { requireAdmin } from './auth.js';
import { config, ROOT } from './config.js';
import { log, setSetting, settings } from './db.js';
import { fail } from './util.js';

/* Báo và xin cập nhật trang. Web không tự tải hay chạy gì: app FixNhanh Máy Chủ trên máy chủ hỏi GitHub, tải, kiểm tra rồi cài.
   Hai bên trao đổi qua thư mục cap-nhat trong dữ liệu của web:
   ban-moi.json (app ghi: có bản mới), song (app chạm vào mỗi lần xem), trang-thai.json (app ghi: đang làm tới đâu), yeu-cau (web ghi: quản trị viên bấm cập nhật). */
const dir = path.join(config.dataDir, 'cap-nhat'), at = (f) => path.join(dir, f);
export const current = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/version.json'), 'utf8')).version;
export const newer = (a, b) => { const [x, y] = [a, b].map((v) => String(v || 0).split('.').map(Number)); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const read = (f) => { try { return JSON.parse(fs.readFileSync(at(f), 'utf8')); } catch { return null; } };
const version = (v) => typeof v === 'string' && /^\d{1,5}(\.\d{1,5}){0,3}$/.test(v);

export function latest() {
  const n = read('ban-moi.json');
  if (!n || ![n.version, n.web, n.app, n.have].every(version) || !(newer(n.web, current) || newer(n.app, n.have))) return null;
  return { version: n.version, web: newer(n.web, current), app: newer(n.app, n.have), notes: (Array.isArray(n.notes) ? n.notes : []).filter((x) => typeof x === 'string').slice(0, 12).map((x) => x.slice(0, 200)) };
}
const alive = () => { try { return Date.now() - fs.statSync(at('song')).mtimeMs < 5 * 60000; } catch { return false; } };
function check() {
  const n = latest();
  if (!n || settings().update_told === n.version) return;
  setSetting('update_told', n.version);
  alertAdmins('update', `Có bản cập nhật ${n.version}`, n.notes.join('. ') || 'Mở trang Máy chủ để cập nhật.', '/admin/system');
}
let timer;
export function startUpdates(seconds) { fs.mkdirSync(dir, { recursive: true }); fs.rmSync(at('yeu-cau'), { force: true }); check(); timer = setInterval(check, seconds * 1000); timer.unref(); }

const r = Router();
r.use('/admin/update', requireAdmin);
r.get('/admin/update', (_req, res) => {
  let s = read('trang-thai.json');
  if (s?.state === 'lam' && Date.now() - fs.statSync(at('trang-thai.json')).mtimeMs > 70 * 60000) s = null; // máy tắt giữa chừng
  res.json({ current, latest: latest(), online: alive(), asked: fs.existsSync(at('yeu-cau')), state: s && ['lam', 'loi'].includes(s.state) ? { state: s.state, text: String(s.text || '').slice(0, 300) } : null });
});
r.post('/admin/update', (req, res) => {
  const n = latest();
  if (!n) fail(409, 'Trang đang ở bản mới nhất.');
  if (!alive()) fail(409, 'App FixNhanh Máy Chủ trên máy chủ chưa chạy. Mở app đó rồi thử lại.');
  fs.rmSync(at('trang-thai.json'), { force: true }); fs.writeFileSync(at('yeu-cau'), n.version);
  log(req, req.user.id, 'admin.update', n.version);
  res.json({ ok: true, version: n.version });
});
export default r;
