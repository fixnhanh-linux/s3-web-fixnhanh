import { icon } from './icons.js';
import { api, btn, check, confirmDialog, copy, date, dialog, el, empty, field, form, formDialog, lead, meter, num, options, right, save, secret, size, stat, table, toast, tr } from './ui.js';
import { bucketPage, bucketsPage, createBucket, leaveFiles } from './files.js';
import { adminPages } from './admin.js';
import { checkNews } from './news.js';
import { photosPage } from './photos.js';
import { getTool, sendTool } from './drops.js';
import { demoStore, desktopPage } from './chup.js';
import { inApp, installBtn } from './install.js';
import { boxesPage, fileHref, folderPage, insightsPage, notifications, palette, sendPage } from './extras.js';

export const state = { cfg: null, me: null };
const app = document.getElementById('app');
export const loadConfig = async () => { state.cfg = await api('GET', '/config'); window.setColor(state.cfg.color.main, state.cfg.color.mark); localStorage.siteName = state.cfg.siteName; };
export async function refreshMe() { state.me = await api('GET', '/me'); drawQuota(); }
export function go(url, replace) { history[replace || url === location.pathname + location.search ? 'replaceState' : 'pushState'](null, '', url); return render(); }

addEventListener('popstate', () => render());
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/"]');
  if (!a || a.target || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault(); go(a.getAttribute('href')); scrollTo(0, 0);
});

const MARK = '<svg viewBox="8 10 48 44" width="38" height="35" fill="none" stroke-width="10" stroke-linecap="round" aria-hidden="true"><path d="M23 18H50" stroke="currentColor"/><path d="M18.5 32H38" style="stroke:var(--mark)"/><path d="M14 46H22" stroke="currentColor"/></svg>';
const brand = () => {
  const mark = el('span', { cls: 'mk' });
  mark.innerHTML = MARK;
  const [, name, s3] = /^(.*?)(\s+S3)?$/.exec(state.cfg.siteName);
  return el('a', { cls: 'brand', href: '/' }, mark, el('span', {}, name, s3 && el('em', {}, 'S3')));
};
const themeBtn = (small) => btn([icon('theme'), !small && 'Sáng / tối'].filter(Boolean), () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = localStorage.theme = t; }, 'ghost sm', { title: 'Sáng / tối', 'aria-label': 'Sáng / tối' });

const logoutBtn = () => btn([icon('logout'), 'Đăng xuất'], async () => { await api('POST', '/logout'); location.href = '/'; }, 'sm');

/* ================= Khung trang ================= */
export const ICON = { '/': 'home', '/buckets': 'bucket', '/keys': 'key', '/shares': 'share', '/gui': 'up', '/chup': 'camera', '/admin/drops': 'up', '/boxes': 'inbox', '/anh-iphone': 'camera', '/insights': 'chart', '/connect': 'plug', '/plans': 'plan', '/account': 'user',
  '/admin': 'home', '/admin/users': 'users', '/admin/buckets': 'bucket', '/admin/plans': 'plan', '/admin/reports': 'flag', '/admin/broadcast': 'send', '/admin/push': 'phone', '/admin/logs': 'list', '/admin/system': 'server', '/admin/disks': 'disk', '/admin/guard': 'shield', '/admin/settings': 'gear', '/admin/account': 'user' };
const NAV = [['/', 'Tổng quan'], ['/buckets', 'Bucket'], ['/keys', 'Access key'], ['/gui', 'Gửi file'], ['/chup', 'App Windows'], ['/shares', 'Chia sẻ'], ['/boxes', 'Nhận file'], ['/anh-iphone', 'Sao lưu ảnh iPhone'], ['/insights', 'Phân tích'], ['/connect', 'Kết nối'], ['/plans', 'Gói'], ['/account', 'Tài khoản']];
const ADMIN = [['/admin', 'Tổng quan'], ['/admin/account', 'Tài khoản'], ['/admin/users', 'Khách hàng', ['user'], 'signups'], ['/admin/buckets', 'Lưu trữ', ['bucket', 'keys', 'shares', 'boxes']], ['/admin/drops', 'Gửi file'], ['/admin/plans', 'Gói', ['requests'], 'requests'], ['/admin/reports', 'Vi phạm', [], 'reports'], ['/admin/broadcast', 'Thông báo'], ['/admin/logs', 'Nhật ký'], ['/admin/system', 'Máy chủ', [], 'updates'], ['/admin/disks', 'Ổ đĩa, RAID'], ['/admin/guard', 'Chống phá'], ['/admin/push', 'Báo về điện thoại'], ['/admin/settings', 'Cài đặt']];
export const PAGES = () => [...NAV, ['/activity', 'Hoạt động'], ...(state.me.user.role === 'admin' ? [...ADMIN.filter(([h]) => h !== '/admin/account').map(([h, t]) => [h, `Quản trị: ${t}`]), ['/admin/keys', 'Quản trị: Access key'], ['/admin/shares', 'Quản trị: Liên kết'], ['/admin/boxes', 'Quản trị: Hộp nhận file'], ['/admin/requests', 'Quản trị: Yêu cầu nâng gói']] : [])];
/* Menu dọc trên máy tính, chia theo việc. */
const GROUPS = { user: [['', ['/']], ['Lưu trữ', ['/buckets', '/keys', '/anh-iphone', '/connect', '/insights']], ['Chia sẻ', ['/gui', '/shares', '/boxes', '/chup']], ['Của bạn', ['/plans', '/account']]],
  admin: [['', ['/admin', '/admin/account']], ['Khách hàng', ['/admin/users', '/admin/plans', '/admin/reports', '/admin/broadcast']], ['Dữ liệu', ['/admin/buckets', '/admin/drops']], ['Hệ thống', ['/admin/logs', '/admin/system', '/admin/guard', '/admin/disks', '/admin/push', '/admin/settings']]] };
