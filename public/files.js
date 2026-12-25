import { icon } from './icons.js';
import { lead, api, btn, check, confirmDialog, copy, date, dialog, el, empty, field, form, formDialog, guard, meter, num, options, right, secret, size, table, toast, tr } from './ui.js';
import { go, state, refreshMe } from './app.js';
import { createBox } from './extras.js';

const base = (k) => k.replace(/\/$/, '').split('/').pop();
const ext = (k) => (/\.([a-z0-9]{1,5})$/i.exec(k)?.[1] || 'file').toLowerCase();
const B = (n) => `/buckets/${encodeURIComponent(n)}`;
const q = encodeURIComponent;

/* ================= Tải lên ================= */
const ups = { items: [], el: null, active: 0 };
addEventListener('beforeunload', (e) => { if (ups.items.some((u) => !u.done && !u.remote)) e.preventDefault(); });

function drawUps() {
  ups.el ||= document.body.appendChild(el('div', { cls: 'ups' }));
  ups.el.hidden = !ups.items.length;
  const left = ups.items.filter((u) => !u.done).length;
  ups.el.replaceChildren(
    el('header', {}, el('b', {}, left ? `Đang tải lên ${left} file` : 'Đã xong'), !left && btn(icon('x'), () => { ups.items = []; drawUps(); }, 'ghost sm x', { 'aria-label': 'Đóng', title: 'Đóng' })),
    el('ul', {}, ups.items.map((u) => u.li)));
}
function put(url, blob, u, type, onprogress) {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    u.xhrs.add(x);
    x.open('PUT', url);
    if (type) x.setRequestHeader('Content-Type', type);
    x.upload.onprogress = (e) => onprogress(e.loaded);
    x.onload = () => (x.status < 300 ? (onprogress(blob.size), ok()) : no(new Error(x.status === 507 || /Quota/.test(x.responseText) ? 'Hết dung lượng' : `Máy chủ lưu trữ từ chối (${x.status})`)));
    x.onerror = () => no(new Error('Mất kết nối khi tải lên'));
    x.onabort = () => no(new Error('Đã huỷ'));
    x.onloadend = () => u.xhrs.delete(x);
    x.send(blob);
  });
}
const retry = async (u, fn, n = 3) => { for (;;) try { return await fn(); } catch (e) { if (u.cancelled || !--n) throw e; await new Promise((r) => setTimeout(r, 1500)); } };

