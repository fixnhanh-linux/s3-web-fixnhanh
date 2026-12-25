import { icon } from './icons.js';
import { api, btn, confirmDialog, copy, date, dialog, el, empty, field, form, formDialog, lead, meter, num, options, right, secret, size, stat, table, toast, tr } from './ui.js';
import { go, state, refreshMe, ICON, PAGES } from './app.js';
import { TIMES, enqueue } from './files.js';

const q = encodeURIComponent;
const base = (k) => k.replace(/\/$/, '').split('/').pop();
const parent = (k) => k.replace(/[^/]+\/?$/, '');
export const fileHref = (f) => (f.key.endsWith('/') ? `/b/${f.bucket}?p=${q(f.key)}` : `/b/${f.bucket}?${parent(f.key) ? `p=${q(parent(f.key))}&` : ''}f=${q(f.key)}`);

/* ================= Tìm nhanh (Ctrl+K) ================= */
export function palette() {
  if (!state.me?.user || document.querySelector('.pal')) return;
  let hits = [], cur = 0, timer, seq = 0;
  const list = el('div', { cls: 'pal-list', role: 'listbox', id: 'pal-list' });
  const input = el('input', { type: 'search', placeholder: 'Tìm file ở mọi bucket hoặc mở trang', 'aria-label': 'Tìm nhanh', 'aria-controls': 'pal-list', autofocus: true });
  const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  let close;
  const open = (h) => { close(); go(h.href); };
  const draw = () => {
    cur = Math.max(0, Math.min(cur, hits.length - 1));
    list.replaceChildren(...hits.map((h, i) => el('button', { type: 'button', role: 'option', 'aria-selected': String(i === cur), cls: i === cur ? 'on' : '', onclick: () => open(h) }, el('span', {}, icon(h.ic || (h.href.startsWith('/b/') ? 'file' : 'list')), el('span', { cls: 'break' }, h.text)), el('span', { cls: 'mute small' }, h.note))));
    if (!hits.length) list.append(el('p', { cls: 'mute', style: 'padding:12px 16px' }, 'Không tìm thấy gì.'));
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const pages = (v) => PAGES().filter(([, t]) => plain(t).includes(plain(v))).map(([href, text]) => ({ href, text, note: 'Trang', ic: ICON[href] || (href.endsWith('/activity') ? 'clock' : ICON[href.replace('/admin', '')]) }));
  input.addEventListener('input', () => {
    const v = input.value.trim(), my = ++seq;
    hits = pages(v); cur = 0; draw(); clearTimeout(timer);
    if (v.length >= 2) timer = setTimeout(async () => {
      try { const r = await api('GET', `/search?q=${q(v)}`); if (my === seq) { hits = [...pages(v), ...r.map((f) => ({ href: fileHref(f), text: base(f.key), note: `${f.bucket}/${parent(f.key)}` }))]; draw(); } } catch (e) { toast(e.message, true); }
    }, 250);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cur += e.key === 'ArrowDown' ? 1 : -1; draw(); }
    if (e.key === 'Enter' && hits[cur]) { e.preventDefault(); open(hits[cur]); }
  });
  close = dialog('Tìm nhanh', el('div', { cls: 'pal stack' }, input, list));
  hits = pages(''); draw(); input.focus();
}
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); } });

/* ================= Thông báo ================= */
export async function notifications() {
  const l = await api('GET', '/notifications');
  dialog('Thông báo', (close) => (l.length ? el('div', { cls: 'noti' }, l.map((n) => el('a', { href: n.link || '/', cls: n.read ? '' : 'new', onclick: close }, el('b', {}, n.title, n.n > 1 && ` (${n.n})`), el('span', { cls: 'mute small break' }, n.body), el('span', { cls: 'mute small' }, date(n.created_at)))))
    : el('div', { cls: 'empty' }, el('span', { cls: 'spot' }, icon('bell')), el('b', {}, 'Chưa có thông báo nào'), el('p', { cls: 'mute' }, 'File mới gửi vào hộp, dung lượng sắp hết hay đăng nhập lạ sẽ hiện ở đây.'))));
  if (l.some((n) => !n.read)) { await api('POST', '/notifications/read'); refreshMe(); }
}

