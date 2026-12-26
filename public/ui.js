import { icon } from './icons.js';
export function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'selected') n[k] = v;
    else n.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
  }
  n.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return n;
}
export const btn = (text, onclick, cls = '', props = {}) => el('button', { type: 'button', cls: `btn ${cls}`, onclick: guard(onclick), ...props }, text);
/** Chạy handler, khoá nút trong lúc chờ, lỗi thì hiện thông báo. */
export const guard = (fn) => async (e) => {
  const b = e?.currentTarget;
  if (b) b.disabled = true;
  try { await fn(e); } catch (x) { toast(x.message, true); } finally { if (b) b.disabled = false; }
};

export async function api(method, url, body) {
  let res;
  try {
    res = await fetch('/api' + url, { method, headers: { 'X-Requested-With': 'app', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  } catch { throw new Error('Mất kết nối tới máy chủ. Kiểm tra mạng rồi thử lại.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Có lỗi xảy ra. Thử lại sau.'), { status: res.status });
  return data;
}

export function size(n) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i++; }
  return `${n.toLocaleString('vi-VN', { maximumFractionDigits: n < 10 && i ? 2 : n < 100 && i ? 1 : 0 })} ${u[i]}`;
}
export const num = (n) => Number(n).toLocaleString('vi-VN');
export const date = (t) => (t ? new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '–');

let box;
export function toast(msg, err) {
  box ||= document.body.appendChild(el('div', { cls: 'toasts', role: 'status' }));
  const host = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
  if (box.parentNode !== host) host.append(box);
  const t = el('div', { cls: `toast ${err ? 'err' : ''}` }, msg);
  box.append(t);
  setTimeout(() => t.remove(), err ? 6000 : 3000);
}
export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Đã sao chép'); }
  catch {
    // Trang chưa có HTTPS thì trình duyệt không cho dùng clipboard, phải chọn chữ rồi chép kiểu cũ.
    const host = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body, was = document.activeElement;
    const t = host.appendChild(el('textarea', { readonly: true, style: 'position:fixed;top:0;left:0;opacity:0;font-size:16px' }));
    t.value = text; t.focus({ preventScroll: true }); t.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    t.remove(); was?.focus?.({ preventScroll: true });
    if (ok) toast('Đã sao chép'); else prompt('Sao chép nội dung này:', text);
  }
}
/** Tải file. Trong app trên iPhone, mở thẳng file sẽ che mất app và không có nút quay lại, nên mở ở cửa sổ riêng có nút Xong. */
export const iosApp = () => document.documentElement.classList.contains('app') && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
export function save(url) {
  if (!iosApp()) { location.href = url; return; }
  dialog('File đã sẵn sàng', (close) => [el('p', {}, 'Bấm Mở file, rồi dùng nút Chia sẻ của iPhone để lưu vào Ảnh hoặc Tệp. Xem xong bấm Xong để về app.'), el('a', { cls: 'btn main', href: url, target: '_blank', rel: 'noopener', onclick: () => setTimeout(close, 300) }, 'Mở file')]);
}
const sendLink = (url) => navigator.share({ url }).catch((e) => { if (e.name !== 'AbortError') throw e; });
export const secret = (label, value) => el('div', {}, el('b', {}, label), el('div', { cls: 'secret' }, el('code', {}, value), btn('Sao chép', () => copy(value), 'sm'),
  /^https?:/.test(value) && navigator.share && matchMedia('(pointer:coarse)').matches && btn('Gửi', () => sendLink(value), 'sm main')));

