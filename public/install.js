import { btn, dialog, el } from './ui.js';
import { icon } from './icons.js';
/* Cài trang thành app trên điện thoại và máy tính. */
let offer = null;
const watchers = new Set();
const redraw = () => { for (const f of watchers) f(); };
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; redraw(); });
addEventListener('appinstalled', () => { offer = null; redraw(); });
export const inApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || / FixNhanhApp\//.test(navigator.userAgent);
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function iosGuide() {
  const list = (...l) => el('ol', { cls: 'steps' }, l.map((s) => el('li', {}, s)));
  dialog('Cài app lên iPhone, iPad', [
    el('a', { cls: 'btn main', href: '/tai/iphone.mobileconfig', target: '_self' }, icon('phone'), 'Tải file cài'),
    list('Mở trang này bằng Safari rồi bấm nút trên, chọn “Cho phép”.', 'Mở ứng dụng Cài đặt, bấm “Đã tải về hồ sơ” ở gần đầu trang.', 'Bấm “Cài đặt”, nhập mật mã của máy.'),
    el('p', { cls: 'note' }, 'iPhone ghi “Chưa xác minh” vì file chưa mua chữ ký số. File này chỉ đặt biểu tượng của trang ra màn hình chính, không đổi cài đặt nào khác. Muốn gỡ, vào Cài đặt, Cài đặt chung, VPN & Quản lý thiết bị.'),
    el('h3', {}, 'Cách khác, không cần file'), list('Trong Safari, bấm nút Chia sẻ (ô vuông có mũi tên lên).', 'Chọn “Thêm vào MH chính”, rồi bấm Thêm.')]);
}
function guide() {
  if (ios()) return iosGuide();
  const steps = ['Mở trang này bằng Chrome hoặc Edge.', 'Mở menu ba chấm của trình duyệt.', 'Chọn “Cài đặt ứng dụng” hoặc “Thêm vào màn hình chính”.'];
  dialog('Cài app lên máy', [el('ol', { cls: 'steps' }, steps.map((s) => el('li', {}, s))), el('p', { cls: 'note' }, `Dùng iPhone: mở ${location.host} bằng Safari trên iPhone rồi bấm Cài app.`), !isSecureContext && el('p', { cls: 'note' }, 'Trang đang chạy không có HTTPS nên trình duyệt chỉ tạo được lối tắt, chưa cài được thành app đầy đủ.')]);
}
/** Nút cài đặt; tự ẩn khi đang chạy trong app. */
export function installBtn(cls = '') {
  const b = btn([icon('phone'), 'Cài app'], async () => { if (!offer) return guide(); const o = offer; offer = null; await o.prompt(); }, cls);
  const draw = () => { if (!b.isConnected && b.dataset.seen) return watchers.delete(draw); b.dataset.seen = '1'; b.hidden = inApp(); };
  watchers.add(draw);
  b.hidden = inApp();
  return b;
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('sw', e.message));