/* ================= Hộp nhận file ================= */
export async function createBox(bucket, prefix = '') {
  const buckets = await api('GET', '/buckets');
  if (!buckets.length) return toast('Hãy tạo bucket trước để có chỗ nhận file.', true);
  dialog('Tạo hộp nhận file', () => {
    const box = el('div', { cls: 'stack' });
    box.append(form([
      field('Tiêu đề', 'title', { required: true, maxlength: 100, placeholder: 'vd: Nộp ảnh sự kiện', autofocus: true }),
      field('Lời nhắn cho người gửi', 'note', { tag: 'textarea', maxlength: 500, placeholder: 'Không bắt buộc' }),
      field('Lưu vào bucket', 'bucket', { tag: 'select', options: options(buckets.map((b) => [b.name, b.name]), bucket) }),
      field('Thư mục', 'prefix', { value: prefix.replace(/\/$/, ''), placeholder: 'vd: nhan-file' }, 'Chưa có thì tự tạo khi nhận file đầu tiên.'),
      field('Đóng sau', 'hours', { tag: 'select', options: options(TIMES, 168) }),
      field('Nhận tối đa bao nhiêu file', 'maxFiles', { type: 'number', min: 0, placeholder: 'Không giới hạn' }),
      field('Mật khẩu', 'password', { type: 'text', minlength: 4, autocomplete: 'off', placeholder: 'Không bắt buộc' })], 'Tạo hộp', async (v) => {
      const { url } = await api('POST', '/boxes', { ...v, maxFiles: v.maxFiles || 0 });
      box.replaceChildren(secret('Gửi liên kết này cho mọi người', url), el('p', { cls: 'mute' }, 'Người gửi không cần tài khoản và không xem được file của nhau.'));
      if (location.pathname === '/boxes') go('/boxes');
    }));
    return box;
  });
}
export async function boxesPage() {
  const [l, held] = await Promise.all([api('GET', '/boxes'), api('GET', '/box-files')]);
  const waiting = held.filter((f) => f.scan === 'wait'), bad = held.filter((f) => f.scan === 'bad');
  // Còn file đang quét thì tự làm mới, trừ khi người dùng đã rời trang hoặc đang mở hộp thoại.
  if (waiting.length) setTimeout(() => { if (location.pathname === '/boxes' && !document.querySelector('dialog[open]')) go('/boxes', true); }, 5000);
  const dead = (b) => (b.expiresAt && b.expiresAt < Date.now()) || (b.maxFiles && b.received >= b.maxFiles);
  return [el('div', { cls: 'row between' }, el('h1', {}, 'Hộp nhận file'), btn([icon('plus'), 'Tạo hộp'], () => createBox(), 'main')),
    el('p', { cls: 'mute' }, 'Gửi một liên kết, người khác tải file thẳng vào kho của bạn mà không cần tài khoản.'),
    waiting.length > 0 && el('p', { cls: 'note', role: 'status' }, `Đang quét virus ${waiting.length} file mới gửi tới. Quét xong, file sẽ vào kho của bạn.`),
    l.length ? table(['Hộp', 'Lưu vào', 'Đã nhận>', 'Hết hạn', '>'], l.map((b) => tr(lead('inbox', el('b', {}, b.title), el('div', { cls: 'row' }, b.hasPassword && el('span', { cls: 'tag' }, 'Có mật khẩu'), dead(b) && el('span', { cls: 'tag bad' }, 'Đã đóng'))),
      el('td', { cls: 'name' }, el('a', { href: `/b/${b.bucket}${b.prefix ? `?p=${q(b.prefix)}` : ''}` }, `${b.bucket}/${b.prefix}`)), right(num(b.received), b.maxFiles ? ` / ${b.maxFiles}` : ''), b.expiresAt ? date(b.expiresAt) : 'Không',
      el('td', { cls: 'r' }, el('div', { cls: 'row', style: 'justify-content:flex-end' }, btn('Sao chép', () => copy(b.url), 'sm'), btn('Xoá', () => confirmDialog(`Xoá hộp ${b.title}?`, 'Liên kết ngừng nhận file. Các file đã nhận vẫn còn trong bucket.', 'Xoá hộp', async () => { await api('DELETE', `/boxes/${b.id}`); go('/boxes'); }), 'sm bad'))))))
      : empty('Chưa có hộp nào', 'Hợp để thu bài tập, nhận ảnh từ khách hoặc gom tài liệu.', btn([icon('plus'), 'Tạo hộp'], () => createBox(), 'main'), 'inbox'),
    bad.length > 0 && [el('h2', {}, 'File bị chặn'), el('p', { cls: 'mute' }, 'Có dấu hiệu virus hoặc không quét hết được nên không vào kho của bạn, và tự xoá sau 7 ngày. Nếu bạn chắc chắn file an toàn, hãy liên hệ quản trị viên.'),
      table(['File', 'Hộp', 'Lý do', 'Ngày gửi', '>'], bad.map((f) => tr(el('td', { cls: 'name' }, el('b', {}, f.name), el('div', { cls: 'small mute' }, size(f.size))), el('td', { cls: 'name' }, f.box), el('span', { cls: 'tag bad' }, f.virus), date(f.createdAt),
        el('td', { cls: 'r' }, btn('Xoá', async () => { await api('DELETE', `/box-files/${f.id}`); go('/boxes'); }, 'sm bad')))))]];
}
/** Trang cho người gửi. `card` do app.js đưa vào. */
export async function sendPage(token, card) {
  let b;
  try { b = await api('GET', `/public/boxes/${token}`); } catch (e) { return card(['inbox', 'Không mở được hộp'], el('p', {}, e.message)); }
  if (b.full) return card(['inbox', b.title], el('p', {}, 'Hộp này đã nhận đủ file.'));
  const pass = b.needPassword && field('Mật khẩu', 'password', { type: 'password', autocomplete: 'off' });
  const send = (files) => {
    if (pass && !pass.querySelector('input').value) return toast('Nhập mật khẩu trước khi chọn file.', true);
    enqueue([...files].map((file) => ({ file, path: file.name, base: '/public/box-uploads',
      begin: (f) => api('POST', `/public/boxes/${token}/uploads`, { name: file.name, size: f.size, type: f.type, password: pass ? pass.querySelector('input').value : undefined }) })), { compress: false });
  };
  const pick = el('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { send(e.target.files); e.target.value = ''; } });
  const zone = el('button', { type: 'button', cls: 'zone big', onclick: () => pick.click() }, icon('up'), el('b', {}, 'Thả file vào đây hoặc bấm để chọn'), el('span', { cls: 'mute small' }, `Tối đa ${size(b.maxFile)} mỗi file`));
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); send([...e.dataTransfer.files].filter((f) => f.size || f.type)); });
  card(['inbox', b.title], el('p', { cls: 'mute' }, `Gửi file cho ${b.owner}${b.expiresAt ? `, nhận tới ${date(b.expiresAt)}` : ''}.`), b.note && el('blockquote', { cls: 'break' }, b.note), pass, zone, pick, b.scan && el('p', { cls: 'mute small' }, 'File được quét virus trước khi chuyển tới người nhận.'));
}

