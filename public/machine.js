import { icon } from './icons.js';
import { api, btn, confirmDialog, date, el, field, check, formDialog, options, size, toast } from './ui.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const speed = (b) => { b *= 8; return b >= 1e6 ? `${(b / 1e6).toFixed(1)} Mb/s` : `${Math.round(b / 1e3)} Kb/s`; };
const long = (s) => (s < 60 ? `${s} giây` : s < 3600 ? `${Math.round(s / 60)} phút` : `${Math.floor(s / 3600)} giờ ${Math.round((s % 3600) / 60)} phút`);
const LEVEL = { tot: ['on', 'Tốt'], luuy: ['', 'Lưu ý'], loi: ['bad', 'Lỗi'] };
/** Xem máy chủ và bấm việc từ xa. App FixNhanh Máy Chủ nhận việc trong khoảng nửa phút. */
export function machineBox(first) {
  const box = el('div', { cls: 'stack' });
  let asked = null, openCheck = false;
  const send = async (body) => { asked = (await api('POST', '/admin/machine', body)).id; draw(await api('GET', '/admin/machine')); };
  const sure = (title, text, label, body) => () => confirmDialog(title, text, label, () => send(body));
  const plan = (d) => formDialog('Tự sao lưu mỗi ngày', [check('Bật', 'on', d.auto, 'Trang dừng ít phút trong lúc sao lưu.'), field('Lúc', 'hour', { tag: 'select', options: options(Array.from({ length: 24 }, (_, i) => { const h = `${String(i).padStart(2, '0')}:00`; return [h, h]; }), d.hour) }),
    field('Giữ lại', 'keep', { tag: 'select', options: options([3, 5, 7, 14, 30].map((k) => [k, `${k} bản mới nhất`]), d.keep) })], 'Lưu lịch', (v) => send(v.on ? { job: 'lich', on: true, hour: v.hour, keep: Number(v.keep) } : { job: 'lich', on: false }));
  function draw(m) {
    const d = m.data, st = m.state, busy = m.wait || st?.state === 'lam', off = !m.online || busy;
    if (!d) return box.replaceChildren(el('div', { cls: 'panel stack' }, el('h2', {}, 'Điều khiển từ xa'), el('p', { cls: 'mute' }, 'Cần app FixNhanh Máy Chủ bản 1.5 trở lên đang chạy trên máy chủ. Có app rồi thì khoảng một phút sau số liệu sẽ hiện ở đây.')));
    const mine = st && (st.id === asked || Date.now() - st.at < 3600000), fact = (k, v) => [el('dt', {}, k), el('dd', {}, v)], up = d.days.reduce((a, x) => a + x.up, 0), down = d.days.reduce((a, x) => a + x.down, 0);
    const act = (ic, text, fn, cls = '') => btn([icon(ic), text], fn, cls, { disabled: off });
    box.replaceChildren(...[el('div', { cls: 'panel stack' }, el('div', { cls: 'row between' }, el('h2', {}, 'Điều khiển từ xa'), el('span', { cls: `tag ${m.online ? 'on' : 'bad'}` }, m.online ? 'App Máy Chủ đang chạy' : 'App Máy Chủ chưa chạy')),
      el('div', { 'aria-live': 'polite' }, m.wait ? el('p', { cls: 'note' }, `${m.wait.name}: đã gửi, máy chủ nhận trong khoảng nửa phút.`) : st?.state === 'lam' ? el('p', { cls: 'note' }, `${st.name}: đang làm. ${st.text}`) : mine ? el('p', { cls: `note ${st.state === 'loi' ? 'err' : ''}` }, `${st.name}, lúc ${date(st.at)}: ${st.text}`) : null),
      el('div', { cls: 'row' }, act('save', 'Sao lưu ngay', sure('Sao lưu ngay?', 'Trang tạm dừng trong lúc chép, nhiều dữ liệu thì lâu hơn. Bản lưu nằm trên máy chủ.', 'Sao lưu', { job: 'saoluu' }), 'main'), act('clock', 'Lịch sao lưu', () => plan(d)), act('shield', 'Khám máy chủ', () => { openCheck = true; return send({ job: 'kham' }); }), act('undo', 'Khởi động lại', sure('Khởi động lại trang?', 'Khách bị ngắt khoảng một phút.', 'Khởi động lại', { job: 'khoidong' })), act('trash', 'Dọn Docker', sure('Dọn Docker?', 'Xoá bản cũ và file tạm mỗi lần cập nhật để lại. Dữ liệu khách và bản sao lưu không bị đụng tới.', 'Dọn', { job: 'don' }))),
      el('p', { cls: 'mute small' }, 'Khôi phục, xoá bản lưu và tạo RAID chỉ làm được trong app, tại máy chủ.')),
    el('div', { cls: 'halves' }, el('div', { cls: 'panel stack' }, el('h2', {}, 'Máy Windows'), el('dl', { cls: 'facts' }, fact('Bộ xử lý', `${Math.round(d.cpu)}%`), fact('Bộ nhớ', `${size(d.mem[0] * 1048576)} / ${size(d.mem[1] * 1048576)}`), fact('Mạng tải xuống', speed(d.down)), fact('Mạng tải lên', speed(d.up)), fact('Chạy ổn định 30 ngày', up + down ? `${(Math.floor((up * 10000) / (up + down)) / 100).toLocaleString('vi-VN')}%` : 'Chưa có số liệu')), el('p', { cls: 'mute small' }, `Số liệu lúc ${date(d.at)}.`)),
      el('div', { cls: 'panel stack' }, el('h2', {}, 'Sao lưu'), el('dl', { cls: 'facts' }, fact('Gần nhất', d.backup ? date(d.backup) : 'Chưa có'), fact('Tự động', d.auto ? `${d.hour} mỗi ngày, giữ ${d.keep} bản` : 'Đang tắt'), fact('Chép sang ổ khác', d.twin || 'Chưa bật'), fact('Số bản đang có', String(d.copies.length))),
        d.copies.length > 0 && el('details', {}, el('summary', {}, 'Xem các bản'), el('ul', { style: 'margin:8px 0 0;padding-left:20px' }, d.copies.slice(0, 20).map((c) => el('li', { cls: 'break' }, `${date(c.at)}, ${size(c.size)}, ${c.where}`)))))),
    d.tunnel && el('div', { cls: 'panel stack' }, el('div', { cls: 'row between' }, el('h2', {}, 'Cloudflare Tunnel'), el('span', { cls: `tag ${d.tunnel.state === 'running' && d.tunnel.links ? 'on' : 'bad'}` }, d.tunnel.state !== 'running' ? 'Đang tắt' : d.tunnel.links ? `${d.tunnel.links} đường nối` : 'Chưa nối được')),
      el('ul', { cls: 'list', style: 'margin:0;padding:0;list-style:none' }, d.tunnel.hosts.map((h) => el('li', { style: 'padding:8px 0' }, el('span', { cls: `tag ${h.bad ? 'bad' : 'on'}` }, h.state), ' ', el('b', { cls: 'break' }, h.name), el('div', { cls: 'mute small break' }, h.to)))),
      el('div', { cls: 'row' }, act('undo', 'Nối lại', sure('Nối lại Tunnel?', 'Khách vào bằng tên miền bị ngắt vài giây. Trang này cũng tạm mất kết nối rồi tự hiện lại.', 'Nối lại', { job: 'tunnel' }))), el('p', { cls: 'mute small' }, 'Thêm hoặc bỏ tên miền: mở app Máy Chủ, mục Tunnel.')),
    m.check && el('details', { cls: 'panel', open: openCheck && 'open', ontoggle: (e) => { openCheck = e.target.open; } }, el('summary', {}, `Kết quả khám lúc ${date(m.check.at)}: ${m.check.list.filter((x) => x.level === 'loi').length} lỗi, ${m.check.list.filter((x) => x.level === 'luuy').length} lưu ý`), el('ul', { cls: 'list', style: 'margin:12px 0 0;padding:0;list-style:none' }, [...m.check.list].sort((a, b) => ['loi', 'luuy', 'tot'].indexOf(a.level) - ['loi', 'luuy', 'tot'].indexOf(b.level)).map((x) => el('li', { style: 'padding:8px 0' }, el('span', { cls: `tag ${LEVEL[x.level][0]}` }, LEVEL[x.level][1]), ' ', el('b', {}, x.name), el('div', { cls: 'mute small break' }, x.text))))),
    d.gaps.length > 0 && el('details', { cls: 'panel' }, el('summary', {}, `Những lần trang bị ngắt (${d.gaps.length})`), el('ul', { style: 'margin:12px 0 0;padding-left:20px' }, d.gaps.map((g) => el('li', {}, `${date(g.from * 1000)}: ${g.why}, ${g.to === 0 ? 'đang ngắt' : g.to === g.from ? 'không rõ bao lâu' : long(g.to - g.from)}`))))].filter(Boolean));
    if (st && st.id === asked && st.state !== 'lam') { asked = null; toast(`${st.name}: ${st.state === 'loi' ? 'chưa xong' : 'xong'}`, st.state === 'loi'); }
  }
  let last = JSON.stringify(first); draw(first);
  (async () => { for (let i = 1; await wait(3000), box.isConnected; i++) { if ((!asked && i % 3) || document.hidden || document.querySelector('dialog[open]')) continue; try { const m = await api('GET', '/admin/machine'), t = JSON.stringify(m); if (t !== last) { last = t; const det = [...box.querySelectorAll('details')].map((x) => x.open); draw(m); const now = box.querySelectorAll('details'); if (now.length === det.length) now.forEach((x, i) => { if (det[i]) x.open = true; }); } } catch { if (asked) box.querySelector('[aria-live]')?.replaceChildren(el('p', { cls: 'note' }, 'Trang đang tạm dừng để làm việc này. Tự hiện lại khi xong.')); } } })();
  return box;
}