/* Thanh dưới của điện thoại: 4 mục hay dùng, còn lại nằm trong Menu. */
const DOCK = { user: ['/', '/buckets', '/shares', '/keys'], admin: ['/admin', '/admin/users', '/admin/buckets', '/admin/plans'] };
let quotaBox, bell;
function drawQuota() {
  if (!quotaBox || !state.me?.user) return;
  const { usage, plan, unread } = state.me;
  bell.setAttribute('aria-label', unread ? `Thông báo, ${unread} chưa đọc` : 'Thông báo');
  bell.replaceChildren(icon('bell'), el('span', { cls: 'hide-s' }, 'Thông báo'), ...(unread ? [el('span', { cls: 'badge' }, String(unread))] : []));
  quotaBox.replaceChildren(el('span', { cls: 'row between' }, el('b', {}, `Gói ${plan.name}`), el('span', { cls: 'small num' }, `${size(usage.bytes)} / ${size(plan.quota_bytes)}`)), meter(usage.bytes, plan.quota_bytes));
}
function shell(content) {
  const path = location.pathname;
  const inAdmin = path.startsWith('/admin') && state.me.user.role === 'admin';
  const todo = state.me.todo || {};
  const badge = (n) => n > 0 && el('span', { cls: 'badge' }, String(n));
  const active = ([h, , also = []]) => path === h || (h === '/buckets' && path.startsWith('/b/')) || (inAdmin && also.includes(path.split('/')[2]));
  const nav = (x) => { const on = active(x); return el('a', { cls: on ? 'on' : '', href: x[0], 'aria-current': on && 'page' }, icon(ICON[x[0]]), el('span', {}, x[1]), badge(todo[x[3]])); };
  const items = inAdmin ? ADMIN : NAV.filter(([h]) => (h !== '/boxes' || state.cfg.features.boxes) && (h !== '/gui' || state.cfg.drops.mode !== 'off') && (h !== '/chup' || state.cfg.desktop || state.cfg.desktopStore));
  const swap = () => state.me.user.role === 'admin' && el('a', { cls: 'swap', href: inAdmin ? '/' : '/admin' }, inAdmin ? [icon('bucket'), 'Kho của tôi'] : [icon('shield'), 'Quản trị', badge((todo.signups || 0) + (todo.requests || 0) + (todo.reports || 0) + (todo.updates || 0))]);
  quotaBox = el('a', { cls: 'quota', href: '/plans', title: 'Xem gói lưu trữ' });
  bell = btn([icon('bell'), el('span', { cls: 'hide-s' }, 'Thông báo')], notifications, 'sm', { title: 'Thông báo', 'aria-label': 'Thông báo' });
  const side = el('aside', { cls: 'side' }, brand(),
    el('nav', { 'aria-label': 'Điều hướng' }, GROUPS[inAdmin ? 'admin' : 'user'].map(([t, l]) => { const k = items.filter(([h]) => l.includes(h)); return k.length > 0 && el('div', {}, t && el('h2', {}, t), k.map(nav)); })), el('div', { cls: 'low' }, swap(), quotaBox));
  app.replaceChildren(side, el('header', { cls: 'band' },
    el('div', { cls: 'top wrap' }, brand(), btn([icon('search'), el('span', { cls: 'hide-s' }, 'Tìm file, trang, thao tác'), el('kbd', { cls: 'hide-s' }, 'Ctrl K')], palette, 'sm find', { title: 'Ctrl+K', 'aria-label': 'Tìm nhanh' }), el('div', { cls: 'row' }, bell, el('span', { cls: 'hide-s' }, themeBtn(true)),
      el('span', { cls: 'hide-s' }, logoutBtn())))),
  el('main', { cls: 'wrap' }, state.cfg.maintenance && el('div', { cls: 'note' }, 'Web đang ở chế độ bảo trì. Chỉ quản trị viên vào được. ', el('a', { href: '/admin/settings' }, 'Mở cài đặt')), state.cfg.announcement && el('div', { cls: 'note' }, state.cfg.announcement),
    state.me.user.overQuota && el('div', { cls: 'note err' }, 'Bạn đã dùng hết dung lượng. Access key tạm mất quyền ghi cho tới khi bạn xoá bớt file hoặc được nâng gói.'), ...content));
  const dock = DOCK[inAdmin ? 'admin' : 'user'];
  const rest = items.filter(([h]) => !dock.includes(h));
  const menu = () => dialog('Menu', (close) => {
    const list = el('nav', { cls: 'more', 'aria-label': 'Các mục khác' }, rest.map(nav), swap());
    list.addEventListener('click', (e) => e.target.closest('a') && close());
    return [list, el('div', { cls: 'row' }, themeBtn(), installBtn('sm'), logoutBtn())];
  });
  const others = rest.some(active);
  app.append(el('nav', { cls: 'dock', 'aria-label': 'Điều hướng nhanh' }, dock.map((h) => nav(items.find((x) => x[0] === h))),
    el('button', { type: 'button', cls: others ? 'on' : '', 'aria-haspopup': 'dialog', onclick: menu }, icon('more'), el('span', {}, 'Menu'), badge(rest.reduce((n, x) => n + (todo[x[3]] || 0), 0)))));
  drawQuota();
}

/* ================= Trang công khai ================= */
const planCard = (p, extra) => el('div', { cls: 'panel plan' }, el('h3', {}, p.name), el('b', { cls: 'q' }, size(p.quota_bytes)), el('p', { cls: 'mute' }, p.description), el('ul', {}, el('li', {}, `Tối đa ${size(p.max_file_bytes)} mỗi file`), el('li', {}, `${p.max_buckets} bucket`), el('li', {}, `${p.max_keys} access key`)), extra);
/** Đoạn mã kết nối theo từng công cụ, dùng ở trang chủ và trang Kết nối. */
function codeTabs(b) {
  const { s3Url: u, region: rg } = state.cfg;
  const code = {
    'aws-cli': `aws configure set aws_access_key_id ACCESS_KEY\naws configure set aws_secret_access_key SECRET_KEY\naws configure set region ${rg}\n\naws s3 ls s3://${b}/ --endpoint-url ${u}\naws s3 cp ./file.zip s3://${b}/ --endpoint-url ${u}\naws s3 sync ./thu-muc s3://${b}/thu-muc --endpoint-url ${u}`,
    rclone: `# ~/.config/rclone/rclone.conf\n[khos3]\ntype = s3\nprovider = Minio\naccess_key_id = ACCESS_KEY\nsecret_access_key = SECRET_KEY\nendpoint = ${u}\nregion = ${rg}\nno_check_bucket = true\n\n# Dùng thử\nrclone ls khos3:${b}\nrclone sync ./thu-muc khos3:${b}/thu-muc`,
    'Node.js': `import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';\n\nconst s3 = new S3Client({\n  endpoint: '${u}',\n  region: '${rg}',\n  forcePathStyle: true,\n  credentials: { accessKeyId: 'ACCESS_KEY', secretAccessKey: 'SECRET_KEY' },\n});\nawait s3.send(new PutObjectCommand({ Bucket: '${b}', Key: 'hello.txt', Body: 'Xin chào' }));`,
    Python: `import boto3\nfrom botocore.config import Config\n\ns3 = boto3.client(\n    "s3",\n    endpoint_url="${u}",\n    region_name="${rg}",\n    aws_access_key_id="ACCESS_KEY",\n    aws_secret_access_key="SECRET_KEY",\n    config=Config(s3={"addressing_style": "path"}),\n)\ns3.upload_file("file.zip", "${b}", "file.zip")`,
    Laravel: `# .env\nFILESYSTEM_DISK=s3\nAWS_ACCESS_KEY_ID=ACCESS_KEY\nAWS_SECRET_ACCESS_KEY=SECRET_KEY\nAWS_DEFAULT_REGION=${rg}\nAWS_BUCKET=${b}\nAWS_ENDPOINT=${u}\nAWS_USE_PATH_STYLE_ENDPOINT=true`,
  };
  const pre = el('pre'), tabs = el('div', { cls: 'tabs' });
  const show = (k) => { pre.textContent = code[k]; for (const t of tabs.children) t.classList.toggle('on', t.textContent === k); };
  tabs.append(...Object.keys(code).map((k) => el('button', { type: 'button', onclick: () => show(k) }, k)));
  show('aws-cli');
  return { tabs, pre, copy: () => copy(pre.textContent) };
}
/* Hai hình minh hoạ vẽ bằng HTML, ăn theo màu của trang. */
const demoSend = () => el('div', { cls: 'demo send', 'aria-hidden': 'true' }, el('div', { cls: 'sheet' }, el('div', {}, el('span', { cls: 'ico' }, 'mp4'), el('b', {}, 'gioi-thieu.mp4'), el('span', { cls: 'num' }, '48 MB')), el('div', { cls: 'meter' }, el('i', { style: 'width:100%' }))),
  el('div', { cls: 'sheet link' }, el('span', {}, `${location.host}/g/k7Qm2xV9`), el('b', {}, 'Đã chép')));