async function runUpload(u) {
  let id;
  const loaded = new Map();
  const show = (k) => (n) => { loaded.set(k, n); let s = 0; for (const v of loaded.values()) s += v; u.progress?.(s); u.bar.style.width = `${(s / (u.file.size || 1)) * 100}%`; u.txt.textContent = `${size(s)} / ${size(u.file.size)}`; };
  try {
    if (u.compress) await shrink(u);
    if (u.cancelled) throw new Error('Đã huỷ');
    const i = await u.begin(u.file);
    id = i.id;
    if (i.url) await retry(u, () => put(i.url, u.file, u, i.type, show(0)));
    else {
      let next = 1;
      const worker = async () => {
        while (next <= i.parts && !u.cancelled) {
          const n = next++;
          const blob = u.file.slice((n - 1) * i.partSize, n * i.partSize);
          await retry(u, async () => put((await api('GET', `${u.base}/${id}/part/${n}`)).url, blob, u, null, show(n)));
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    }
    if (u.cancelled) throw new Error('Đã huỷ');
    await api('POST', `${u.base}/${id}/complete`);
    u.txt.textContent = `Xong, ${size(u.file.size)}`; u.bar.style.width = '100%';
  } catch (e) {
    u.cancelled = true;
    for (const x of u.xhrs) x.abort();
    if (id) api('DELETE', `${u.base}/${id}`).catch(() => {});
    u.txt.textContent = e.message; u.txt.style.color = 'var(--bad)';
  }
  u.done = true; u.stop.remove();
  if (u.quiet && !u.cancelled) ups.items = ups.items.filter((x) => x !== u);
  u.after?.(!u.cancelled);
}
async function pump() {
  while (ups.active < 3) {
    const u = ups.items.find((x) => !x.started);
    if (!u) break;
    u.started = true; ups.active++;
    runUpload(u).then(() => {
      ups.active--; drawUps(); pump();
      if (!ups.items.some((x) => !x.done)) { reload?.(); refreshMe(); }
    });
  }
}
function row(path, onstop) {
  const u = { path, xhrs: new Set() };
  u.bar = el('i', { style: 'width:0' });
  u.txt = el('span', { cls: 'small mute' }, 'Đang chờ');
  u.stop = btn('Huỷ', () => { u.cancelled = true; for (const x of u.xhrs) x.abort(); onstop?.(); }, 'ghost sm');
  u.li = el('li', {}, el('div', { cls: 'row between' }, el('span', { cls: 'grow break small' }, path), u.stop), el('div', { cls: 'meter' }, u.bar), u.txt);
  ups.items.push(u);
  return u;
}
/** Mỗi mục: { file, path, begin(file), base } – begin xin URL tải lên, base là nhánh API để báo xong. Tuỳ chọn: progress(byte), after(thành công), quiet = xong thì tự ẩn khỏi bảng tiến độ. */
export function enqueue(files, { compress = localStorage.compress === '1' } = {}) {
  for (const f of files) Object.assign(row(f.path), f, { compress });
  drawUps(); pump();
}
/** Ảnh JPEG/PNG lớn: thu về tối đa 2560px, đổi sang WebP. Chỉ dùng kết quả khi nhỏ hơn bản gốc. */
async function shrink(u) {
  if (!/^image\/(jpeg|png)$/.test(u.file.type) || u.file.size < 150000) return;
  u.txt.textContent = 'Đang nén ảnh';
  try {
    const img = await createImageBitmap(u.file);
    const k = Math.min(1, 2560 / Math.max(img.width, img.height));
    const c = el('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.82));
    if (blob?.type === 'image/webp' && blob.size < u.file.size) { u.file = blob; u.path = u.path.replace(/\.\w+$/, '.webp'); }
  } catch { /* ảnh lạ thì giữ bản gốc */ }
}
async function importUrl(bucket, prefix, v) {
  const j = await api('POST', '/imports', { bucket, prefix, url: v.url, name: v.name });
  const u = row(j.name, () => api('DELETE', `/imports/${j.id}`).catch(() => {}));
  Object.assign(u, { started: true, remote: true });
  drawUps();
  const poll = async () => {
    const s = (await api('GET', '/imports').catch(() => null))?.find((x) => x.id === j.id);
    if (s?.status === 'running') {
      u.txt.textContent = s.total ? `${size(s.loaded)} / ${size(s.total)}` : `Đã nhận ${size(s.loaded)}`;
      u.bar.style.width = s.total ? `${(s.loaded / s.total) * 100}%` : '30%';
      return setTimeout(poll, 1000);
    }
    u.done = true; u.stop.remove();
    const ok = s?.status === 'done';
    u.bar.style.width = ok ? '100%' : '0'; u.txt.textContent = ok ? `Xong, ${size(s.loaded)}` : s?.error || 'Mất theo dõi, hãy tải lại trang';
    if (!ok) u.txt.style.color = 'var(--bad)';
    drawUps(); reload?.(); refreshMe();
  };
  poll();
}
async function dropped(dt) {
  const out = [];
  const walk = async (en, path) => {
    if (en.isFile) out.push({ file: await new Promise((a, b) => en.file(a, b)), path: path + en.name });
    else {
      const rd = en.createReader();
      for (;;) { const l = await new Promise((a, b) => rd.readEntries(a, b)); if (!l.length) break; for (const x of l) await walk(x, `${path}${en.name}/`); }
    }
  };
  for (const en of [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean)) await walk(en, '');
  return out;
}

/* ================= Danh sách bucket ================= */
export function createBucket() {
  formDialog('Tạo bucket', [
    field('Tên bucket', 'name', { required: true, minlength: 3, maxlength: 63, pattern: '[a-z0-9][a-z0-9\\-]*[a-z0-9]', placeholder: 'vd: anh-san-pham', autocomplete: 'off', autofocus: true }, 'Chữ thường, số, gạch ngang. Tên là duy nhất trên toàn hệ thống và không đổi được.'),
    check('Công khai', 'public', false, 'Ai có đường dẫn đều xem được file.'),
    check('Lưu phiên bản', 'versioning', false, 'Khôi phục được file đã xoá hoặc bị ghi đè. Bản cũ vẫn tính vào dung lượng.'),
  ], 'Tạo bucket', async (v) => {
    await api('POST', '/buckets', { name: v.name, public: !!v.public, versioning: !!v.versioning });
    await refreshMe();
    go(`/b/${v.name}`);
  });
}
export async function bucketsPage() {
  const [list, shared] = await Promise.all([api('GET', '/buckets?shared=1'), api('GET', '/shared')]);
  const invites = shared.filter((s) => !s.accepted);
  return [
    el('h1', {}, 'Bucket của bạn'),
    invites.length && el('div', { cls: 'stack' }, invites.map((s) => el('div', { cls: 'row between' }, el('span', { cls: 'break' }, `${s.owner} mời bạn dùng chung bucket ${s.bucket}, ${s.canWrite ? 'xem và sửa' : 'chỉ xem'}.`),
      el('div', { cls: 'row' }, btn('Bỏ qua', async () => { await api('DELETE', `/shared/${s.bucket}`); go('/buckets'); }), btn('Nhận', async () => { await api('POST', `/shared/${s.bucket}`); go('/buckets'); }, 'main'))))),
    el('div', { cls: 'bks' }, list.map((b) => el('a', { cls: 'bk', href: `/b/${b.name}` }, el('div', { cls: 'lead-i' }, icon('bucket'), el('h2', {}, b.name)),
      el('div', { cls: 'stack', style: 'gap:10px' }, el('div', { cls: 'row' }, el('span', { cls: `tag ${b.public ? 'on' : ''}` }, b.public ? 'Công khai' : 'Riêng tư'), b.versioning && el('span', { cls: 'tag' }, 'Phiên bản'), b.frozen && el('span', { cls: 'tag' }, 'Đang khoá'), b.owner && el('span', { cls: 'tag break' }, `Của ${b.owner}`)),
        el('span', { cls: 'mute num' }, `${num(b.objects)} file, ${size(b.bytes)}`)))),
      el('button', { cls: 'bk new', type: 'button', onclick: createBucket }, icon('plus'), list.some((b) => !b.owner) ? 'Tạo bucket' : 'Tạo bucket đầu tiên')),
  ];
}

/* ================= Trình quản lý file ================= */
let reload = null;
let onpaste = null;
addEventListener('paste', (e) => onpaste?.(e));
export const leaveFiles = () => { reload = null; onpaste = null; };

export async function bucketPage(name, params) {
  const prefix = params.get('p') || '';
  const buckets = await api('GET', '/buckets?shared=1');
  const bucket = buckets.find((b) => b.name === name);
  if (!bucket) throw new Error('Không tìm thấy bucket.');
  const sel = new Set();
  const list = el('div', { cls: 'stack' });
  const bar = el('div', { cls: 'row', style: 'min-height:36px' });
  let search = '', data, seq = 0, view = localStorage.fileView || 'grid';
  const to = (p) => `/b/${name}${p ? `?p=${q(p)}` : ''}`;

  const load = async (next) => {
    const my = ++seq;
    const d = await api('GET', `${B(name)}/objects?prefix=${q(prefix)}&q=${q(search)}${next ? `&next=${q(next)}` : ''}`);
    if (my !== seq) return;
    if (next) { d.files = [...data.files, ...d.files]; d.folders = [...data.folders, ...d.folders]; } else sel.clear();
    data = d; draw();
  };
  reload = () => load().catch((e) => toast(e.message, true));

  const act = async (msg, fn) => { await fn(); toast(msg); await load(); refreshMe(); };
  const download = async (key) => { location.href = (await api('GET', `${B(name)}/url?key=${q(key)}`)).url; };
  const zip = async (keys) => { location.href = (await api('POST', `${B(name)}/zip`, { keys })).url; };
  const remove = (keys) => confirmDialog(keys.length === 1 ? `Xoá ${base(keys[0])}?` : `Xoá ${keys.length} mục?`,
    bucket.versioning ? 'File được chuyển vào thùng rác của bucket và khôi phục được.' : 'Bucket này không lưu phiên bản nên không thể khôi phục.', 'Xoá',
    () => act('Đã xoá', () => api('POST', `${B(name)}/delete`, { keys })));
  const rename = (key) => formDialog('Đổi tên', field('Tên mới', 'name', { required: true, value: base(key), autofocus: true }), 'Đổi tên',
    (v) => act('Đã đổi tên', () => api('POST', `${B(name)}/transfer`, { mode: 'rename', keys: [key], name: v.name })));
  const transfer = (mode, keys) => formDialog(mode === 'move' ? 'Di chuyển' : 'Sao chép', [
    field('Bucket đích', 'toBucket', { tag: 'select', options: options(buckets.map((b) => [b.name, b.name]), name) }),
    field('Thư mục đích', 'to', { placeholder: 'vd: anh/2026', value: prefix.replace(/\/$/, '') }, 'Để trống nếu đưa vào thư mục gốc. File trùng tên sẽ bị ghi đè.')],
    mode === 'move' ? 'Di chuyển' : 'Sao chép', (v) => act('Đã xong', () => api('POST', `${B(name)}/transfer`, { mode, keys, ...v })));

  const faved = (k) => (k.endsWith('/') ? data.favFolders?.includes(k) : data.files.find((f) => f.key === k)?.fav);
  function menu(key) {
    const folder = key.endsWith('/');
    dialog(base(key), (close) => {
      const b = (ic, t, fn, c = '') => btn([icon(ic), t], async () => { close(); await fn(); }, c);
      return el('div', { cls: 'deeds' }, b('star', faved(key) ? 'Bỏ ghim' : 'Ghim', () => act(faved(key) ? 'Đã bỏ ghim' : 'Đã ghim vào trang Tổng quan', () => api('POST', '/favorites', { bucket: name, key, on: !faved(key) }))),
        folder ? [b('save', 'Tải ZIP', () => zip([key])), b('share', 'Chia sẻ', () => share(name, key)), state.cfg.features.boxes && b('inbox', 'Hộp nhận file', () => createBox(name, key))] : [b('save', 'Tải xuống', () => download(key)), b('share', 'Chia sẻ', () => share(name, key)), b('link', 'Liên kết tạm', () => tempLink(name, key)), b('clock', 'Phiên bản', () => versions(name, key, () => load()))],
        b('edit', 'Đổi tên', () => rename(key)), b('move', 'Di chuyển', () => transfer('move', [key])), b('copy', 'Sao chép', () => transfer('copy', [key])), b('trash', 'Xoá', () => remove([key]), 'bad'));
    });
  }
  function draw() {
    const all = [...data.folders, ...data.files.map((f) => f.key)];
    const allBox = el('input', { type: 'checkbox', 'aria-label': 'Chọn tất cả', checked: all.length > 0 && sel.size === all.length, onchange: (e) => { sel.clear(); if (e.target.checked) all.forEach((k) => sel.add(k)); draw(); } });
    const box = (k) => el('input', { type: 'checkbox', 'aria-label': `Chọn ${base(k)}`, checked: sel.has(k), onchange: (e) => { e.target.checked ? sel.add(k) : sel.delete(k); draw(); } });
    const more = (k) => el('td', { cls: 'r' }, btn('Thao tác', () => menu(k), 'ghost sm'));
    const keys = [...sel];
    bar.classList.toggle('chosen', sel.size > 0);
    bar.replaceChildren(...(sel.size ? [el('b', {}, `Đã chọn ${sel.size}`), btn([icon('save'), 'Tải ZIP'], () => zip(keys), 'sm'), btn([icon('move'), 'Di chuyển'], () => transfer('move', keys), 'sm'), btn([icon('copy'), 'Sao chép'], () => transfer('copy', keys), 'sm'), btn([icon('trash'), 'Xoá'], () => remove(keys), 'sm bad')]
      : [el('span', { cls: 'mute small no-touch' }, 'Kéo thả file vào đây, hoặc dán ảnh chụp màn hình bằng Ctrl+V.')]));
    const tile = (k, thumb, sub) => el('div', { cls: `fc ${sel.has(k) ? 'sel' : ''}` }, thumb, box(k), faved(k) && el('span', { cls: 'pin', title: 'Đã ghim' }, 'Ghim'), el('div', { cls: 'in' }, el('div', { cls: 'grow' }, sub), el('button', { cls: 'dots', type: 'button', 'aria-label': `Thao tác với ${base(k)}`, onclick: () => menu(k) }, '⋯')));
    const grid = () => el('div', { cls: 'stack' }, el('label', { cls: 'c' }, allBox, el('span', { cls: 'mute' }, 'Chọn tất cả')), el('div', { cls: 'fg' },
      data.folders.map((k) => tile(k, el('a', { cls: 'th dir', href: to(k), 'aria-label': `Mở ${base(k)}` }), el('a', { cls: 'lnk', href: to(k) }, base(k)))),
      data.files.map((f) => { const open = guard(() => preview(name, f, data.files)); const label = search ? f.key.slice(prefix.length) : base(f.key);
        return tile(f.key, el('button', { cls: 'th', type: 'button', onclick: open, 'aria-label': `Xem ${label}` }, f.thumb ? el('img', { src: f.thumb, alt: '', loading: 'lazy' }) : ext(f.key)), [el('button', { cls: 'lnk', type: 'button', title: label, onclick: open }, label), el('div', { cls: 'mute small num' }, size(f.size))]); })));
    list.replaceChildren(...[all.length && view === 'grid' ? grid() : all.length ? table([el('th', { style: 'width:40px' }, allBox), 'Tên', 'Dung lượng>', 'Sửa lần cuối', '>'], [
      ...data.folders.map((k) => tr(box(k), el('td', { cls: 'name' }, el('span', { cls: 'ico dir' }, icon('folder')), el('a', { cls: 'lnk', href: to(k) }, base(k))), right('–'), '–', more(k))),
      ...data.files.map((f) => tr(box(f.key), el('td', { cls: 'name' }, el('span', { cls: 'ico' }, ext(f.key)), el('button', { cls: 'lnk', type: 'button', onclick: guard(() => preview(name, f, data.files)) }, search ? f.key.slice(prefix.length) : base(f.key))),
        right(size(f.size)), el('td', { cls: 'num' }, date(f.modified)), more(f.key)))])
      : search ? empty('Không tìm thấy file nào', `Không có file nào chứa “${search}” trong thư mục này.`)
      : empty('Thư mục trống', 'Kéo thả file vào đây hoặc bấm nút bên dưới.', btn('Chọn file', () => pick.click(), 'main')),
    data.next && btn('Xem thêm', () => load(data.next)), data.partial && el("p", { cls: "mute" }, "Còn nhiều kết quả khác. Hãy nhập từ khoá cụ thể hơn.")].filter(Boolean));
  }

  const take = (files) => files.length && enqueue(files.map((f) => ({ ...f, base: '/uploads', begin(file) { return api('POST', `${B(name)}/uploads`, { key: prefix + this.path, size: file.size, type: file.type }); } })));
  const addMenu = () => dialog('Thêm vào thư mục này', (close) => {
    const b = (ic, t, d, fn) => el('button', { type: 'button', cls: 'opt lead-i', onclick: () => { close(); fn(); } }, icon(ic), el('div', {}, el('b', {}, t), el('div', { cls: 'mute small' }, d)));
    return el('div', { cls: 'opts' },
      matchMedia('(pointer:coarse)').matches && b('camera', 'Chụp ảnh', 'Mở camera và tải ảnh lên ngay', () => shoot.click()),
      state.cfg.features.import && b('link', 'Nhập từ URL', 'Máy chủ tự tải file về kho', () => formDialog('Nhập từ URL', [field('Đường dẫn file', 'url', { type: 'url', required: true, placeholder: 'https://', autofocus: true }), field('Lưu với tên', 'name', { placeholder: 'Để trống sẽ lấy theo đường dẫn' })], 'Bắt đầu tải', (v) => importUrl(name, prefix, v))),
      b('file', 'File văn bản mới', 'Soạn ngay trên web', () => formDialog('File văn bản mới', field('Tên file', 'name', { required: true, placeholder: 'ghi-chu.md', autofocus: true }), 'Soạn thảo', (v) => { setTimeout(() => editor(name, prefix + v.name.trim(), '', 'text/plain'), 0); })),
      b('folder', 'Thư mục mới', 'Tạo thư mục trống', () => formDialog('Tạo thư mục', field('Tên thư mục', 'name', { required: true, autofocus: true }), 'Tạo', (v) => act('Đã tạo thư mục', () => api('POST', `${B(name)}/folders`, { path: prefix + v.name })))),
      b('up', 'Tải cả thư mục lên', 'Giữ nguyên cấu trúc bên trong', () => pickDir.click()),
      state.cfg.features.boxes && b('inbox', 'Hộp nhận file', 'Để người khác gửi file vào đây', () => createBox(name, prefix).catch((e) => toast(e.message, true))));
  });
  const pick = el('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { take([...e.target.files].map((f) => ({ file: f, path: f.name }))); e.target.value = ''; } });
  // Camera hay đặt tên trùng nhau (image.jpg), nên đổi sang tên theo giờ chụp.
  const shoot = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: (e) => { const f = e.target.files[0]; if (f) take([{ file: f, path: `anh-${new Date().toLocaleString('sv').replace(/[ :]/g, '-')}.${(f.name.split('.').pop() || 'jpg').toLowerCase()}` }]); e.target.value = ''; } });
  const pickDir = el('input', { type: 'file', webkitdirectory: true, hidden: true, onchange: (e) => { take([...e.target.files].map((f) => ({ file: f, path: f.webkitRelativePath }))); e.target.value = ''; } });
  const seg = el('div', { cls: 'seg', role: 'group', 'aria-label': 'Kiểu xem' }, [['grid', 'Lưới'], ['list', 'Danh sách']].map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(view === v), onclick: (e) => { view = localStorage.fileView = v; for (const b of seg.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); draw(); } }, t)));
  const parts = prefix.split('/').filter(Boolean);
  let timer;
  await load();
  const root = el('div', { cls: 'stack' },
    el('div', { cls: 'row between' },
      el('div', { cls: 'grow' }, el('h1', { cls: 'crumbs break' }, el('a', { cls: 'lnk', href: to('') }, name), parts.map((p, i) => [el('span', { cls: 'mute' }, '/'), el('a', { cls: 'lnk', href: to(parts.slice(0, i + 1).join('/') + '/') }, p)])),
        el('p', { cls: 'mute small' }, `${bucket.owner ? `Của ${bucket.owner}, ${bucket.canWrite ? 'xem và sửa' : 'chỉ xem'}. ` : ''}${bucket.frozen ? 'Đang khoá. ' : ''}${bucket.public ? 'Công khai' : 'Riêng tư'}, ${num(bucket.objects)} file, ${size(bucket.bytes)}`)),
      el('div', { cls: 'row' }, !bucket.owner && bucket.versioning && btn([icon('trash'), 'Thùng rác'], () => trash(name, () => load())), bucket.owner ? btn('Rời bucket', () => confirmDialog(`Rời bucket ${name}?`, 'File không bị xoá. Muốn dùng lại thì chủ bucket phải mời lại.', 'Rời bucket', async () => { await api('DELETE', `/shared/${name}`); go('/buckets'); })) : btn([icon('gear'), 'Cài đặt'], () => bucketSettings(bucket)),
        btn([icon('plus'), 'Thêm'], addMenu), btn([icon('up'), 'Tải file lên'], () => pick.click(), 'main'))),
    el('input', { type: 'search', placeholder: 'Tìm file trong thư mục này', 'aria-label': 'Tìm file', oninput: (e) => { search = e.target.value.trim(); clearTimeout(timer); timer = setTimeout(reload, 300); } }),
    el('div', { cls: 'row between' }, bar, el('div', { cls: 'row', style: 'gap:16px' }, check('Nén ảnh khi tải lên', 'compress', localStorage.compress === '1', null, { onchange: (e) => { localStorage.compress = e.target.checked ? '1' : '0'; } }), seg)), list, pick, pickDir, shoot);
  root.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); root.classList.add('drop'); } });
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop'); });
  root.addEventListener('drop', async (e) => { e.preventDefault(); root.classList.remove('drop'); try { take(await dropped(e.dataTransfer)); } catch { toast('Không đọc được file vừa thả.', true); } });
  onpaste = (e) => {
    if (e.target.closest('input,textarea,dialog') || !e.clipboardData.files.length) return;
    e.preventDefault();
    const stamp = new Date().toLocaleString('sv').replace(/[: ]/g, '-');
    take([...e.clipboardData.files].map((f, i) => ({ file: f, path: f.name && f.name !== 'image.png' ? f.name : `anh-chup-${stamp}${i ? `-${i}` : ''}.png` })));
  };
  const focus = params.get('f');
  if (focus) { history.replaceState(null, '', to(prefix)); preview(name, data.files.find((f) => f.key === focus) || { key: focus }, data.files).catch((e) => toast(e.message, true)); }
  return [root];
}