export function dialog(title, body, { wide } = {}) {
  const d = el('dialog', { cls: wide ? 'wide' : '' });
  const close = () => d.close();
  d.append(el('div', { cls: 'dlg' }, el('div', { cls: 'row between' }, el('h2', { cls: 'grow break', tabindex: -1 }, title), btn(icon('x'), close, 'ghost sm x', { 'aria-label': 'Đóng', title: 'Đóng' })), typeof body === 'function' ? body(close) : body));
  d.addEventListener('close', () => { if (box && d.contains(box)) document.body.append(box); d.remove(); });
  document.body.append(d);
  d.showModal();
  // Hộp thoại không có ô nhập thì đưa con trỏ vào tiêu đề, khỏi viền sáng ở nút đóng.
  if (document.activeElement?.classList.contains('x')) d.querySelector('h2').focus();
  return close;
}
export const field = (label, name, props = {}, hint) => el('label', { cls: 'f' }, el('span', {}, label), el(props.tag || 'input', { name, ...props, tag: null, options: null }, props.options || []), hint && el('small', {}, hint));
export const check = (label, name, checked, hint, props = {}) => el('label', { cls: 'c' }, el('input', { type: 'checkbox', name, checked, ...props }), el('span', {}, label, hint && el('small', {}, hint)));
export const options = (list, cur) => list.map(([v, t]) => el('option', { value: v, selected: String(v) === String(cur) }, t));

/** Form gửi bất đồng bộ; lỗi hiện ngay trong form. */
export function form(kids, submit, onsubmit, cls = '') {
  const err = el('div', { cls: 'note err', role: 'alert', hidden: true });
  const b = el('button', { cls: `btn main ${cls}` }, submit);
  const f = el('form', {}, kids, err, b);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true; b.disabled = true;
    try { await onsubmit(Object.fromEntries(new FormData(f)), f); }
    catch (x) { err.textContent = x.message; err.hidden = false; }
    finally { b.disabled = false; }
  });
  return f;
}
export const formDialog = (title, kids, submit, fn, cls) => dialog(title, (close) => form(kids, submit, async (v, f) => { await fn(v, f); close(); }, cls));
export const confirmDialog = (title, text, submit, fn) => formDialog(title, el('p', {}, text), submit, fn, 'bad');

/** Trên điện thoại bảng đổi thành thẻ: mỗi ô mang theo tên cột, ô đầu tiên là tiêu đề thẻ. */
export function table(heads, rows) {
  const names = heads.map((h) => (h instanceof Node ? '' : h.replace('>', '')));
  for (const row of rows) {
    let lead = false;
    [...row.cells].forEach((c, i) => {
      if (c.querySelector(':scope>input[type=checkbox]')) return c.classList.add('pick');
      if (!lead) { lead = true; c.classList.add('lead'); }
      else if (names[i]) c.dataset.l = names[i];
      else c.classList.add('do');
      if (c.textContent === '–') c.classList.add('nil');
      const v = el('div', { cls: 'v' });
      v.append(...c.childNodes);
      c.append(v);
    });
  }
  return el('div', { cls: 'tw' }, el('table', {}, el('thead', {}, el('tr', {}, heads.map((h, i) => (h instanceof Node ? h : el('th', { cls: h.endsWith('>') ? 'r' : '' }, names[i]))))), el('tbody', {}, rows)));
}
export const tr = (...cells) => el('tr', {}, cells.map((c) => (c instanceof HTMLTableCellElement ? c : el('td', {}, c))));
export const right = (...k) => el('td', { cls: 'r num' }, k);
export const empty = (title, text, action, ic = 'folder') => el('div', { cls: 'panel empty' }, el('span', { cls: 'spot' }, icon(ic)), el('h2', {}, title), el('p', { cls: 'mute' }, text), action);
export const meter = (used, total, warn = true) => {
  const p = Math.min(100, (used / total) * 100);
  return el('div', { cls: `meter ${warn && p > 90 ? 'hot' : ''}`, role: 'progressbar', 'aria-valuenow': Math.round(p), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Dung lượng đã dùng' }, el('i', { style: `width:${p}%` }));
};
export const stat = (label, value, ic) => el('div', {}, ic && icon(ic), el('span', { cls: 'mute small' }, label), el('b', {}, value));
/** Ô tên có icon đứng trước, dùng ở cột đầu của bảng. */
export const lead = (ic, ...k) => el('td', { cls: 'name' }, el('div', { cls: 'lead-i' }, icon(ic), el('div', {}, ...k)));