export const demoShot = () => el('div', { cls: 'demo shot', 'aria-hidden': 'true' }, el('div', { cls: 'sel' }, el('i'), el('i'), el('i'), el('i'), el('span', { cls: 'mark' })), el('div', { cls: 'bar' }, el('i'), el('i', { cls: 'round' }), el('i', { cls: 'line' }), el('i', { cls: 'dot' }), el('b', {}, 'Lấy link')));
const demoFiles = () => el('div', { cls: 'win', 'aria-hidden': 'true' }, el('div', { cls: 'bar2' }, el('b', {}, 'anh-san-pham'), el('span', {}, icon('up'), 'Tải file lên')),
  el('div', { cls: 'tiles' }, [['folder', 'Bộ sưu tập', 'd'], ['', 'bien-xanh.jpg', 'p1'], ['', 'hoang-hon.jpg', 'p2'], ['', 'doi-che.jpg', 'p3'], ['file', 'bao-gia.pdf', ''], ['file', 'sao-luu.zip', '']].map(([i, n, k]) => el('div', { cls: k }, el('i', {}, i && icon(i)), el('span', {}, n)))),
  el('div', { cls: 'tip' }, icon('link'), 'Đã chép liên kết chia sẻ'));
function landing() {
  const c = state.cfg;
  const free = c.plans.find((p) => p.is_default);
  const f = (i, t, d) => el('div', {}, icon(i), el('div', {}, el('h3', {}, t), el('p', {}, d)));
  const show = (t, d, demo, go, cls = '') => el('article', { cls: `show ${cls}` }, el('div', { cls: 'stack' }, el('h3', {}, t), el('p', {}, d), el('div', {}, go)), demo);
  const code = codeTabs('ten-bucket');
  app.replaceChildren(el('div', { cls: 'land' },
    el('div', { cls: 'band' },
      el('header', { cls: 'top wrap' }, brand(), el('div', { cls: 'row' }, el('nav', { cls: 'hide-s links', 'aria-label': 'Trang công khai' }, c.drops.mode === 'all' && el('a', { href: '/gui' }, 'Gửi file'), (c.desktop || c.desktopStore) && el('a', { href: '/chup' }, 'App Windows')), el('span', { cls: 'hide-s' }, themeBtn(true)), el('a', { cls: 'btn', href: '/login' }, icon('login'), 'Đăng nhập'))),
      el('div', { cls: 'hero wrap' }, el('div', { cls: 'stack', style: 'gap:26px' }, el('h1', {}, `${size(free.quota_bytes)} lưu trữ S3, miễn phí`), el('p', {}, 'Kéo file vào trình duyệt, hoặc nối ứng dụng của bạn bằng thư viện S3 sẵn có.'),
        el('div', { cls: 'row' }, c.registration ? el('a', { cls: 'btn hot', href: '/register' }, 'Tạo tài khoản') : el('span', { cls: 'tag' }, 'Đang tạm đóng đăng ký'), c.drops.mode === 'all' && el('a', { cls: 'btn', href: '/gui' }, icon('up'), 'Gửi file ngay'))),
      demoFiles())),
    el('div', { cls: 'wrap' }, el('div', { cls: 'plans lift' }, c.plans.map((p) => planCard(p, el('span', { cls: `tag ${p.is_default ? 'on' : ''}` }, p.is_default ? 'Dùng ngay' : 'Cần duyệt, vẫn miễn phí')))),
      el('section', {}, el('h2', {}, 'Làm được gì'),
        el('div', { cls: 'shows' },
          c.drops.mode !== 'off' && show('Gửi file nhanh', `Tải file lên và lấy liên kết trong một bước${c.drops.mode === 'all' ? ', không cần tài khoản' : ''}. ${c.drops.keep ? 'Liên kết tự hết hạn.' : 'File tự xoá khi hết hạn.'}`, demoSend(), el('a', { cls: 'btn hot', href: '/gui' }, icon('up'), 'Gửi file'), 'lead'),
          c.desktop && show('Chụp màn hình trên Windows', 'Kéo chọn vùng, thả tay là vẽ, chép hoặc lấy liên kết ngay tại chỗ.', demoShot(), el('a', { cls: 'btn main', href: '/chup' }, icon('camera'), 'Xem app')),
          c.desktopStore && show('Mở kho như một thư mục trên máy', 'App Windows để duyệt kho: kéo file vào để tải lên, kéo ra để tải về.', demoStore(), el('a', { cls: 'btn main', href: '/chup' }, icon('bucket'), 'Xem app'), 'wide')),
        el('div', { cls: 'able panel' },
          f('list', 'Quản lý file trên web', 'Kéo thả cả thư mục, xem trước ảnh, video, PDF và tải nhiều file dạng ZIP.'),
          f('share', 'Chia sẻ có kiểm soát', 'Gửi file hoặc thư mục kèm mã QR. Đặt mật khẩu, thời hạn và số lượt tải.'),
          f('key', 'Access key từng ứng dụng', 'Giới hạn theo bucket, chỉ đọc hoặc đọc ghi, tắt được ngay khi lộ.'),
          f('inbox', 'Hộp nhận file', 'Người khác gửi file vào kho của bạn qua một liên kết, không cần tài khoản.'),
          f('link', 'Nhập từ URL', 'Dán đường dẫn, máy chủ tự tải file về kho giúp bạn.'),
          f('chart', 'Tìm file trùng', 'Xem loại file nào chiếm chỗ nhất và dọn các bản trùng.'),
          f('undo', 'Khôi phục file đã xoá', 'Bật lưu phiên bản để lấy lại file lỡ xoá hoặc bị ghi đè.'),
          f('clock', 'Tự dọn dẹp', 'Đặt số ngày để bucket tự xoá file cũ, hợp với log và bản sao lưu.'),
          f('shield', 'Bảo vệ tài khoản', 'Xác thực 2 bước, thu hồi thiết bị đang đăng nhập, nhật ký hoạt động.'))),
      el('section', { cls: 'two dev' }, el('div', { cls: 'stack', style: 'gap:16px' }, el('h2', {}, 'Dùng công cụ bạn đã quen'), el('p', { cls: 'mute' }, 'Chọn công cụ, chép đoạn mã rồi thay bằng key của bạn.'), code.tabs), el('div', { cls: 'codebox' }, code.pre, btn('Sao chép', code.copy, 'sm'))),
      (c.contact || c.terms) && el('footer', { cls: 'foot row' }, c.contact && el('span', { cls: 'break' }, `Liên hệ: ${c.contact}`), c.terms && el('a', { href: '/dieu-khoan' }, 'Điều khoản sử dụng')))));
}
/** Trang một khung ở giữa. `title` là chữ, hoặc [icon, chữ]. */
const card = (title, ...k) => {
  const [ic, text] = Array.isArray(title) ? title : ['', title];
  app.replaceChildren(el('div', { cls: 'center' }, el('div', { cls: 'card' }, brand(), el('main', { cls: 'panel stack' }, ic && el('span', { cls: 'spot' }, icon(ic)), el('h1', { cls: 'break' }, text), ...k))));
};
/** Trang đăng nhập và đăng ký: bên trái giới thiệu, bên phải là form. */
const gate = (title, ...k) => app.replaceChildren(el('div', { cls: 'gate' }, el('div', { cls: 'pitch' }, brand(), el('div', { cls: 'stack' }, el('p', { cls: 'say' }, 'Kho file của bạn, mở được ở mọi nơi'), el('ul', {}, [['folder', 'Tải lên, xem trước và chia sẻ ngay trên trình duyệt'], ['key', 'Nối ứng dụng bằng thư viện S3 có sẵn'], ['shield', 'Bảo vệ bằng xác thực 2 bước']].map(([i, t]) => el('li', {}, icon(i), t)))), demoSend()),
  el('main', {}, el('div', { cls: 'stack' }, brand(), el('h1', {}, title), ...k))));