const isText = (t, k) => /^text\/|json|xml|javascript|yaml/.test(t) && !/svg/.test(t) || /\.(md|txt|log|csv|json|ya?ml|js|ts|py|sql|sh|env|ini|conf|html|css)$/i.test(k);
function editor(bucket, key, text, type) {
  const box = el('textarea', { cls: 'edit', spellcheck: false, 'aria-label': 'Nội dung file', value: text });
  const save = async (close) => {
    const blob = new Blob([box.value], { type: type || 'text/plain' });
    const u = await api('POST', `${B(bucket)}/uploads`, { key, size: blob.size, type: blob.type });
    if (!u.url) throw new Error('File quá lớn để sửa trên web.');
    const r = await fetch(u.url, { method: 'PUT', body: blob, headers: { 'Content-Type': u.type } }).catch(() => null);
    if (!r?.ok) { api('DELETE', `/uploads/${u.id}`).catch(() => {}); throw new Error('Không lưu được. Thử lại sau ít phút.'); }
    await api('POST', `/uploads/${u.id}/complete`);
    text = box.value; toast('Đã lưu'); if (close) close(); reload?.(); refreshMe();
  };
  dialog(base(key), (close) => [box, el('div', { cls: 'row' }, btn('Lưu', () => save(close), 'main'), el('span', { cls: 'mute small' }, 'Ctrl+S để lưu mà không đóng'))], { wide: true });
  box.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save().catch((x) => toast(x.message, true)); }
  });
  box.closest('dialog').addEventListener('cancel', (e) => { if (box.value !== text && !confirm('Bỏ phần vừa sửa?')) e.preventDefault(); });
  box.focus();
}
async function preview(bucket, f, files = []) {
  const [info, { url }] = await Promise.all([api('GET', `${B(bucket)}/info?key=${q(f.key)}`), api('GET', `${B(bucket)}/url?key=${q(f.key)}&inline=1`)]);
  let text = null;
  const t = info.type || '';
  let view;
  if (/^image\//.test(t)) view = el('img', { cls: 'preview', src: url, alt: base(f.key) });
  else if (/^video\//.test(t)) view = el('video', { cls: 'preview', src: url, controls: true });
  else if (/^audio\//.test(t)) view = el('audio', { src: url, controls: true, style: 'width:100%' });
  else if (t === 'application/pdf') view = el('iframe', { cls: 'preview', src: url, title: base(f.key) });
  else if (isText(t, f.key) && info.size < 1048576) {
    const raw = await fetch(url).then((r) => r.arrayBuffer());
    // Không phải UTF-8 thì chỉ cho xem, vì lưu lại sẽ hỏng chữ.
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw); } catch { /* chỉ xem */ }
    view = el('pre', { style: 'max-height:60vh' }, text ?? new TextDecoder().decode(raw));
  }
  else view = el('p', { cls: 'mute' }, 'Loại file này không xem trước được. Hãy tải xuống để mở.');
  const at = files.findIndex((x) => x.key === f.key);
  dialog(base(f.key), (close) => {
    const step = async (n) => { const next = files[at + n]; if (next) { removeEventListener('keydown', keys); close(); await preview(bucket, next, files); } };
    const keys = (e) => { if (!body.isConnected) return removeEventListener('keydown', keys); if (e.target.closest?.('input,textarea,video,audio')) return; if (e.key === 'ArrowRight') step(1).catch(() => {}); if (e.key === 'ArrowLeft') step(-1).catch(() => {}); };
    const body = el('div', { cls: 'stack' }, view, el('div', { cls: 'row between' }, el('p', { cls: 'mute small break' }, `${size(info.size)}, ${t || 'không rõ loại'}, sửa ${date(info.modified)}`), el('div', { cls: 'row' }, at > 0 && btn(icon('left'), () => step(-1), 'x', { 'aria-label': 'File trước', title: 'File trước' }), at >= 0 && at < files.length - 1 && btn(icon('right'), () => step(1), 'x', { 'aria-label': 'File sau', title: 'File sau' }))),
      info.url && secret('Đường dẫn công khai', info.url),
      el('div', { cls: 'row' }, btn([icon('save'), 'Tải xuống'], async () => { location.href = (await api('GET', `${B(bucket)}/url?key=${q(f.key)}`)).url; }, 'main'), btn([icon('share'), 'Chia sẻ'], () => share(bucket, f.key)),
        text !== null && btn([icon('edit'), 'Sửa'], () => { close(); editor(bucket, f.key, text, t); })));
    addEventListener('keydown', keys);
    return body;
  }, { wide: true });
}
export const TIMES = [[1, '1 giờ'], [24, '1 ngày'], [168, '7 ngày'], [720, '30 ngày'], [0, 'Không hết hạn']];
function share(bucket, key) {
  dialog(`Chia sẻ ${base(key)}`, () => {
    const box = el('div', { cls: 'stack' });
    box.append(form([
      field('Hết hạn sau', 'hours', { tag: 'select', options: options(TIMES, 168) }),
      field('Số lượt tải tối đa', 'maxDownloads', { type: 'number', min: 0, placeholder: 'Không giới hạn' }),
      field('Mật khẩu', 'password', { type: 'text', minlength: 4, autocomplete: 'off', placeholder: 'Không bắt buộc' })],
    'Tạo liên kết', async (v) => {
      const { url, qr } = await api('POST', '/shares', { bucket, key, ...v, maxDownloads: v.maxDownloads || 0 });
      box.replaceChildren(secret('Liên kết chia sẻ', url), el('img', { cls: 'qr', src: qr, alt: 'Mã QR của liên kết', width: 180, height: 180 }), el('p', { cls: 'mute' }, 'Gỡ liên kết bất cứ lúc nào ở mục Chia sẻ.'));
    }));
    return box;
  });
}
function tempLink(bucket, key) {
  dialog('Liên kết tạm tới file', () => {
    const box = el('div', { cls: 'stack' });
    box.append(el('p', { cls: 'mute' }, 'Liên kết S3 đã ký, dùng được trong ứng dụng hoặc script. Không thu hồi được trước khi hết hạn.'),
      form(field('Hết hạn sau', 'expires', { tag: 'select', options: options([[900, '15 phút'], [3600, '1 giờ'], [86400, '1 ngày'], [604800, '7 ngày']], 3600) }), 'Tạo liên kết',
        async (v) => box.replaceChildren(secret('Liên kết tạm', (await api('GET', `${B(bucket)}/url?key=${q(key)}&expires=${v.expires}`)).url))));
    return box;
  });
}
async function versions(bucket, key, done) {
  const list = await api('GET', `${B(bucket)}/versions?key=${q(key)}`);
  dialog(`Phiên bản của ${base(key)}`, (close) => el('div', { cls: 'stack' }, table(['Thời gian', 'Dung lượng>', '>'], list.map((v) => tr(date(v.modified), right(size(v.size)),
    el('td', { cls: 'r' }, el('div', { cls: 'row', style: 'justify-content:flex-end' }, v.latest && el('span', { cls: 'tag on' }, 'Hiện tại'),
      btn('Tải', async () => { location.href = (await api('GET', `${B(bucket)}/url?key=${q(key)}&version=${q(v.id)}`)).url; }, 'sm'),
      !v.latest && btn('Khôi phục', async () => { await api('POST', `${B(bucket)}/restore`, { key, version: v.id }); close(); toast('Đã khôi phục'); done(); }, 'sm'))))))));
}
async function trash(bucket, done) {
  const list = await api('GET', `${B(bucket)}/trash`);
  dialog('Thùng rác', (close) => {
    const run = async (fn, msg) => { await fn(); close(); toast(msg); done(); refreshMe(); };
    return el('div', { cls: 'stack' }, list.length ? table(['File', 'Đã xoá', '>'], list.map((t) => tr(lead('file', el('span', { cls: 'break' }, t.key)), date(t.deleted), el('td', { cls: 'r' }, el('div', { cls: 'row', style: 'justify-content:flex-end' },
      btn('Khôi phục', () => run(() => api('POST', `${B(bucket)}/restore`, { key: t.key, marker: t.marker }), 'Đã khôi phục'), 'sm'),
      btn('Xoá hẳn', () => confirmDialog(`Xoá hẳn ${base(t.key)}?`, 'Mọi phiên bản của file sẽ mất vĩnh viễn.', 'Xoá hẳn', () => run(() => api('POST', `${B(bucket)}/purge`, { keys: [t.key] }), 'Đã xoá hẳn')), 'sm bad'))))))
      : el('div', { cls: 'empty' }, el('span', { cls: 'spot' }, icon('trash')), el('b', {}, 'Thùng rác trống'), el('p', { cls: 'mute' }, 'File bạn xoá sẽ nằm ở đây để khôi phục khi cần.')),
    el('div', {}, btn('Dọn thùng rác và mọi bản cũ', () => confirmDialog('Dọn toàn bộ bản cũ?', 'File trong thùng rác và mọi phiên bản cũ của bucket sẽ mất vĩnh viễn. File hiện tại không bị ảnh hưởng.', 'Dọn sạch', () => run(() => api('POST', `${B(bucket)}/purge`, {}), 'Đã dọn xong')), 'bad')));
  }, { wide: true });
}
function bucketSettings(b) {
  dialog(`Cài đặt ${b.name}`, (close) => el('div', { cls: 'stack' }, form([
    check('Công khai', 'public', b.public, 'Ai có đường dẫn đều xem được file. Danh sách file vẫn được giấu.'),
    check('Trang web', 'site', b.site, `Cần bật Công khai. File index.html hiện tại ${b.siteUrl}`),
    check('Chặn công khai', 'noPublic', b.noPublic, 'Không ai bật Công khai được cho tới khi bỏ chặn.'),
    check('Khoá, chỉ cho xem', 'frozen', b.frozen, 'Không ai thêm, sửa hay xoá file được, kể cả bạn và access key.'),
    check('Lưu phiên bản', 'versioning', b.versioning, 'File xoá vào thùng rác, file ghi đè giữ lại bản cũ.'),
    field('Tự xoá file sau (ngày)', 'expireDays', { type: 'number', min: 0, max: 3650, value: b.expireDays }, 'Nhập 0 để giữ mãi. Tính từ ngày tải lên.'),
    field('Tự xoá bản cũ sau (ngày)', 'noncurrentDays', { type: 'number', min: 0, max: 3650, value: b.noncurrentDays }, 'Nhập 0 để giữ mãi. Áp dụng khi lưu phiên bản.')],
  'Lưu cài đặt', async (v) => { await api('PATCH', B(b.name), { public: !!v.public && !v.noPublic, site: !!(v.site && v.public && !v.noPublic), noPublic: !!v.noPublic, frozen: !!v.frozen, versioning: !!v.versioning, expireDays: +v.expireDays, noncurrentDays: +v.noncurrentDays }); close(); toast('Đã lưu cài đặt'); go(location.pathname + location.search); }),
  el('div', {}, btn('Xoá bucket', () => { close(); formDialog(`Xoá bucket ${b.name}?`, [el('p', {}, 'Mọi file, phiên bản và liên kết chia sẻ trong bucket sẽ mất vĩnh viễn.'), field('Nhập tên bucket để xác nhận', 'confirm', { required: true, autocomplete: 'off' })], 'Xoá bucket', async (v) => { await api('DELETE', B(b.name), v); await refreshMe(); toast('Đã xoá bucket'); go('/buckets'); }, 'bad'); }, 'bad'))));
}
