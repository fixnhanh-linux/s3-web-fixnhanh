import { icon } from './icons.js';
import { api, btn, confirmDialog, el, toast } from './ui.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Khung báo bản mới cho quản trị viên. Bấm cập nhật thì app FixNhanh Máy Chủ tải và cài, trang tự mở lại khi xong. */
export function updateBox(first) {
  const box = el('div', { cls: 'panel stack', 'aria-live': 'polite' });
  const top = (title, ...k) => el('div', { cls: 'row between' }, el('h2', { cls: 'grow' }, title), k);
  const busy = (u) => u.asked || u.state?.state === 'lam';
  async function follow(from) {
    for (let i = 0; i < 400; i++) {
      await wait(3000);
      if (!box.isConnected) return;
      let u; try { u = await api('GET', '/admin/update'); } catch { box.replaceChildren(top('Đang cập nhật'), el('p', {}, 'Trang đang khởi động lại, tự mở lại sau ít phút.')); continue; }
      if (busy(u)) { draw(u); continue; }
      if (u.current !== from) { toast(`Đã cập nhật lên ${u.current}`); await wait(1200); location.reload(); return; }
      draw(u); return;
    }
    box.replaceChildren(top('Chưa thấy cập nhật xong'), el('p', {}, 'Xem app FixNhanh Máy Chủ trên máy chủ để biết đang dừng ở đâu.'));
  }
  const start = (u) => confirmDialog(`Cập nhật lên ${u.latest.version}?`, u.latest.web ? 'Trang ngắt khoảng một phút. Tài khoản, file và liên kết giữ nguyên.' : 'Chỉ thay app FixNhanh Máy Chủ, trang vẫn chạy.', 'Cập nhật', async () => {
    await api('POST', '/admin/update'); draw({ ...u, asked: true, state: null }); follow(u.current);
  });
  const hour = () => new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  /** Nhờ máy chủ hỏi GitHub ngay, không chờ lượt 30 phút. */
  async function ask(u) {
    const { id } = await api('POST', '/admin/machine', { job: 'moi' });
    box.replaceChildren(top(`Phiên bản ${u.current}`, el('span', { cls: 'tag' }, 'Đang kiểm tra')), el('p', {}, 'Máy chủ đang hỏi bản mới, thường xong trong khoảng nửa phút.'));
    for (let i = 0; i < 50; i++) {
      await wait(2000); if (!box.isConnected) return;
      const m = await api('GET', '/admin/machine').catch(() => null); if (m?.state?.id !== id || m.state.state === 'lam') continue;
      const v = await api('GET', '/admin/update').catch(() => u); draw(v, m.state.state === 'loi' ? [m.state.text, true] : [`${v.latest ? `Có bản ${v.latest.version}` : 'Đang ở bản mới nhất'}, kiểm tra lúc ${hour()}.`]); return;
    }
    draw(u, ['Máy chủ chưa trả lời. Có thể đang làm việc khác, hãy thử lại sau ít phút.', true]);
  }
  function draw(u, said) {
    const n = u.latest, off = 'Mở app FixNhanh Máy Chủ (bản 1.3 trở lên) trên máy chủ để cập nhật được từ đây.';
    if (busy(u)) return box.replaceChildren(top('Đang cập nhật'), el('p', {}, u.state?.text || 'Máy chủ đã nhận yêu cầu, đang chuẩn bị.'), el('p', { cls: 'mute small' }, 'Cứ để trang này mở, xong sẽ tự tải lại.'));
    if (!n) return box.replaceChildren(...[top(`Phiên bản ${u.current}`, el('span', { cls: `tag ${u.online ? 'on' : ''}` }, u.online ? 'Chưa có bản mới' : 'Chưa tự kiểm tra')),
      said && el('p', { cls: `note ${said[1] ? 'err' : ''}` }, said[0]), el('p', { cls: 'mute small' }, u.online ? 'Máy chủ tự kiểm tra 30 phút một lần. Có bản mới sẽ báo ở đây, ở chuông và về điện thoại nếu đã nối Telegram hoặc ntfy.' : off), u.canAsk && el('div', { cls: 'row' }, btn([icon('undo'), 'Kiểm tra bản mới'], () => ask(u)))].filter(Boolean));
    box.replaceChildren(...[top(`Có bản cập nhật ${n.version}`, btn([icon('up'), 'Cập nhật'], () => start(u), 'main', { disabled: !u.online })),
      u.state?.state === 'loi' && el('p', { cls: 'note err' }, `Lần trước chưa xong: ${u.state.text}`), n.notes.length > 0 && el('ul', { style: 'margin:0;padding-left:20px' }, n.notes.map((x) => el('li', {}, x))),
      el('p', { cls: 'mute small' }, u.online ? `Đang dùng bản ${u.current}.` : off)].filter(Boolean));
  }
  draw(first);
  if (busy(first)) follow(first.current);
  return box;
}
