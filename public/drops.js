import { btn, check, confirmDialog, copy, api, date, dialog, el, empty, field, form, meter, num, options, right, save, secret, size, stat, table, toast, tr } from './ui.js';
import { icon } from './icons.js';
import { enqueue } from './files.js';
import { state } from './app.js';

/* ================= Gửi file nhanh ================= */
const HOURS = [[1, '1 giờ'], [24, '1 ngày'], [72, '3 ngày'], [168, '7 ngày'], [336, '14 ngày'], [720, '30 ngày']];
const mine = {
  all() { try { return JSON.parse(localStorage.drops || '[]').filter((d) => d.expiresAt > Date.now()); } catch { return []; } },
  save(l) { localStorage.drops = JSON.stringify(l.slice(0, 50)); },
};
const extOf = (n) => (/\.([a-z0-9]{1,5})$/i.exec(n)?.[1] || 'file').toLowerCase();
const summary = (names) => `${names[0]}${names.length > 1 ? ` và ${names.length - 1} file khác` : ''}`;

/** Theo dõi việc quét tới khi xong hoặc người dùng rời trang. */
function scanStatus(token) {
  const n = el('p', { cls: 'mute', role: 'status' }, 'Đang quét virus. Người nhận tải được ngay khi quét xong.');
  const poll = async () => {
    const s = await api('GET', `/public/drops/${token}/scan`).catch(() => null);
    if (s && !s.waiting) {
      if (s.bad) { n.className = 'note err'; n.textContent = s.bad === s.total ? 'File bị chặn vì có dấu hiệu virus hoặc không quét hết được. Người nhận không tải được.' : `${s.bad} trong ${s.total} file bị chặn vì có dấu hiệu virus hoặc không quét hết được. Các file còn lại vẫn tải được.`; } else n.textContent = 'Đã quét virus, không phát hiện gì.';
      return;
    }
    if (n.isConnected) setTimeout(poll, 2500);
  };
  setTimeout(poll, 800);
  return n;
}
export async function sendTool() {
  const { drops: c } = state.cfg;
  const user = state.me.user;
  if (c.mode === 'off') return [el('h1', {}, 'Gửi file'), empty('Công cụ đang tắt', 'Quản trị viên đã tạm tắt công cụ gửi file.')];
  if (c.mode === 'users' && !user) return [el('h1', {}, 'Gửi file'), empty('Cần đăng nhập', 'Đăng nhập để gửi file và lấy liên kết.', el('a', { cls: 'btn main', href: '/login' }, 'Đăng nhập'))];
  let files = [];
  const out = el('div', { cls: 'stack', hidden: true });
  const list = el('ul', { cls: 'picked' });
  const pick = el('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { add(e.target.files); e.target.value = ''; } });
  const zone = el('button', { type: 'button', cls: 'zone big', onclick: () => pick.click() }, icon('up'), el('b', {}, 'Thả file vào đây hoặc bấm để chọn'), el('span', { cls: 'mute small' }, `Tối đa ${size(c.maxBytes)} và 50 file mỗi lần`));
  const over = (on) => (e) => { e.preventDefault(); zone.classList.toggle('drag', on); };
  zone.addEventListener('dragover', over(true)); zone.addEventListener('dragleave', over(false));
  zone.addEventListener('drop', (e) => { over(false)(e); add([...e.dataTransfer.files].filter((f) => f.size || f.type)); });
  const hours = HOURS.filter(([h]) => h <= c.maxDays * 24);
  if (!hours.some(([h]) => h === c.maxDays * 24)) hours.push([c.maxDays * 24, `${c.maxDays} ngày`]);
  const f = form([el('div', { cls: 'cols' }, field('Giữ trong', 'hours', { tag: 'select', options: options(hours, hours.some(([h]) => h === 72) ? 72 : hours.at(-1)[0]) }), field('Mật khẩu', 'password', { type: 'text', autocomplete: 'off', minlength: 4, placeholder: 'Không bắt buộc' }), field('Số lượt tải tối đa', 'maxDownloads', { type: 'number', min: 1, placeholder: 'Không giới hạn' })),
    field('Lời nhắn', 'note', { maxlength: 500, placeholder: 'Không bắt buộc' })], 'Tải lên và lấy liên kết', send);
  f.hidden = true;
  function add(more) {
    files.push(...more);
    if (files.length > 50) { files = files.slice(0, 50); toast('Mỗi lần gửi tối đa 50 file.', true); }
    draw();
  }
  function draw() {
    const total = files.reduce((n, x) => n + x.size, 0), too = total > c.maxBytes;
    f.hidden = !files.length;
    f.querySelector('button').disabled = too;
    list.replaceChildren(...files.map((x, i) => el('li', {}, el('span', { cls: 'ico' }, extOf(x.name)), el('span', { cls: 'grow break' }, x.name), el('span', { cls: 'mute small num' }, size(x.size)), btn('Bỏ', () => { files.splice(i, 1); draw(); }, 'ghost sm', { 'aria-label': `Bỏ ${x.name}` }))),
      ...(files.length ? [el('li', { cls: too ? 'big' : '' }, el('b', { cls: 'grow' }, `${files.length} file, ${size(total)}`), too && el('span', {}, `Vượt giới hạn ${size(c.maxBytes)}`))] : []));
  }
  async function send(v) {
    const batch = files;
    const d = await api('POST', '/public/drops', { files: batch.map((x) => ({ name: x.name, size: x.size })), hours: +v.hours, password: v.password || undefined, maxDownloads: +v.maxDownloads || 0, note: v.note });
    files = []; draw(); zone.hidden = true;
    let left = batch.length, good = 0;
    const wait = el('p', { cls: 'mute' }, `Đang tải lên ${left} file. Đừng đóng trang này.`), bar = el('div', { cls: 'meter' }, el('i', { style: 'width:0' }));
    out.hidden = false; out.replaceChildren(el('h2', {}, 'Đang chuẩn bị liên kết'), wait, bar);
    const sent = new Map(), total = batch.reduce((n, x) => n + x.size, 0) || 1;
    const restart = btn('Gửi file khác', () => { out.hidden = true; zone.hidden = false; f.reset(); }, '');
    enqueue(batch.map((file, i) => ({ file, path: file.name, base: '/public/drop-uploads', quiet: true, begin: (x) => api('POST', `/public/drop-uploads/${d.files[i]}/begin`, { type: x.type }),
      progress: (n) => { sent.set(i, n); let s = 0; for (const x of sent.values()) s += x; bar.firstChild.style.width = `${(s / total) * 100}%`; },
      after: (ok) => {
        if (ok) good++;
        if (--left) { wait.textContent = `Đang tải lên, còn ${left} file. Đừng đóng trang này.`; return; }
        if (!good) { out.replaceChildren(el('h2', {}, 'Chưa gửi được'), el('p', { cls: 'note err' }, 'Không file nào tải lên thành công. Hãy kiểm tra mạng rồi thử lại.'), el('div', {}, restart)); return; }
        if (!user) mine.save([{ token: d.token, manage: d.manage, url: d.url, names: batch.map((x) => x.name), expiresAt: d.expiresAt }, ...mine.all()]);
        out.replaceChildren(el('h2', {}, 'Liên kết đã sẵn sàng'), ...(good < batch.length ? [el('p', { cls: 'note err' }, `${batch.length - good} file không tải lên được và không có trong liên kết.`)] : []), secret('Gửi liên kết này cho người nhận', d.url), ...(c.scan ? [scanStatus(d.token)] : []),
          el('div', { cls: 'row', style: 'gap:18px' }, el('img', { cls: 'qr', src: d.qr, alt: 'Mã QR của liên kết', width: 170, height: 170 }), el('div', { cls: 'stack grow' }, el('p', { cls: 'mute' }, `Hết hạn ${date(d.expiresAt)}. ${state.cfg.drops.keep ? 'Sau đó liên kết hết hiệu lực, quản trị viên có thể còn giữ một bản.' : 'Sau đó file tự xoá.'}`), v.password && el('p', { cls: 'mute' }, 'Nhớ gửi mật khẩu cho người nhận qua kênh khác.'), el('div', {}, restart))));
        history();
      } })), { compress: false });
  }
  const past = el('div', { cls: 'stack' });
  async function history() {
    const l = user ? await api('GET', '/drops') : mine.all();
    past.replaceChildren(...(l.length ? [el('h2', {}, 'Liên kết bạn đã tạo'), table(['File', ...(user ? ['Lượt tải>'] : []), 'Hết hạn', '>'], l.map((d) => tr(el('td', { cls: 'name' }, el('a', { cls: 'lnk', href: `/g/${d.token}` }, summary(d.names)), d.hasPassword && el('div', {}, el('span', { cls: 'tag' }, 'Có mật khẩu')), d.bad > 0 && el('div', {}, el('span', { cls: 'tag bad' }, `${d.bad} file bị chặn`))),
      ...(user ? [right(d.downloads, d.maxDownloads ? ` / ${d.maxDownloads}` : '')] : []), date(d.expiresAt), el('td', { cls: 'r' }, el('div', { cls: 'row', style: 'justify-content:flex-end' }, btn('Sao chép', () => copy(d.url), 'sm'),
        btn('Xoá', () => confirmDialog('Xoá liên kết này?', 'File bị xoá ngay và liên kết ngừng hoạt động.', 'Xoá', async () => { await api('DELETE', `/public/drops/${d.token}`, { manage: d.manage }); if (!user) mine.save(mine.all().filter((x) => x.token !== d.token)); toast('Đã xoá'); await history(); }), 'sm bad')))))),
      !user && el('p', { cls: 'mute small' }, 'Danh sách này chỉ lưu trên trình duyệt của bạn.')].filter(Boolean) : []));
  }
  await history();
  return [el('div', {}, el('h1', {}, 'Gửi file'), el('p', { cls: 'mute' }, `Tải file lên, nhận liên kết để gửi cho bất kỳ ai.${user ? ' Không tính vào dung lượng kho của bạn.' : ' Không cần tài khoản.'}`)), el('div', { cls: 'panel stack' }, zone, pick, list, f, out), el('ul', { cls: 'hints' }, [['clock', c.keep ? `Liên kết hết hạn sau tối đa ${c.maxDays} ngày, quản trị viên có thể giữ một bản` : `Tự xoá sau tối đa ${c.maxDays} ngày`], ['lock', 'Đặt được mật khẩu và số lượt tải'], c.scan && ['shield', 'Quét virus trước khi cho tải']].filter(Boolean).map(([i, t]) => el('li', {}, icon(i), t))),
    state.cfg.terms && !user && el('p', { cls: 'mute small' }, 'Khi gửi file, bạn đồng ý với ', el('a', { href: '/dieu-khoan' }, 'điều khoản sử dụng'), '.'), past];
}

export async function getTool(token, frame, card, report) {
  const p = `/public/drops/${token}`;
  let password, d;
  const get = async (body) => { save((await api('POST', `${p}/download`, { ...body, password })).url); };
  const ready = (f) => f.scan !== 'wait' && f.scan !== 'bad';
  const look2 = async () => (password ? api('POST', `${p}/open`, { password }) : api('GET', p));
  const at = location.pathname;
  const watch = () => setTimeout(async () => {
    if (location.pathname !== at) return;
    const n = await look2().catch(() => null);
    if (location.pathname !== at) return;
    // Chỉ vẽ lại khi có thay đổi, để không ngắt người đang thao tác.
    if (n && n.files.some((f, i) => f.scan !== d.files[i]?.scan)) { d = n; show(); } else watch();
  }, 4000);
  const show = () => {
    const waiting = d.files.filter((f) => f.scan === 'wait').length, bad = d.files.filter((f) => f.scan === 'bad').length, good = d.files.filter(ready);
    if (waiting) watch();
    const pics = d.files.filter((f) => f.thumb);
    const look = (i) => dialog(pics[i].name, (close) => { const step = (n) => { close(); look((i + n + pics.length) % pics.length); };
      return [el('img', { cls: 'preview', src: pics[i].thumb, alt: pics[i].name }), el('div', { cls: 'row between' }, btn('Ảnh trước', () => step(-1)), btn('Tải xuống', () => get({ file: pics[i].id }), 'main'), btn('Ảnh sau', () => step(1)))]; }, { wide: true });
    const total = d.files.reduce((n, f) => n + f.size, 0);
    const one = d.files.length === 1 && d.files[0], from = d.owner ? `Gửi bởi ${d.owner}` : 'Người gửi không đăng nhập', until = `Hết hạn ${date(d.expiresAt)}${d.left ? `, còn ${d.left} lượt tải` : ''}`;
    const note = d.note && el('blockquote', { cls: 'break' }, d.note);
    // Một file thì hiện gọn trong một khung, người nhận chỉ cần bấm một nút.
    if (one) return card(one.thumb ? one.name : ['file', one.name], one.thumb && el('button', { type: 'button', cls: 'look', 'aria-label': `Xem ${one.name}`, onclick: () => look(0) }, el('img', { src: one.thumb, alt: '', onerror: (e) => e.target.parentNode.remove() })), note,
      el('ul', { cls: 'about' }, [['disk', size(one.size)], ['user', from], ['clock', until], one.scan === 'clean' && ['shield', 'Đã quét virus']].filter(Boolean).map(([i, t]) => el('li', {}, icon(i), el('span', { cls: 'break' }, t)))),
      waiting > 0 && el('p', { cls: 'note', role: 'status' }, 'Đang quét virus. Trang tự cập nhật khi xong.'), bad > 0 && el('p', { cls: 'note err' }, 'File bị chặn vì có dấu hiệu virus hoặc không quét hết được.'),
      good.length > 0 && btn([icon('save'), 'Tải xuống'], () => get({ file: one.id }), 'main'), good.length > 0 && el('p', { cls: 'mute small' }, 'Chỉ mở file khi bạn biết người gửi là ai.'), el('div', { cls: 'row between' }, report, state.cfg.drops.mode !== 'off' && el('a', { href: '/gui' }, 'Gửi file của bạn')));
    frame([el('div', { cls: 'panel stack got' }, el('div', { cls: 'row between' }, el('span', { cls: 'spot hide-s' }, icon('folder')), el('div', { cls: 'grow' }, el('h1', { cls: 'break' }, `${d.files.length} file gửi cho bạn`),
      el('p', { cls: 'mute' }, `${size(total)}${d.owner ? `, gửi bởi ${d.owner}` : ', người gửi không đăng nhập'}. Hết hạn ${date(d.expiresAt)}${d.left ? `, còn ${d.left} lượt tải` : ''}.`)),
      good.length > 0 && !waiting && btn([icon('save'), bad ? 'Tải các file an toàn (ZIP)' : 'Tải tất cả (ZIP)'], () => get({ zip: true }), 'main')), note),
    waiting > 0 && el('p', { cls: 'note', role: 'status' }, `Đang quét virus, còn ${waiting} file. Trang tự cập nhật khi xong.`),
    bad > 0 && el('p', { cls: 'note err' }, `${bad} file bị chặn vì có dấu hiệu virus hoặc không quét hết được.`),
    (d.files.some((f) => f.scan === 'clean') || !d.owner) && el('p', { cls: 'mute small' }, `${!waiting && good.length && good.every((f) => f.scan === 'clean') ? 'Đã quét virus. ' : ''}Chỉ mở file khi bạn biết người gửi là ai.`),
    el('div', { cls: 'fg' }, d.files.map((f) => el('div', { cls: 'fc' }, el('button', { type: 'button', cls: 'th', disabled: !ready(f), 'aria-label': `${f.thumb ? 'Xem' : 'Tải'} ${f.name}`, onclick: () => (f.thumb ? look(pics.indexOf(f)) : get({ file: f.id }).catch((e) => toast(e.message, true))) }, f.thumb ? el('img', { src: f.thumb, alt: '', loading: 'lazy', onerror: (e) => e.target.replaceWith(extOf(f.name)) }) : extOf(f.name)),
      el('div', { cls: 'in' }, el('div', { cls: 'grow' }, el('span', { cls: 'lnk', title: f.name }, f.name), el('div', { cls: 'mute small num' }, size(f.size))), ready(f) ? btn('Tải', () => get({ file: f.id }), 'sm') : el('span', { cls: `tag ${f.scan === 'bad' ? 'bad' : ''}` }, f.scan === 'bad' ? 'Bị chặn' : 'Đang quét'))))),
    el('div', {}, report)]);
  };
  try { d = await api('GET', p); } catch (e) { return card(['link', 'Không mở được liên kết'], el('p', {}, e.message), state.cfg.drops.mode !== 'off' && el('div', {}, el('a', { cls: 'btn', href: '/gui' }, icon('up'), 'Gửi file của bạn'))); }
  if (!d.needPassword) return show();
  card(['lock', 'File có mật khẩu'], el('p', { cls: 'mute' }, 'Người gửi đã đặt mật khẩu. Hãy hỏi họ nếu bạn chưa có.'), form(field('Mật khẩu', 'password', { type: 'password', required: true, autocomplete: 'off', autofocus: true }), 'Mở', async (v) => { d = await api('POST', `${p}/open`, v); password = v.password; show(); }));
}

/* ================= Quản trị ================= */
export async function adminDrops(params, { search, pick, again }) {
  const d = await api('GET', `/admin/drops?${params}`);
  const sel = new Set(), boxes = [], bar = el('div', { cls: 'row' });
  const remove = (ids, text) => confirmDialog(text, 'File bị xoá vĩnh viễn và liên kết ngừng hoạt động ngay.', 'Xoá', async () => { const r = await api('POST', '/admin/drops/remove', { ids }); await again(`Đã xoá ${r.done} lượt gửi`); });
  const draw = () => bar.replaceChildren(...(sel.size ? [el('b', {}, `Đã chọn ${sel.size}`), btn('Xoá đã chọn', () => remove([...sel], `Xoá ${sel.size} lượt gửi?`), 'sm bad')] : [el('span', { cls: 'mute small' }, 'Tích chọn để xoá nhiều lượt cùng lúc.')]));
  const box = (x) => { const b = el('input', { type: 'checkbox', 'aria-label': `Chọn ${x.token}`, onchange: (e) => { e.target.checked ? sel.add(x.id) : sel.delete(x.id); draw(); } }); boxes.push([b, x.id]); return b; };
  const all = el('input', { type: 'checkbox', 'aria-label': 'Chọn tất cả', onchange: (e) => { for (const [b, id] of boxes) { b.checked = e.target.checked; e.target.checked ? sel.add(id) : sel.delete(id); } draw(); } });
  const files = async (x) => {
    const { files: l } = await api('GET', `/admin/drops/${x.id}`);
    const rescan = (f) => btn('Quét lại', async () => { await api('POST', `/admin/drops/${x.id}/scan`, { file: f.id }); await again('Đã đưa vào hàng chờ quét'); }, 'sm');
    const act = (f) => {
      if (!f.done) return el('span', { cls: 'tag' }, 'Đang tải lên');
      if (f.scan === 'wait') return el('span', { cls: 'tag' }, 'Đang quét');
      if (f.scan === 'bad') return [d.scan.on && rescan(f), btn('Cho phép tải', () => confirmDialog('Cho phép tải file này?', `${f.name}: ${f.virus}. Chỉ làm vậy khi bạn chắc chắn ClamAV báo nhầm.`, 'Cho phép tải', async () => { await api('POST', `/admin/drops/${x.id}/scan`, { file: f.id, allow: true }); await again('Đã cho phép tải'); }), 'sm')];
      return [d.scan.on && rescan(f), btn('Mở', async () => { const w = open('', '_blank'); try { w.opener = null; w.location = (await api('POST', `/admin/drops/${x.id}/open`, { file: f.id })).url; } catch (e) { w?.close(); throw e; } }, 'sm')];
    };
    dialog('File trong lượt gửi', [x.note && el('p', { cls: 'note break' }, x.note), table(['Tên', 'Dung lượng>', '>'], l.map((f) => tr(el('td', { cls: 'name' }, f.name, f.scan === 'bad' && el('div', {}, el('span', { cls: 'tag bad' }, f.virus)), f.scan === 'clean' && el('div', { cls: 'mute small' }, 'Đã quét, sạch')), right(size(f.size)), el('td', { cls: 'r' }, el('div', { cls: 'row', style: 'justify-content:flex-end' }, act(f)))))), el('p', { cls: 'mute small' }, 'Mỗi lần mở file đều được ghi vào nhật ký.')], { wide: true });
  };
  const block = (x) => (x.blocked ? btn('Bỏ chặn', async () => { await api('POST', `/admin/drops/${x.id}/block`, { on: false }); await again('Đã bỏ chặn'); }, 'sm')
    : btn('Chặn IP', () => confirmDialog(`Chặn ${x.ip} gửi file?`, 'Người dùng chung mạng này cũng không gửi nhanh được. Các liên kết đã tạo vẫn còn.', 'Chặn', async () => { await api('POST', `/admin/drops/${x.id}/block`, { on: true }); await again('Đã chặn'); }), 'sm'));
  draw();
  const cfg = el('details', { cls: 'panel' }, el('summary', {}, 'Giới hạn và đối tượng được gửi'), form([el('div', { cls: 'cols' }, field('Ai được gửi', 'mode', { tag: 'select', options: options([['all', 'Mọi người, không cần tài khoản'], ['users', 'Chỉ người đã đăng nhập'], ['off', 'Tắt công cụ']], d.mode) }),
    field('Tối đa mỗi lần gửi (MB)', 'maxMb', { type: 'number', min: 1, required: true, value: Math.round(d.maxBytes / 1048576) }), field('Dung lượng cả kho (GB)', 'totalGb', { type: 'number', min: 1, required: true, value: Math.round(d.totalBytes / 1024 ** 3) }),
    field('Giữ file lâu nhất (ngày)', 'days', { type: 'number', min: 1, max: 30, required: true, value: d.maxDays }), field('Số lần gửi mỗi ngày, mỗi người', 'perDay', { type: 'number', min: 1, required: true, value: d.perDay })), d.scan.available && check('Quét virus trước khi cho tải', 'scan', d.scan.on, 'Áp dụng cho Gửi file và Nhận file. Mỗi file tối đa 2.000 MB. Tắt thì file mới không được kiểm tra.')], 'Lưu giới hạn', async (v) => {
      await api('PUT', '/admin/drops/settings', { mode: v.mode, maxMb: +v.maxMb, totalGb: +v.totalGb, days: +v.days, perDay: +v.perDay, ...(d.scan.available ? { scan: !!v.scan } : {}) }); await again('Đã lưu', true); }));
  const age = d.scan.info?.built ? Math.floor((Date.now() - d.scan.info.built) / 864e5) : null;
  const guardNote = !d.scan.available ? el('p', { cls: 'note' }, 'Chưa bật quét virus. Xem mục Quét virus trong README để bật.')
    : !d.scan.on ? el('p', { cls: 'note' }, 'Quét virus đang tắt. File gửi lên tải được ngay mà không kiểm tra.')
      : !d.scan.info ? el('p', { cls: 'note err' }, `ClamAV chưa sẵn sàng.${d.waiting ? ` ${d.waiting} file đang chờ.` : ''} File mới sẽ chờ tới khi quét được. Lúc vừa khởi động có thể mất vài phút.`)
        : age > 7 ? el('p', { cls: 'note err' }, `Mẫu virus đã cũ ${age} ngày. Kiểm tra kết nối mạng của máy chủ.`)
          : el('p', { cls: 'mute small' }, `Đang quét virus bằng ClamAV ${d.scan.info.version}, mẫu ngày ${date(d.scan.info.built)}.`);
  return [guardNote, el('div', { cls: 'stats' }, stat('Lượt gửi đang giữ', num(d.count), 'up'), stat('Trong 24 giờ qua', num(d.today), 'clock'), stat('Đã dùng', `${size(d.used)} / ${size(d.totalBytes)}`, 'disk'), ...(d.scan.available ? [stat('File bị chặn', num(d.bad), 'shield'), stat('Đang chờ quét', num(d.waiting), 'clock')] : [])), meter(d.used, d.totalBytes), cfg,
    el('div', { cls: 'row' }, el('div', { cls: 'grow', style: 'min-width:220px' }, search(params, 'Tìm theo tên file, mã, email hoặc IP')), d.scan.available && pick(params, 'scan', 'Kết quả quét', [['', 'Mọi file'], ['bad', 'Bị chặn'], ['wait', 'Đang chờ quét']]), pick(params, 'sort', 'Sắp xếp', [['', 'Mới nhất'], ['size', 'Lớn nhất'], ['downloads', 'Tải nhiều nhất']])), bar,
    d.list.length ? table([el('th', { style: 'width:40px' }, all), 'File', 'Người gửi', 'Dung lượng>', 'Lượt tải>', 'Hết hạn', '>'], d.list.map((x) => tr(box(x),
      el('td', { cls: 'name' }, el('button', { type: 'button', cls: 'lnk', onclick: () => files(x).catch((e) => toast(e.message, true)) }, x.first ? summary([x.first, ...Array(Math.max(0, x.files - 1))]) : 'Trống'), el('div', { cls: 'row' }, x.has_pass > 0 && el('span', { cls: 'tag' }, 'Có mật khẩu'), x.bad > 0 && el('span', { cls: 'tag bad' }, `${x.bad} file bị chặn`), x.waiting > 0 && el('span', { cls: 'tag' }, 'Đang quét'), x.ready < x.files && el('span', { cls: 'tag' }, 'Đang tải lên'))),
      el('td', { cls: 'name' }, x.email ? el('a', { cls: 'lnk', href: `/admin/user/${x.user_id}` }, x.email) : 'Khách', el('div', { cls: 'small mute' }, x.ip), x.blocked && el('span', { cls: 'tag bad' }, 'Đã chặn')),
      right(size(x.bytes)), right(x.downloads, x.max_downloads ? ` / ${x.max_downloads}` : ''), el('td', { cls: 'num' }, date(x.expires_at)),
      el('td', { cls: 'r' }, el('div', { cls: 'row', style: 'justify-content:flex-end' }, btn('Sao chép', () => copy(x.url), 'sm'), block(x), btn('Xoá', () => remove([x.id], 'Xoá lượt gửi này?'), 'sm bad'))))))
      : empty('Chưa có lượt gửi nào', 'File gửi nhanh của mọi người sẽ hiện ở đây.')];
}