const home = () => (state.me.user.role === 'admin' ? '/admin' : '/');
/** Vào đúng trang người dùng định mở trước khi bị hỏi đăng nhập, không có thì vào khu của mình. */
const enter = async () => {
  await refreshMe();
  setTimeout(news, 1200);
  const next = state.next;
  state.next = null;
  go(next && (state.me.user.role === 'admin' || !next.startsWith('/admin')) ? next : home(), true);
};
const askLogin = () => { state.next = location.pathname + location.search; return go(location.pathname.startsWith('/admin') ? '/login/admin' : '/login', true); };
/** Tài khoản khách mở trang quản trị: nói rõ lý do và cho đổi tài khoản, đăng nhập xong quay lại đúng trang này. */
const notAdmin = () => [empty('Trang này chỉ dành cho quản trị viên', `Bạn đang đăng nhập bằng tài khoản khách ${state.me.user.email}. Hãy đổi sang tài khoản quản trị để mở.`,
  btn('Đăng nhập quản trị', async () => { await api('POST', '/logout'); state.me = { user: null }; await askLogin(); }, 'main'), 'shield')];
const pw = (label, name, ac, hint) => field(label, name, { type: 'password', required: true, minlength: ac === 'new-password' ? 8 : 1, autocomplete: ac }, hint);

const report = (token, base = '/public/shares') => btn('Báo cáo vi phạm', () => formDialog('Báo cáo vi phạm', [field('File này có vấn đề gì?', 'reason', { tag: 'textarea', required: true, minlength: 5 }), field('Cách liên hệ với bạn', 'contact', { placeholder: 'Không bắt buộc' })], 'Gửi báo cáo', async (v) => { await api('POST', `${base}/${token}/report`, v); toast('Đã gửi báo cáo'); }), 'ghost sm');
/** Khung trang cho người không đăng nhập: chỉ có logo và nút bên phải. */
const plain = (k, right) => app.replaceChildren(el('header', { cls: 'band' }, el('div', { cls: 'top wrap' }, brand(), right)), el('main', { cls: 'wrap' }, k));
const pub = {
  g: (token) => getTool(token, (k) => plain(k, state.cfg.drops.mode !== 'off' && el('a', { cls: 'btn sm', href: '/gui' }, icon('up'), 'Gửi file')), card, report(token, '/public/drops')),
  nhan: (token) => sendPage(token, card),
  login(portal) {
    const admin = portal === 'admin';
    const code = el('div', { hidden: true }, field('Mã xác thực 2 bước', 'code', { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 7 }, 'Mã 6 số trong ứng dụng xác thực.'));
    const tab = (href, text, on) => el('a', { href, 'aria-current': on && 'page' }, icon(href === '/login' ? 'user' : 'shield'), text);
    gate(admin ? 'Đăng nhập quản trị' : 'Đăng nhập khách hàng',
      el('nav', { cls: 'portal', 'aria-label': 'Chọn loại tài khoản' }, tab('/login', 'Khách hàng', !admin), tab('/login/admin', 'Quản trị', admin)),
      el('p', { cls: 'mute' }, admin ? 'Quản lý người dùng, gói lưu trữ và toàn hệ thống.' : 'Quản lý bucket, file và access key của bạn.'),
      form([field('Email', 'email', { type: 'email', required: true, autocomplete: 'email', autofocus: true }), pw('Mật khẩu', 'password', 'current-password'), code], admin ? 'Vào trang quản trị' : 'Đăng nhập', async (v) => {
        const r = await api('POST', '/login', { ...v, portal: admin ? 'admin' : 'user' });
        if (r.need2fa) { code.hidden = false; code.querySelector('input').focus(); return; }
        await enter();
      }), el('div', { cls: 'row between' }, !admin && state.cfg.registration && el('a', { href: '/register' }, 'Tạo tài khoản'), state.cfg.mail && el('a', { href: '/forgot' }, 'Quên mật khẩu')));
  },
  register() {
    if (!state.cfg.registration) return card(['user', 'Đang tạm đóng đăng ký'], el('a', { href: '/login' }, 'Đăng nhập'));
    gate('Tạo tài khoản', form([field('Tên', 'name', { required: true, maxlength: 80, autocomplete: 'name' }), field('Email', 'email', { type: 'email', required: true, autocomplete: 'email' }), pw('Mật khẩu', 'password', 'new-password', 'Ít nhất 8 ký tự.')], 'Tạo tài khoản', async (v) => {
      const r = await api('POST', '/register', v);
      if (r.needApproval && !r.needVerify) return card(['clock', 'Đã gửi đăng ký'], el('p', {}, 'Quản trị viên sẽ duyệt tài khoản của bạn. Khi được duyệt, bạn đăng nhập bằng email và mật khẩu vừa tạo.'), el('a', { href: '/login' }, 'Về trang đăng nhập'));
      if (r.needVerify) return card(['mail', 'Kiểm tra hộp thư'], el('p', {}, `Chúng tôi đã gửi liên kết kích hoạt tới ${v.email}.${r.needApproval ? ' Sau khi kích hoạt, tài khoản cần quản trị viên duyệt.' : ''}`), el('a', { href: '/login' }, 'Đăng nhập'));
      await enter();
    }), state.cfg.terms && el('p', { cls: 'mute small' }, 'Tạo tài khoản nghĩa là bạn đồng ý với ', el('a', { href: '/dieu-khoan' }, 'điều khoản sử dụng'), '.'), el('a', { href: '/login' }, 'Đã có tài khoản? Đăng nhập'));
  },
  forgot() { card(['lock', 'Quên mật khẩu'], form(field('Email', 'email', { type: 'email', required: true }), 'Gửi liên kết', async (v) => { await api('POST', '/forgot', v); card(['mail', 'Kiểm tra hộp thư'], el('p', {}, 'Nếu email này có tài khoản, bạn sẽ nhận được liên kết đặt lại mật khẩu.')); }), el('a', { href: '/login' }, 'Về trang đăng nhập')); },
  reset(token) { card(['lock', 'Đặt mật khẩu mới'], form(pw('Mật khẩu mới', 'password', 'new-password', 'Ít nhất 8 ký tự.'), 'Đổi mật khẩu', async (v) => { await api('POST', '/reset', { ...v, token }); toast('Đã đổi mật khẩu'); go('/login', true); })); },
  verify(token) { card(['mail', 'Xác minh email'], el('p', {}, 'Bấm nút dưới đây để kích hoạt tài khoản.'), form([], 'Kích hoạt', async () => { await api('POST', '/verify', { token }); toast('Đã kích hoạt, mời bạn đăng nhập'); go('/login', true); })); },
  async s(token) {
    let i;
    try { i = await api('GET', `/public/shares/${token}`); } catch (e) { return card(['link', 'Không mở được liên kết'], el('p', {}, e.message)); }
    if (i.folder) {
      const frame = (k) => plain(k, report(token));
      try {
        const unlock = await folderPage(token, i, frame);
        if (unlock) card(['lock', 'Thư mục có mật khẩu'], el('p', { cls: 'mute' }, `${i.owner} đã đặt mật khẩu cho thư mục này.`), form(pw('Mật khẩu', 'password', 'off'), 'Mở thư mục', (v) => unlock(v.password)));
      } catch (e) { card(['link', 'Không mở được liên kết'], el('p', {}, e.message)); }
      return;
    }
    card(i.needPassword ? ['lock', 'File có mật khẩu'] : ['file', i.name], el('p', { cls: 'mute' }, i.needPassword ? `${i.owner} đã đặt mật khẩu cho file này.` : `${size(i.size)}, chia sẻ bởi ${i.owner}${i.expiresAt ? `, hết hạn ${date(i.expiresAt)}` : ''}`),
      form(i.needPassword ? pw('Mật khẩu', 'password', 'off') : [], [icon('save'), 'Tải xuống'], async (v) => { save((await api('POST', `/public/shares/${token}/download`, v)).url); }),
      el('div', {}, report(token)));
  },
};

