import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router } from 'express';
import { requireAdmin } from './auth.js';
import { log } from './db.js';
import { alive, at, canAsk, read } from './update.js';
import { fail } from './util.js';

/* Xem máy và bấm vài việc từ xa. Web chỉ để lại tên việc trong danh sách dưới đây, app FixNhanh Máy Chủ tự biết phải làm gì;
   web không gửi được câu lệnh. Việc làm mất dữ liệu (khôi phục, xoá bản lưu, RAID) chỉ có trong app.
   may.json (app ghi: số liệu), viec (web ghi: việc cần làm), viec-xong.json (app ghi: tiến độ), kham.json (app ghi: kết quả khám). */
export const JOBS = { saoluu: 'Sao lưu ngay', khoidong: 'Khởi động lại trang', kham: 'Khám máy chủ', don: 'Dọn Docker', lich: 'Đổi lịch sao lưu', tunnel: 'Nối lại Tunnel', moi: 'Kiểm tra bản mới' };
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0), s = (v, max = 200) => String(v ?? '').slice(0, max), list = (v, max) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object').slice(0, max), age = (f) => { try { return Date.now() - fs.statSync(at(f)).mtimeMs; } catch { return Infinity; } };
export function machine() {
  const m = read('may.json'); if (!m) return null;
  return { at: Date.now() - age('may.json'), cpu: n(m.cpu), mem: [n(m.mem?.[0]), n(m.mem?.[1])], down: n(m.down), up: n(m.up), backup: n(m.backup), auto: !!m.auto, hour: /^\d\d:00$/.test(m.hour) ? m.hour : '03:00', keep: n(m.keep) || 7, twin: s(m.twin), online: m.net !== false,
    tunnel: m.tunnel && typeof m.tunnel === 'object' ? { state: s(m.tunnel.state, 20), links: n(m.tunnel.links), where: s(m.tunnel.where, 80), hosts: list(m.tunnel.hosts, 40).map((h) => ({ name: s(h.name), to: s(h.to), state: s(h.state), bad: !!h.bad })) } : null,
    days: list(m.days, 60).map((d) => ({ day: s(d.day, 10), up: n(d.up), down: n(d.down) })), gaps: list(m.gaps, 20).map((g) => ({ from: n(g.from), to: n(g.to), why: s(g.why) })), copies: list(m.copies, 60).map((c) => ({ at: n(c.at), size: n(c.size), where: s(c.where) })) };
}
// Sao lưu và khởi động lại thì app ngừng ghi số liệu tới khi xong. Có số liệu mới hơn mà việc vẫn ghi đang làm nghĩa là app đã bị tắt giữa chừng.
const dead = (job) => { const a = age('viec-xong.json'); return a > 6.5 * 3600000 || (['saoluu', 'khoidong', 'lich', 'tunnel'].includes(job) ? age('may.json') < a - 60000 : a > 25 * 60000); };
const state = () => { const x = read('viec-xong.json'); return x && Object.hasOwn(JOBS, x.job) && ['lam', 'xong', 'loi'].includes(x.state) && !(x.state === 'lam' && dead(x.job)) ? { id: s(x.id, 40), job: x.job, name: JOBS[x.job], state: x.state, text: s(x.text, 400), at: Date.now() - age('viec-xong.json') } : null; };
// App tắt giữa chừng thì việc nằm chờ mãi: quá 10 phút không ai nhận thì bỏ.
const waiting = () => { if (age('viec') > 10 * 60000) { fs.rmSync(at('viec'), { force: true }); return null; } const v = read('viec'); return v && Object.hasOwn(JOBS, v.job) ? { id: v.id, job: v.job, name: JOBS[v.job] } : null; };

const r = Router();
r.use('/admin/machine', requireAdmin);
r.get('/admin/machine', (_req, res) => { const k = read('kham.json'); res.json({ online: alive(), data: machine(), wait: waiting(), state: state(), check: k ? { at: Date.now() - age('kham.json'), list: list(k.list, 60).map((x) => ({ level: ['tot', 'luuy', 'loi'].includes(x.level) ? x.level : 'luuy', name: s(x.name), text: s(x.text, 400) })) } : null }); });
r.post('/admin/machine', (req, res) => {
  const { job, on, hour, keep } = req.body;
  if (typeof job !== 'string' || !Object.hasOwn(JOBS, job)) fail(400, 'Không có việc này.');
  if (!alive()) fail(409, 'App FixNhanh Máy Chủ trên máy chủ chưa chạy. Mở app đó rồi thử lại.');
  if (!machine()) fail(409, 'App FixNhanh Máy Chủ đang ở bản cũ. Cập nhật app lên bản 1.5 trước.');
  if (job === 'moi' && !canAsk()) fail(409, 'App FixNhanh Máy Chủ đang ở bản cũ, chưa nhận được việc này. Bấm Cập nhật trong app đó trước.');
  if (waiting() || state()?.state === 'lam') fail(409, 'Máy chủ đang làm việc khác. Chờ xong rồi bấm lại.');
  const v = { id: crypto.randomBytes(8).toString('hex'), job };
  if (job === 'lich') { if (typeof on !== 'boolean' || (on && (!/^([01]\d|2[0-3]):00$/.test(hour) || ![3, 5, 7, 14, 30].includes(keep)))) fail(400, 'Lịch không hợp lệ.'); Object.assign(v, on ? { on, hour, keep } : { on }); }
  fs.writeFileSync(at('viec.tam'), JSON.stringify(v)); fs.renameSync(at('viec.tam'), at('viec'));
  log(req, req.user.id, 'admin.machine', JOBS[job]); res.json({ ok: true, id: v.id });
});
export default r;