/* ================= Trang chia sẻ thư mục ================= */
export async function folderPage(token, info, frame) {
  let password, path = '';
  const post = (p, body) => api('POST', `/public/shares/${token}/${p}`, { ...body, password });
  const get = async (body) => { location.href = (await post('download', body)).url; };
  const show = async (more) => {
    const d = await post('list', { path, next: more?.next });
    if (more) { d.files = [...more.files, ...d.files]; d.folders = [...more.folders, ...d.folders]; }
    const open = (p) => { path = p; return show(); };
    const crumbs = path.split('/').filter(Boolean);
    const pics = d.files.filter((f) => f.thumb);
    const look = (i) => dialog(base(pics[i].key), (close) => { const step = (n) => { close(); look((i + n + pics.length) % pics.length); };
      return [el('img', { cls: 'preview', src: pics[i].thumb, alt: base(pics[i].key) }), el('div', { cls: 'row between' }, btn('Ảnh trước', () => step(-1)), btn('Tải xuống', () => get({ key: pics[i].key }), 'main'), btn('Ảnh sau', () => step(1)))]; }, { wide: true });
    frame([el('div', { cls: 'panel got' }, el('div', { cls: 'row between' }, el('span', { cls: 'spot hide-s' }, icon('folder')), el('div', { cls: 'grow' }, el('h1', { cls: 'crumbs break' }, el('button', { type: 'button', cls: 'lnk', onclick: () => open('') }, d.name), crumbs.map((c, i) => [el('span', { cls: 'mute' }, '/'), el('button', { type: 'button', cls: 'lnk', onclick: () => open(`${crumbs.slice(0, i + 1).join('/')}/`) }, c)])), el('p', { cls: 'mute' }, `Chia sẻ bởi ${info.owner}`)),
      btn([icon('save'), 'Tải tất cả (ZIP)'], () => get({ zip: true }), 'main'))),
    d.files.length + d.folders.length ? el('div', { cls: 'fg' },
      d.folders.map((k) => el('div', { cls: 'fc' }, el('button', { type: 'button', cls: 'th dir', 'aria-label': `Mở ${base(k)}`, onclick: () => open(k) }), el('div', { cls: 'in' }, el('button', { type: 'button', cls: 'lnk', onclick: () => open(k) }, base(k))))),
      d.files.map((f) => el('div', { cls: 'fc' }, el('button', { type: 'button', cls: 'th', 'aria-label': f.thumb ? `Xem ${base(f.key)}` : `Tải ${base(f.key)}`, onclick: () => (f.thumb ? look(pics.indexOf(f)) : get({ key: f.key }).catch((e) => toast(e.message, true))) }, f.thumb ? el('img', { src: f.thumb, alt: '', loading: 'lazy' }) : (/\.(\w{1,5})$/.exec(f.key)?.[1] || 'file')),
        el('div', { cls: 'in' }, el('div', { cls: 'grow' }, el('span', { cls: 'lnk', title: base(f.key) }, base(f.key)), el('div', { cls: 'mute small num' }, size(f.size))), btn('Tải', () => get({ key: f.key }), 'sm')))))
      : empty('Thư mục trống', 'Chưa có file nào ở đây.'), d.next && el('div', {}, btn('Xem thêm', () => show(d)))]);
  };
  if (!info.needPassword) return show();
  return (v) => { password = v; return show(); };
}