/* ================= Trang trong tài khoản ================= */
const dm = (d) => d.split('-').slice(1).reverse().join('/');
export function chart(rows, get = (r) => r.bytes, fmt = size, label = 'Dung lượng theo ngày', W = 900) {
  if (rows.length < 2) return el('p', { cls: 'mute' }, 'Biểu đồ sẽ hiện khi có số liệu từ 2 ngày trở lên.');
  const H = 170, max = Math.max(...rows.map(get), 1);
  const x = (i) => 8 + (i / (rows.length - 1)) * (W - 16), y = (b) => H - 24 - (b / max) * (H - 50);
  const pts = rows.map((r, i) => `${x(i)},${y(get(r))}`).join(' ');
  const s = document.createElement('div');
  s.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><polygon points="8,${H - 24} ${pts} ${W - 8},${H - 24}" fill="var(--soft)"/><polyline points="${pts}" fill="none" stroke="var(--brand)" stroke-width="2.5"/>${rows.map((r, i) => `<circle cx="${x(i)}" cy="${y(get(r))}" r="${rows.length > 12 && i < rows.length - 1 ? 7 : 4}" fill="${rows.length > 12 && i < rows.length - 1 ? 'transparent' : 'var(--brand)'}"><title>${r.day}: ${fmt(get(r))}</title></circle>`).join('')}<text x="8" y="14">Cao nhất ${fmt(Math.max(...rows.map(get)))}</text><text x="8" y="${H - 6}">${dm(rows[0].day)}</text><text x="${W - 8}" y="${H - 6}" text-anchor="end">${dm(rows.at(-1).day)}</text></svg>`;
  return s.firstChild;
}
export const LOG = { 'admin.update': 'Bấm cập nhật trang', 'admin.machine': 'Điều khiển máy chủ', 'admin.guard': 'Chỉnh chống phá', 'admin.guard-block': 'Chặn địa chỉ', 'admin.guard-unblock': 'Bỏ chặn địa chỉ', 'photo.link': 'Bật sao lưu ảnh iPhone', 'box.virus': 'Chặn file gửi vào hộp', 'admin.box-file-remove': 'Xoá file cách ly', 'drop.virus': 'Chặn file có virus', 'admin.virus-allow': 'Cho phép file bị chặn', 'admin.virus-rescan': 'Quét lại file', 'drop.create': 'Gửi file nhanh', 'drop.delete': 'Xoá file gửi nhanh', 'admin.drop-remove': 'Gỡ file gửi nhanh', 'admin.ip-block': 'Chặn IP gửi file', 'admin.ip-unblock': 'Bỏ chặn IP', register: 'Tạo tài khoản', login: 'Đăng nhập', 'password.reset': 'Đặt lại mật khẩu', 'password.change': 'Đổi mật khẩu', '2fa.enable': 'Bật xác thực 2 bước', '2fa.disable': 'Tắt xác thực 2 bước', 'plan.request': 'Xin nâng gói', 'bucket.create': 'Tạo bucket', 'bucket.update': 'Sửa bucket', 'bucket.delete': 'Xoá bucket', 'file.upload': 'Tải lên', 'file.delete': 'Xoá file', 'file.move': 'Di chuyển', 'file.copy': 'Sao chép', 'file.rename': 'Đổi tên', 'file.headers': 'Sửa headers của file', 'file.tags': 'Sửa thẻ của file', 'file.restore': 'Khôi phục', 'trash.purge': 'Dọn thùng rác', 'key.create': 'Tạo key', 'key.enable': 'Bật key', 'key.disable': 'Tắt key', 'key.delete': 'Xoá key', 'share.create': 'Chia sẻ', 'file.import': 'Nhập từ URL', 'box.create': 'Tạo hộp nhận file', 'box.receive': 'Nhận file', 'account.delete': 'Tự xoá tài khoản',
  'admin.user-create': 'Thêm khách hàng', 'admin.delete-user': 'Xoá khách hàng', 'admin.ban': 'Khoá tài khoản', 'admin.unban': 'Duyệt / mở khoá', 'admin.role': 'Đổi quyền', 'admin.plan': 'Đổi gói', 'admin.quota': 'Đặt hạn mức riêng', 'admin.email': 'Đổi email khách', 'admin.password': 'Đặt mật khẩu cho khách', 'admin.2fa-off': 'Tắt 2 bước cho khách', 'admin.kick': 'Đăng xuất khách', 'admin.notify': 'Gửi thông báo riêng', 'admin.broadcast': 'Gửi thông báo chung',
  'admin.bulk-ban': 'Khoá hàng loạt', 'admin.bulk-activate': 'Mở khoá hàng loạt', 'admin.bulk-plan': 'Đổi gói hàng loạt', 'admin.approve': 'Duyệt nâng gói', 'admin.reject': 'Từ chối nâng gói', 'admin.plan-create': 'Thêm gói', 'admin.plan-update': 'Sửa gói', 'admin.plan-delete': 'Xoá gói', 'admin.bucket-lock': 'Cấm công khai', 'admin.bucket-unlock': 'Bỏ cấm công khai', 'admin.bucket-delete': 'Xoá bucket của khách',
  'admin.file-view': 'Mở file của khách', 'admin.file-delete': 'Xoá file của khách', 'admin.key-lock': 'Khoá key của khách', 'admin.key-unlock': 'Mở khoá key', 'admin.key-delete': 'Xoá key của khách', 'admin.share-remove': 'Gỡ liên kết', 'admin.box-remove': 'Đóng hộp nhận file', 'admin.report-close': 'Bỏ qua báo cáo', 'admin.settings': 'Sửa cài đặt', 'admin.rescan': 'Đo lại dung lượng', 'admin.clean-uploads': 'Dọn tải lên dở', 'admin.backup': 'Tải bản sao lưu', 'admin.export': 'Xuất CSV' };
/** Một dòng hoạt động: icon, việc đã làm, thời điểm. */
const act = (x, ip) => el('li', {}, icon(ACT[x.action.split('.')[0]] || 'list'), el('div', { cls: 'grow' }, el('b', {}, LOG[x.action] || x.action), (x.detail || (ip && x.ip)) && el('div', { cls: 'mute small break' }, [x.detail, ip && x.ip && `từ ${x.ip}`].filter(Boolean).join(', '))), el('span', { cls: 'mute small num' }, date(x.created_at)));
const ACT = { login: 'login', register: 'user', key: 'key', share: 'share', box: 'inbox', file: 'up', bucket: 'bucket', drop: 'up', admin: 'shield' };

const pages = {
  async ''() {
    const [hist, logs, favs] = await Promise.all([api('GET', '/usage/history'), api('GET', '/logs'), api('GET', '/favorites')]);
    const { usage: u, plan: p, keys, user } = state.me;
    const c = state.cfg, of = (n, max) => `${n} / ${max}`;
    const quick = (ic, t, d, to) => el(typeof to === 'string' ? 'a' : 'button', typeof to === 'string' ? { href: to } : { type: 'button', onclick: to }, icon(ic), el('span', {}, el('b', {}, t), el('span', { cls: 'mute small' }, d)));
    return [el('h1', {}, `Chào ${user.name}`),
      el('div', { cls: 'dash' }, el('section', { cls: 'store' }, el('div', { cls: 'row between' }, el('h2', {}, 'Dung lượng'), el('a', { href: '/plans' }, `Gói ${p.name}`)),
        el('p', {}, el('b', {}, size(u.bytes)), ` trong ${size(p.quota_bytes)}`), meter(u.bytes, p.quota_bytes),
        el('dl', {}, [['File', num(u.objects)], ['Bucket', of(u.buckets, p.max_buckets)], ['Access key', of(keys, p.max_keys)], ['Mỗi file tối đa', size(p.max_file_bytes)]].map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v))))),
      el('div', { cls: 'quick' }, quick('bucket', 'Tạo bucket', 'Nơi chứa file của bạn', createBucket), c.drops.mode !== 'off' && quick('up', 'Gửi file', 'Tải lên và lấy liên kết', '/gui'), quick('key', 'Access key', 'Nối ứng dụng của bạn', '/keys'),
        c.desktop || c.desktopStore ? quick('camera', 'App Windows', 'Quản lý kho, chụp màn hình', '/chup') : quick('plug', 'Kết nối', 'Đoạn mã mẫu', '/connect'))),
      favs.length > 0 && el('div', { cls: 'stack' }, el('h2', {}, 'Đã ghim'), el('div', { cls: 'favs' }, favs.map((f) => el('a', { href: fileHref(f) }, icon(f.key.endsWith('/') ? 'folder' : 'file'), el('span', {}, el('b', {}, f.key.replace(/\/$/, '').split('/').pop()), el('span', { cls: 'mute small' }, f.bucket)))))),
      hist.length > 1 && el('div', { cls: 'panel stack' }, el('h2', {}, 'Dung lượng 30 ngày qua'), chart(hist)),
      el('div', { cls: 'panel stack' }, el('div', { cls: 'row between' }, el('h2', {}, 'Hoạt động gần đây'), el('a', { href: '/activity' }, 'Xem tất cả')), logs.length ? el('ul', { cls: 'acts' }, logs.slice(0, 6).map((x) => act(x))) : el('p', { cls: 'mute' }, 'Chưa có hoạt động nào.'))];
  },
  buckets: bucketsPage,
  gui: sendTool,
  chup: desktopPage,
  boxes: boxesPage,
  'anh-iphone': photosPage,
  insights: insightsPage,
  b: (name, params) => bucketPage(name, params),
  async keys() {
    const [list, buckets] = await Promise.all([api('GET', '/keys'), api('GET', '/buckets')]);
    const create = () => {
      const picks = el('div', { cls: 'stack', style: 'gap:8px', hidden: true }, buckets.map((b) => check(b.name, 'b', false, null, { value: b.name })));
      formDialog('Tạo access key', [field('Tên key', 'name', { required: true, maxlength: 60, placeholder: 'vd: Máy chủ sao lưu', autofocus: true }),
        field('Quyền', 'perm', { tag: 'select', options: options([['rw', 'Đọc và ghi'], ['ro', 'Chỉ đọc']]) }),
        field('Bucket', 'scope', { tag: 'select', options: options([['all', 'Mọi bucket, kể cả tạo sau này'], ['some', 'Chỉ các bucket được chọn']]), onchange: (e) => { picks.hidden = e.target.value === 'all'; } }), picks,
        field('Hết hạn sau', 'days', { tag: 'select', options: options([[0, 'Không hết hạn'], [7, '7 ngày'], [30, '30 ngày'], [90, '90 ngày'], [365, '1 năm']]) })],
      'Tạo key', async (v, f) => {
        const k = await api('POST', '/keys', { name: v.name, perm: v.perm, days: +v.days, buckets: v.scope === 'some' ? new FormData(f).getAll('b') : null });
        await refreshMe(); await go('/keys');
        dialog('Lưu key này ngay', [el('p', { cls: 'note' }, 'Secret key chỉ hiện một lần. Đóng cửa sổ là không xem lại được.'), secret('Access key', k.accessKey), secret('Secret key', k.secretKey), secret('Endpoint', state.cfg.s3Url), secret('Region', state.cfg.region)]);
      });
    };
    return [el('div', { cls: 'row between' }, el('h1', {}, 'Access key'), btn([icon('plus'), 'Tạo key'], create, 'main')), list.length ? table(['Tên', 'Quyền', 'Bucket', 'Hết hạn', '>'], list.map((k) => tr(
      lead('key', el('b', {}, k.name), el('div', {}, el('code', {}, k.accessKey))), el('div', { cls: 'row' }, el('span', { cls: 'tag' }, k.perm === 'rw' ? 'Đọc, ghi' : 'Chỉ đọc'), k.locked ? el('span', { cls: 'tag bad' }, 'Bị quản trị viên khoá') : !k.enabled && el('span', { cls: 'tag bad' }, 'Đang tắt')), el('td', { cls: 'name' }, k.buckets ? k.buckets.join(', ') : 'Tất cả'), k.expiresAt ? date(k.expiresAt) : 'Không',
      el('td', { cls: 'r' }, el('div', { cls: 'row', style: 'justify-content:flex-end' }, !k.locked && btn(k.enabled ? 'Tắt' : 'Bật', async () => { await api('PATCH', `/keys/${k.accessKey}`, { enabled: !k.enabled }); go('/keys'); }, 'sm'), btn('Xoá', () => confirmDialog(`Xoá key ${k.name}?`, 'Ứng dụng đang dùng key này sẽ mất kết nối ngay.', 'Xoá key', async () => { await api('DELETE', `/keys/${k.accessKey}`); await refreshMe(); toast('Đã xoá key'); go('/keys'); }), 'sm bad'))))))
      : empty('Chưa có key nào', 'Tạo key để kết nối aws-cli, rclone hoặc ứng dụng của bạn.', btn([icon('plus'), 'Tạo key'], create, 'main'), 'key')];
  },
  async shares() {
    const l = await api('GET', '/shares');
    const dead = (s) => (s.expiresAt && s.expiresAt < Date.now()) || (s.maxDownloads && s.downloads >= s.maxDownloads);
    return [el('h1', {}, 'Liên kết chia sẻ'), l.length ? table(['File', 'Lượt tải>', 'Hết hạn', '>'], l.map((s) => tr(lead(s.key.endsWith('/') ? 'folder' : 'file', el('b', {}, s.key), el('div', { cls: 'row small mute' }, s.bucket, s.hasPassword && el('span', { cls: 'tag' }, 'Có mật khẩu'), dead(s) && el('span', { cls: 'tag bad' }, 'Hết hiệu lực'))), right(s.downloads, s.maxDownloads ? ` / ${s.maxDownloads}` : ''), s.expiresAt ? date(s.expiresAt) : 'Không',
      el('td', { cls: 'r' }, el('div', { cls: 'row', style: 'justify-content:flex-end' }, btn('Mã QR', async () => { const { qr } = await api('GET', `/shares/${s.id}/qr`); dialog('Mã QR', [el('img', { cls: 'qr', src: qr, alt: 'Mã QR', width: 260, height: 260 }), el('p', { cls: 'mute small break' }, s.url)]); }, 'sm'), btn('Sao chép', () => copy(s.url), 'sm'), btn('Gỡ', async () => { await api('DELETE', `/shares/${s.id}`); toast('Đã gỡ liên kết'); go('/shares'); }, 'sm bad'))))))
      : empty('Chưa chia sẻ file nào', 'Mở một bucket, bấm Thao tác ở file rồi chọn Chia sẻ.', el('a', { cls: 'btn', href: '/buckets' }, 'Mở bucket'), 'share')];
  },
  async connect() {
    const b = (await api('GET', '/buckets'))[0]?.name || 'ten-bucket';
    const c = codeTabs(b);
    const { s3Url: u, region: rg } = state.cfg;
    return [el('h1', {}, 'Kết nối ứng dụng'), el('div', { cls: 'panel stack' }, secret('Endpoint', u), secret('Region', rg), el('p', { cls: 'mute' }, 'Dùng kiểu địa chỉ path-style. Key chỉ thao tác được với file; tạo và xoá bucket làm trên web này.'), el('div', {}, el('a', { cls: 'btn', href: '/keys' }, 'Quản lý access key'))), c.tabs, c.pre, el('div', {}, btn('Sao chép đoạn mã', c.copy))];
  },
  async plans() {
    const reqs = await api('GET', '/plan-requests');
    const cur = state.me.plan.id;
    const pending = reqs.some((r) => r.status === 'pending');
    const ask = (p) => formDialog(`Xin gói ${p.name}`, field('Bạn dùng để làm gì?', 'reason', { tag: 'textarea', required: true, minlength: 10, maxlength: 1000 }, 'Quản trị viên đọc phần này để duyệt.'), 'Gửi yêu cầu', async (v) => { await api('POST', '/plan-requests', { planId: p.id, ...v }); toast('Đã gửi yêu cầu'); go('/plans'); });
    const cards = state.cfg.plans.filter((p) => p.requestable || p.id === cur).map((p) => { const c = planCard(p, el('div', {}, p.id === cur ? el('span', { cls: 'tag on' }, 'Đang dùng') : btn('Xin gói này', () => ask(p), '', { disabled: pending }))); if (p.id === cur) c.classList.add('cur'); return c; });
    const S = { pending: 'Đang chờ', approved: 'Đã duyệt', rejected: 'Từ chối' };
    return [el('h1', {}, 'Gói lưu trữ'), el('p', { cls: 'mute' }, 'Mọi gói đều miễn phí. Đổi gói cần quản trị viên duyệt.'), el('div', { cls: 'plans' }, cards), reqs.length > 0 && [el('h2', {}, 'Yêu cầu đã gửi'), table(['Gói', 'Trạng thái', 'Ngày gửi'], reqs.map((r) => tr(r.plan, el('span', { cls: `tag ${r.status === 'pending' ? 'on' : ''}` }, S[r.status]), date(r.created_at))))]];
  },
  async activity(_a, params) {
    const l = await api('GET', `/logs?before=${params.get('before') || ''}`);
    return [el('h1', {}, 'Hoạt động'), l.length ? el('div', { cls: 'panel' }, el('ul', { cls: 'acts' }, l.map((x) => act(x, true)))) : empty('Không còn hoạt động nào', 'Bạn đã xem hết.', null, 'clock'), l.length === 50 && el('div', {}, btn('Cũ hơn', () => go(`/activity?before=${l.at(-1).id}`)))];
  },
  async account() {
    const { user } = state.me;
    const ss = await api('GET', '/me/sessions');
    const device = (ua) => `${/Edg/.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Trình duyệt khác'} trên ${/Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'thiết bị lạ'}`;
    const on2fa = async () => {
      const s = await api('POST', '/me/2fa/setup');
      formDialog('Bật xác thực 2 bước', [el('p', {}, 'Quét mã bằng Google Authenticator, Aegis hoặc ứng dụng tương tự.'), el('img', { src: s.qr, alt: 'Mã QR', width: 220, style: 'border-radius:8px' }), secret('Hoặc nhập mã này', s.secret), field('Mã 6 số', 'code', { required: true, inputmode: 'numeric', maxlength: 7, autocomplete: 'one-time-code' })], 'Bật', async (v) => { await api('POST', '/me/2fa/enable', v); await refreshMe(); toast('Đã bật xác thực 2 bước'); go(location.pathname); });
    };
    const box = (t, ...k) => el('div', { cls: 'panel stack' }, el('h2', {}, t), ...k);
    const gone = box('Xoá tài khoản', el('p', { cls: 'mute' }, 'Mọi bucket, file và key sẽ mất vĩnh viễn.'), el('div', {}, btn('Xoá tài khoản', () => formDialog('Xoá tài khoản?', [el('p', {}, 'Không thể hoàn tác. Hãy tải về những file cần giữ trước.'), pw('Mật khẩu hiện tại', 'password', 'current-password')], 'Xoá vĩnh viễn', async (v) => { await api('POST', '/me/delete', v); location.href = '/'; }, 'bad'), 'bad')));
    return [el('div', { cls: 'row between' }, el('h1', {}, 'Tài khoản'), el('div', { cls: 'row' }, installBtn('sm'), themeBtn(), logoutBtn())), el('div', { cls: 'feat', style: 'gap:20px' },
      box('Hồ sơ', form([field('Tên', 'name', { required: true, value: user.name }), field('Email', 'email', { value: user.email, disabled: true })], 'Lưu', async (v) => { await api('PATCH', '/me', v); await refreshMe(); toast('Đã lưu'); })),
      box('Đổi mật khẩu', form([pw('Mật khẩu hiện tại', 'password', 'current-password'), pw('Mật khẩu mới', 'newPassword', 'new-password', 'Các thiết bị khác sẽ bị đăng xuất.')], 'Đổi mật khẩu', async (v, f) => { await api('POST', '/me/password', v); f.reset(); toast('Đã đổi mật khẩu'); }))),
    el('div', { cls: 'halves' }, box('Xác thực 2 bước', el('p', { cls: 'mute' }, user.totp ? 'Đang bật. Mỗi lần đăng nhập cần thêm mã từ điện thoại.' : 'Thêm một lớp bảo vệ khi mật khẩu bị lộ.'), el('div', {}, user.totp ? btn('Tắt', () => formDialog('Tắt xác thực 2 bước', pw('Mật khẩu hiện tại', 'password', 'current-password'), 'Tắt', async (v) => { await api('POST', '/me/2fa/disable', v); await refreshMe(); go(location.pathname); })) : btn('Bật xác thực 2 bước', on2fa))), user.role !== 'admin' && gone),
    el('h2', {}, 'Thiết bị đang đăng nhập'), table(['Thiết bị', 'IP', 'Đăng nhập lúc', '>'], ss.map((s) => tr(lead(/Android|iPhone|iPad/.test(s.ua) ? 'phone' : 'server', device(s.ua)), s.ip, date(s.created_at), el('td', { cls: 'r' }, s.current ? el('span', { cls: 'tag on' }, 'Thiết bị này') : btn('Đăng xuất', async () => { await api('DELETE', `/me/sessions/${s.id}`); go(location.pathname); }, 'sm')))))];
  },
};

