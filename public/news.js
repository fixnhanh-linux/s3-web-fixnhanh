import { btn, dialog, el } from './ui.js';
import { icon } from './icons.js';
import { inApp } from './install.js';
/* Báo bản mới của trang. Mỗi lần đưa bản mới lên thì sửa news.json: đổi version và ghi những gì người dùng thấy được. */
let mine, bar, busy = false;
const read = async () => { const r = await fetch('/news.json', { cache: 'no-store' }); if (!r.ok) throw new Error('news'); return r.json(); };
const list = (n) => el('ul', { cls: 'fresh-list' }, n.items.map((t) => el('li', {}, icon('check'), el('span', {}, t))));

/** Bản mới lên trong lúc app đang mở. */
function offer(n) {
  if (bar?.dataset.v === n.version) return;
  bar?.remove();
  bar = document.body.appendChild(el('div', { cls: 'fresh', role: 'status' }, el('div', { cls: 'grow' }, el('b', {}, 'Có bản mới'), el('div', { cls: 'small' }, n.items[0])),
    btn('Cập nhật', () => location.reload(), 'main sm'), btn(icon('x'), () => { bar.hidden = true; }, 'ghost sm x', { 'aria-label': 'Để sau', title: 'Để sau' })));
  bar.dataset.v = n.version;
}

/** Gọi lúc mở trang, sau khi đăng nhập, và lúc quay lại app. */
export async function checkNews(signedIn) {
  if (busy) return;
  busy = true;
  try {
    const n = await read();
    mine ??= n.version;
    if (n.version !== mine) return offer(n);
    // Mở lại từ biểu tượng sau khi trang đổi bản: kể có gì mới, mỗi bản một lần.
    if (!signedIn || !inApp() || localStorage.news === n.version || document.querySelector('dialog[open]') || document.documentElement.classList.contains('boot')) return;
    localStorage.news = n.version;
    dialog('Đã cập nhật bản mới', (close) => [list(n), btn('Dùng ngay', close, 'main')]);
  } catch { /* mất mạng thì lần sau hỏi lại */ } finally { busy = false; }
}