/* ================= Phân tích ================= */
export async function insightsPage() {
  const d = await api('GET', '/insights');
  const total = d.kinds.reduce((s, k) => s + k.bytes, 0);
  const files = d.kinds.reduce((s, k) => s + k.files, 0);
  if (!files) return [el('h1', {}, 'Phân tích dung lượng'), empty('Chưa có gì để phân tích', 'Tải lên vài file rồi quay lại đây.', el('a', { cls: 'btn main', href: '/buckets' }, 'Mở bucket'), 'chart')];
  const link = (f) => el('a', { cls: 'lnk', href: fileHref(f) }, `${f.bucket}/${f.key}`);
  const clean = (g) => confirmDialog('Xoá các bản trùng?', `Giữ lại bản cũ nhất (${g.files[0].bucket}/${g.files[0].key}) và xoá ${g.files.length - 1} bản còn lại.`, 'Xoá bản trùng', async () => {
    const by = Map.groupBy ? Map.groupBy(g.files.slice(1), (f) => f.bucket) : g.files.slice(1).reduce((m, f) => m.set(f.bucket, [...(m.get(f.bucket) || []), f]), new Map());
    for (const [b, l] of by) await api('POST', `/buckets/${b}/delete`, { keys: l.map((f) => f.key) });
    toast('Đã xoá bản trùng'); await refreshMe(); go('/insights');
  });
  return [el('h1', {}, 'Phân tích dung lượng'), d.partial && el('p', { cls: 'note' }, 'Kho có hơn 100.000 file nên kết quả chỉ tính phần đầu.'),
    el('div', { cls: 'stats' }, stat('File hiện tại', num(files), 'file'), stat('Đang dùng', size(total), 'disk'), stat('File trùng đang chiếm', size(d.wasted), 'copy')),
    el('div', { cls: 'panel stack' }, el('h2', {}, 'Theo loại file'), d.kinds.map((k) => el('div', { cls: 'kind' }, el('span', {}, k.kind), meter(k.bytes, Math.max(total, 1), false), el('span', { cls: 'num' }, `${size(k.bytes)}, ${num(k.files)} file`)))),
    el('h2', {}, 'File trùng nội dung'), d.dups.length ? table(['Các bản', 'Mỗi bản>', 'Lãng phí>', '>'], d.dups.map((g) => tr(el('td', { cls: 'name' }, g.files.slice(0, 5).map((f) => el('div', {}, link(f))), g.files.length > 5 && el('span', { cls: 'mute small' }, `và ${g.files.length - 5} bản khác`)), right(size(g.size)), right(size(g.wasted)), el('td', { cls: 'r' }, btn('Dọn', () => clean(g), 'sm')))))
      : el('p', { cls: 'mute' }, 'Không có file nào bị trùng.'),
    el('h2', {}, 'File lớn nhất'), table(['File', 'Dung lượng>', 'Sửa lần cuối'], d.top.map((f) => tr(lead('file', link(f)), right(size(f.size)), el('td', { cls: 'num' }, date(f.modified)))))];
}
