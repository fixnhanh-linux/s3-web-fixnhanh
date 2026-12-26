import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { db, setSetting, settings } from './db.js';
import { iam } from './minio.js';
import { notify } from './notify.js';
import { fail } from './util.js';

/* Báo cho quản trị viên: vào chuông trên web, và ra điện thoại qua Telegram hoặc ntfy.
   Mã bot nằm trong bảng settings (tg_*), không bao giờ trả về trình duyệt. */
export const EVENTS = { signup: 'Khách mới đăng ký', request: 'Khách xin nâng gói', report: 'Báo cáo vi phạm', virus: 'Chặn file có virus',
  disk: 'Ổ đĩa sắp đầy', backup: 'Sao lưu tự động bị lỗi', login: 'Quản trị viên đăng nhập từ địa chỉ mới', attack: 'Trang bị gửi dồn dập (DDoS)', update: 'Có bản cập nhật mới', server: 'Cảnh báo từ máy chủ' };
export const offEvents = () => (settings().push_off || '').split(',').filter(Boolean);
/** Tin đi qua máy chủ của bên khác nên che bớt email khách. */
export const maskEmail = (e) => e.replace(/^(.{1,2})[^@]*/, '$1***');

async function call(url, body, who) {
  let r, j;
  try { r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }); j = await r.json().catch(() => ({})); }
  catch { throw Object.assign(new Error(`Máy chủ không kết nối được tới ${who}. Mạng có thể đang chặn.`), { retry: 5 }); }
  if (r.ok) return j.result;
  const why = r.status === 401 || r.status === 404 ? 'mã bot không đúng hoặc đã bị thu hồi' : r.status === 403 ? 'bot đã bị chặn hoặc bị xoá khỏi nhóm' : r.status === 409 ? 'bot này đang được dùng ở nơi khác, hãy tạo bot mới' : `lỗi ${r.status}`;
  throw Object.assign(new Error(`${who}: ${why}.`), { retry: r.status === 429 ? Math.min(j.parameters?.retry_after || 30, 120) : r.status >= 500 ? 5 : 0 });
}
export const telegram = (method, body = {}, token = settings().tg_token) => call(`${config.telegramApi}/bot${token}/${method}`, body, 'Telegram');

export const channels = () => {
  const s = settings(), out = [];
  if (s.tg_token && s.tg_chat) out.push({ name: 'Telegram', send: (text) => telegram('sendMessage', { chat_id: s.tg_chat, text, link_preview_options: { is_disabled: true } }) });
  if (s.ntfy_topic) out.push({ name: 'ntfy', send: (text) => call(config.ntfyUrl, { topic: s.ntfy_topic, title: s.site_name, message: text, click: `${config.appUrl}/admin` }, 'ntfy') });
  return out;
};
export let lastError = null;
const clearError = () => { lastError = null; };
async function deliver(c, text) {
  for (let n = 1; ; n++) {
    try { await c.send(text); if (lastError?.name === c.name) clearError(); return; } catch (e) {
      if (!e.retry || n >= 3) { lastError = { name: c.name, message: e.message, at: Date.now() }; console.error('push', e.message); throw e; }
      await new Promise((r) => setTimeout(r, e.retry * 1000));
    }
  }
}
/** Gửi ngay một tin tới mọi kênh, báo lỗi đầu tiên gặp phải. */
export async function sendNow(text) {
  const list = channels();
  if (!list.length) fail(400, 'Chưa nối kênh nào.');
  for (const c of list) await c.send(text).then(() => { if (lastError?.name === c.name) clearError(); }, (e) => fail(400, e.message));
}

let queue = [], extra = 0, timer = null;
/** Gom các tin đến gần nhau thành một, để lúc có nhiều việc điện thoại không reo liên tục. */
function push(text) {
  if (!channels().length) return;
  if (queue.length < 10) queue.push(text); else extra++;
  timer ??= setTimeout(async () => {
    const all = queue.join('\n\n').slice(0, 3500) + (extra ? `\n\nvà ${extra} tin khác.` : '');
    queue = []; extra = 0;
    await Promise.allSettled(channels().map((c) => deliver(c, all)));
    timer = null;
    if (queue.length) push(queue.pop());
  }, 2000);
  timer.unref();
}
export function alertAdmins(kind, title, body, link, { bell = true, except = null } = {}) {
  if (bell) for (const a of db.all("SELECT id FROM users WHERE role='admin' AND status='active' AND id IS NOT ?", except)) notify(a.id, title, body, link);
  if (!offEvents().includes(kind)) push(`${title}\n${String(body).slice(0, 300)}\n${config.appUrl}${link}`);
}

/* ---- Ổ đĩa ---- */
const LEVELS = [95, 90, 80];
export async function checkDisk(read = iam.info) {
  const d = (await read()).servers?.flatMap((s) => s.drives || []) || [];
  const sum = (k) => d.reduce((n, x) => n + (x[k] || 0), 0), total = sum('totalspace');
  if (!total) return;
  const pct = 100 - (sum('availspace') / total) * 100, old = Number(settings().disk_level) || 0;
  const level = LEVELS.find((l) => pct >= l) || 0;
  // Chỉ hạ mức khi đã giảm hẳn 3%, để dao động quanh ngưỡng không báo đi báo lại.
  if (level > old) alertAdmins('disk', `Ổ đĩa đã dùng ${Math.floor(pct)}%`, level >= 95 ? 'Sắp hết chỗ, khách sẽ không tải lên được. Cần xử lý ngay.' : 'Hãy xoá bớt hoặc thêm dung lượng.', '/admin/system');
  if (level > old || pct < old - 3) setSetting('disk_level', level);
}

/** Báo ngay và chờ gửi xong, cho các lệnh chạy một lần rồi thoát. Trả về false nếu có kênh không gửi được. */
export async function sendAll(kind, title, body, link) {
  for (const a of db.all("SELECT id FROM users WHERE role='admin' AND status='active'")) notify(a.id, title, body, link);
  if (offEvents().includes(kind)) return true;
  return (await Promise.allSettled(channels().map((c) => deliver(c, `${title}\n${body}`)))).every((r) => r.status === 'fulfilled');
}

/* Lệnh `fixnhanh auto-run` trên máy chủ gọi file này khi sao lưu lỗi: node server/alert.js backup "lý do" */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , kind, why = ''] = process.argv;
  if (kind !== 'backup') process.exit(2);
  process.exit(await sendAll('backup', 'Sao lưu tự động bị lỗi', why.slice(0, 300) || 'Xem: journalctl -u fixnhanh-backup', '/admin/system') ? 0 : 1);
}