let run = 0;
export async function render() {
  const my = ++run;
  const [a = '', b = '', c = ''] = location.pathname.split('/').slice(1).map(decodeURIComponent);
  const params = new URLSearchParams(location.search);
  leaveFiles();
  document.title = state.cfg.siteName;
  if (state.cfg.maintenance && state.me.user?.role !== 'admin' && a !== 'login') return card('Đang bảo trì', el('p', {}, 'Trang tạm đóng để bảo trì. Dữ liệu của bạn vẫn an toàn, access key S3 vẫn dùng được.'), state.cfg.contact && el('p', { cls: 'mute break' }, `Liên hệ: ${state.cfg.contact}`), el('a', { href: '/login/admin' }, 'Quản trị viên đăng nhập'));
  if (['s', 'g', 'nhan', 'verify', 'reset'].includes(a)) return pub[a](b);
  if (a === 'dieu-khoan') return card(['list', 'Điều khoản sử dụng'], el('p', { cls: 'break', style: 'white-space:pre-wrap' }, state.cfg.terms || 'Chưa có nội dung.'), el('a', { href: '/' }, 'Về trang chủ'));
  if ((a === 'gui' || a === 'chup') && !state.me.user) {
    const k = await pages[a]();
    return my === run && plain(k, el('div', { cls: 'row' }, el('span', { cls: 'hide-s' }, themeBtn()), el('a', { cls: 'btn sm', href: '/login' }, icon('login'), 'Đăng nhập')));
  }
  if (!state.me.user) return Object.hasOwn(pub, a) ? pub[a](b) : a ? askLogin() : inApp() ? go('/login', true) : landing();
  if (Object.hasOwn(pub, a)) return go(home(), true);
  if (a === 'admin' && state.me.user.role !== 'admin') return shell(notAdmin());
  let content;
  try {
    const page = a === 'admin' ? (b === 'account' ? pages.account : Object.hasOwn(adminPages, b || 'overview') && adminPages[b || 'overview']) : Object.hasOwn(pages, a) && pages[a];
    if (!page) throw new Error('Không có trang này.');
    content = await (a === 'admin' ? page(params, c) : page(b, params));
  } catch (e) {
    if (e.status === 401) { state.me = { user: null }; return askLogin(); }
    content = [empty('Không mở được trang', e.message, btn('Thử lại', () => render()))];
  }
  if (my === run) shell(content.flat(9).filter(Boolean));
}

const news = () => { if (!document.hidden) checkNews(Boolean(state.me?.user)); };
setInterval(() => { if (state.me?.user && !document.hidden) refreshMe().catch(() => {}); news(); }, 60000);
document.addEventListener('visibilitychange', news);
try { await loadConfig(); await refreshMe(); await render(); }
catch (e) { app.replaceChildren(el('div', { cls: 'center' }, el('div', { cls: 'card' }, el('p', {}, e.message), btn('Thử lại', () => location.reload(), 'main')))); }
window.booted?.();
news();
if (document.documentElement.classList.contains('boot')) setTimeout(news, 2200); // sau màn hình logo
addEventListener('offline', () => toast('Mất mạng. Hãy kiểm tra kết nối.', true));
addEventListener('online', () => { toast('Đã có mạng'); refreshMe().catch(() => {}); });
