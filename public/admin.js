import { icon } from './icons.js';
import { lead, api, btn, check, confirmDialog, copy, date, dialog, el, empty, field, form, formDialog, meter, num, options, right, secret, size, stat, table, toast, tr } from './ui.js';
import { adminDrops } from './drops.js';
import { guardPage } from './guard.js';
import { machineBox } from './machine.js';
import { updateBox } from './update.js';
import { chart, LOG, go, state, loadConfig, refreshMe } from './app.js';

const GB = 1024 ** 3;
const q = encodeURIComponent;
const closeAll = () => document.querySelectorAll('dialog[open]').forEach((d) => d.close());
const again = async (msg) => { closeAll(); if (msg) toast(msg); await refreshMe(); return go(location.pathname + location.search); };
const head = (t, ...k) => el('div', { cls: 'row between' }, el('h1', {}, t), el('div', { cls: 'row' }, k));
const acts = (...k) => el('td', { cls: 'r' }, el('div', { cls: 'row', style: 'justify-content:flex-end' }, k));
const setQuery = (params, o) => { const p = new URLSearchParams(params); for (const [k, v] of Object.entries(o)) v ? p.set(k, v) : p.delete(k); return go(`${location.pathname}${p.size ? `?${p}` : ''}`); };
const searchBox = (params, ph) => el('input', { type: 'search', placeholder: ph, 'aria-label': ph, value: params.get('q') || '', onchange: (e) => setQuery(params, { q: e.target.value, page: '', before: '' }) });
const pick = (params, name, label, list) => el('select', { 'aria-label': label, style: 'width:auto', onchange: (e) => setQuery(params, { [name]: e.target.value, page: '', before: '' }) }, options(list, params.get(name) || ''));
const owner = (x) => el('td', { cls: 'name' }, el('a', { cls: 'lnk', href: `/admin/user/${x.user_id}` }, x.email));
const reason = () => field('Lý do gửi cho khách', 'reason', { placeholder: 'Không bắt buộc', maxlength: 300 });
const plansOpt = () => state.cfg.plans.map((p) => [p.id, `${p.name} (${size(p.quota_bytes)})`]);
const tabs = (list) => el('nav', { cls: 'subnav', 'aria-label': 'Mục con' }, list.map(([href, t]) => el('a', { href, 'aria-current': location.pathname === href && 'page' }, t)));
const storageTabs = () => tabs([['/admin/buckets', 'Bucket'], ['/admin/keys', 'Access key'], ['/admin/shares', 'Liên kết chia sẻ'], ['/admin/boxes', 'Hộp nhận file']]);
const planTabs = () => tabs([['/admin/plans', 'Danh sách gói'], ['/admin/requests', `Yêu cầu nâng gói${state.me.todo?.requests ? ` (${state.me.todo.requests})` : ''}`]]);
const statusTag = (u) => [u.role === 'admin' && el('span', { cls: 'tag on' }, 'Quản trị'), u.status === 'pending' && el('span', { cls: 'tag on' }, 'Chờ duyệt'), u.status === 'banned' && el('span', { cls: 'tag bad' }, 'Bị khoá'), !u.verified && el('span', { cls: 'tag' }, 'Chưa xác minh')];
const span = (s) => { s = Math.round(s); const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60; return d ? `${d} ngày ${h} giờ` : h ? `${h} giờ ${m} phút` : `${m} phút`; };
const dead = (s) => s.expires_at && s.expires_at < Date.now();

/* ================= Thao tác dùng chung ================= */
const patchUser = (id, body, msg) => async () => { await api('PATCH', `/admin/users/${id}`, body); await again(msg); };
const banDialog = (u) => confirmDialog(`Khoá ${u.email}?`, 'Khách bị đăng xuất; mọi key, bucket công khai và liên kết chia sẻ ngừng hoạt động. Dữ liệu vẫn được giữ.', 'Khoá tài khoản', patchUser(u.id, { status: 'banned' }, 'Đã khoá'));
const deleteDialog = (u) => formDialog(`Xoá ${u.email}?`, [el('p', {}, 'Toàn bộ bucket và file của khách này sẽ mất vĩnh viễn.'), field('Nhập email để xác nhận', 'confirm', { required: true, autocomplete: 'off' })], 'Xoá tài khoản',
  async (v) => { await api('DELETE', `/admin/users/${u.id}`, v); closeAll(); toast('Đã xoá tài khoản'); await refreshMe(); go('/admin/users'); }, 'bad');
function createUser() {
  formDialog('Thêm khách hàng', [field('Email', 'email', { type: 'email', required: true, autofocus: true, autocomplete: 'off' }), field('Tên', 'name', { required: true, maxlength: 80 }),
    field('Gói', 'planId', { tag: 'select', options: options(plansOpt(), state.cfg.plans.find((p) => p.is_default)?.id) }), field('Quyền', 'role', { tag: 'select', options: options([['user', 'Khách hàng'], ['admin', 'Quản trị viên']]) }),
    field('Mật khẩu', 'password', { type: 'text', minlength: 8, autocomplete: 'off' }, 'Để trống thì hệ thống tự tạo.')], 'Tạo tài khoản', async (v) => {
    const r = await api('POST', '/admin/users', { ...v, planId: +v.planId });
    await again();
    dialog('Đã tạo tài khoản', [secret('Email', v.email), r.password && secret('Mật khẩu tạm', r.password), r.password && el('p', { cls: 'note' }, 'Mật khẩu chỉ hiện một lần. Gửi cho khách và nhắc họ đổi lại.')]);
  });
}
function editUser(u) {
  const me = u.id === state.me.user.id;
  formDialog(`Sửa ${u.email}`, [field('Tên', 'name', { required: true, maxlength: 80, value: u.name }), field('Email', 'email', { type: 'email', required: true, value: u.email }),
    field('Gói', 'planId', { tag: 'select', options: options(plansOpt(), u.plan_id) }),
    field('Hạn mức riêng (GB)', 'quota', { type: 'number', step: 'any', min: 0.001, value: u.quota_override ? u.quota_override / GB : '', placeholder: 'Theo gói' }, 'Chỉ áp dụng cho khách này. Để trống để dùng hạn mức của gói.'),
    !me && field('Quyền', 'role', { tag: 'select', options: options([['user', 'Khách hàng'], ['admin', 'Quản trị viên']], u.role) }),
    field('Đặt mật khẩu mới', 'password', { type: 'text', minlength: 8, autocomplete: 'off', placeholder: 'Để trống nếu giữ nguyên' }),
    field('Ghi chú nội bộ', 'note', { tag: 'textarea', maxlength: 1000, value: u.note || '' }, 'Khách không nhìn thấy.')], 'Lưu', async (v) => {
    const body = { name: v.name, note: v.note };
    if (v.email.trim().toLowerCase() !== u.email) body.email = v.email;
    if (+v.planId !== u.plan_id) body.planId = +v.planId;
    const quota = v.quota ? Math.round(v.quota * GB) : null;
    if (quota !== (u.quota_override ?? null)) body.quotaOverride = quota;
    if (v.role && v.role !== u.role) body.role = v.role;
    if (v.password) body.password = v.password;
    await api('PATCH', `/admin/users/${u.id}`, body);
    await again('Đã lưu');
  });
}
const bucketActs = (b) => [
  b.public_locked ? btn('Mở khoá công khai', async () => { await api('PATCH', `/admin/buckets/${b.name}`, { locked: false }); await again('Đã mở khoá'); }, 'sm')
    : btn('Cấm công khai', () => formDialog(`Cấm công khai ${b.name}?`, [el('p', {}, 'Bucket về riêng tư ngay và khách không tự bật lại được.'), reason()], 'Cấm công khai', async (v) => { await api('PATCH', `/admin/buckets/${b.name}`, { locked: true, ...v }); await again('Đã chuyển về riêng tư'); }), 'sm'),
  btn('Xoá', () => formDialog(`Xoá bucket ${b.name}?`, [el('p', {}, 'Mọi file và phiên bản trong bucket sẽ mất vĩnh viễn.'), field('Nhập tên bucket để xác nhận', 'confirm', { required: true, autocomplete: 'off' }), reason()], 'Xoá bucket', async (v) => { await api('DELETE', `/admin/buckets/${b.name}`, v); await again('Đã xoá bucket'); }, 'bad'), 'sm bad')];
const bucketName = (b) => lead('bucket', el('a', { cls: 'lnk', href: `/admin/bucket/${b.name}` }, b.name), el('div', { cls: 'row' }, el('span', { cls: `tag ${b.public ? 'on' : ''}` }, b.public ? 'Công khai' : 'Riêng tư'), b.public_locked > 0 && el('span', { cls: 'tag bad' }, 'Cấm công khai')));
const keyActs = (k) => [btn(k.locked ? 'Mở khoá' : 'Khoá', async () => { await api('PATCH', `/admin/keys/${k.access_key}`, { locked: !k.locked }); await again(k.locked ? 'Đã mở khoá' : 'Đã khoá'); }, 'sm'),
  btn('Xoá', () => confirmDialog(`Xoá key ${k.name}?`, 'Ứng dụng của khách đang dùng key này sẽ mất kết nối ngay.', 'Xoá key', async () => { await api('DELETE', `/admin/keys/${k.access_key}`); await again('Đã xoá key'); }), 'sm bad')];
const keyName = (k) => lead('key', el('b', {}, k.name), el('div', {}, el('code', {}, k.access_key)), el('div', { cls: 'row' }, el('span', { cls: 'tag' }, k.perm === 'rw' ? 'Đọc, ghi' : 'Chỉ đọc'), k.locked ? el('span', { cls: 'tag bad' }, 'Bị khoá') : !k.enabled && el('span', { cls: 'tag' }, 'Khách đã tắt'), dead(k) && el('span', { cls: 'tag' }, 'Hết hạn')));
const shareAct = (s) => btn('Gỡ', () => confirmDialog('Gỡ liên kết này?', `${s.bucket}/${s.key} sẽ không mở được qua liên kết nữa. Khách nhận được thông báo.`, 'Gỡ liên kết', async () => { await api('DELETE', `/admin/shares/${s.id}`); await again('Đã gỡ liên kết'); }), 'sm bad');
const boxAct = (b) => btn('Đóng hộp', () => confirmDialog(`Đóng hộp ${b.title}?`, 'Liên kết ngừng nhận file. File đã nhận vẫn còn.', 'Đóng hộp', async () => { await api('DELETE', `/admin/boxes/${b.id}`); await again('Đã đóng hộp'); }), 'sm bad');
const logRows = (l, who = true) => table(['Thời gian', ...(who ? ['Tài khoản'] : []), 'Việc', 'Chi tiết', 'IP'], l.map((x) => tr(el('td', { cls: 'num' }, date(x.created_at)), ...(who ? [el('td', { cls: 'name' }, x.email || '–')] : []), LOG[x.action] || x.action, el('td', { cls: 'name' }, x.detail || '–'), el('td', { cls: 'num' }, x.ip || '–'))));

/* ================= Các trang ================= */
export const adminPages = {
  async overview() {
    const [s, d, up] = await Promise.all([api('GET', '/admin/stats'), api('GET', '/admin/series'), api('GET', '/admin/update').catch(() => null)]);
    const t = state.me.todo;
    const todo = [[t.signups, 'khách chờ duyệt', '/admin/users?status=pending'], [t.requests, 'yêu cầu nâng gói', '/admin/requests'], [t.reports, 'báo cáo vi phạm', '/admin/reports']].filter(([n]) => n);
    const most = Math.max(...d.plans.map((p) => p.users), 1);
    return [head('Tổng quan hệ thống', btn([icon('plus'), 'Thêm khách hàng'], createUser, 'main')),
      up?.latest && updateBox(up),
      todo.length > 0 && el('div', { cls: 'favs' }, todo.map(([n, text, href]) => el('a', { href }, el('b', {}, `${n} ${text}`), el('span', { cls: 'mute small' }, 'Cần xử lý')))),
      el('div', { cls: 'stats' }, stat('Khách hàng', num(s.users), 'users'), stat('Mới trong 7 ngày', num(s.newUsers), 'user'), stat('Bucket', num(s.buckets), 'bucket'), stat('File', num(s.objects), 'file'), stat('Đang lưu', size(s.bytes), 'disk')),
      el('div', { cls: 'halves' }, el('div', { cls: 'panel stack' }, el('h2', {}, 'Dung lượng 30 ngày'), chart(d.days, (r) => r.bytes, size, 'Dung lượng theo ngày', 460)), el('div', { cls: 'panel stack' }, el('h2', {}, 'Đăng ký mới 30 ngày'), chart(d.days, (r) => r.users, (n) => `${num(n)} người`, 'Số đăng ký theo ngày', 460))),
      el('div', { cls: 'halves' }, el('div', { cls: 'panel stack' }, el('h2', {}, 'Khách theo gói'), d.plans.map((p) => el('div', { cls: 'kind' }, el('span', {}, p.name), meter(p.users, most, false), el('span', { cls: 'num' }, `${num(p.users)} khách`)))),
        el('div', { cls: 'panel stack' }, el('h2', {}, 'Dùng nhiều nhất'), s.top.length ? s.top.map((u) => el('div', { cls: 'row between' }, el('a', { cls: 'lnk', href: `/admin/users?q=${q(u.email)}` }, u.email), el('b', { cls: 'num' }, size(u.bytes)))) : el('p', { cls: 'mute' }, 'Chưa ai lưu file nào.')))];
  },

  async users(params) {
    const page = Number(params.get('page') || 0);
    const d = await api('GET', `/admin/users?${params}`);
    const sel = new Set();
    const bar = el('div', { cls: 'row' });
    const boxes = [];
    const draw = () => bar.replaceChildren(...(sel.size ? [el('b', {}, `Đã chọn ${sel.size}`),
      btn('Duyệt / mở khoá', bulk({ action: 'activate' }), 'sm'), btn('Đổi gói', () => formDialog('Đổi gói hàng loạt', field('Gói mới', 'planId', { tag: 'select', options: options(plansOpt()) }), 'Đổi gói', (v) => bulk({ action: 'plan', planId: +v.planId })()), 'sm'),
      btn('Khoá', () => confirmDialog(`Khoá ${sel.size} tài khoản?`, 'Họ bị đăng xuất và mọi key, bucket công khai, liên kết ngừng hoạt động.', 'Khoá', bulk({ action: 'ban' })), 'sm bad')] : [el('span', { cls: 'mute small' }, 'Tích chọn để thao tác hàng loạt.')]));
    const bulk = (body) => async () => { const r = await api('POST', '/admin/users/bulk', { ids: [...sel], ...body }); await again(`Đã xử lý ${r.done} tài khoản`); };
    const box = (u) => { const b = el('input', { type: 'checkbox', 'aria-label': `Chọn ${u.email}`, onchange: (e) => { e.target.checked ? sel.add(u.id) : sel.delete(u.id); draw(); } }); boxes.push([b, u.id]); return b; };
    const all = el('input', { type: 'checkbox', 'aria-label': 'Chọn tất cả', onchange: (e) => { for (const [b, id] of boxes) { b.checked = e.target.checked; e.target.checked ? sel.add(id) : sel.delete(id); } draw(); } });
    draw();
    return [head(`Khách hàng (${num(d.total)})`, el('a', { cls: 'btn', href: '/api/admin/export/users', target: '_blank' }, 'Xuất CSV'), btn([icon('plus'), 'Thêm khách hàng'], createUser, 'main')),
      el('div', { cls: 'row' }, el('div', { cls: 'grow', style: 'min-width:220px' }, searchBox(params, 'Tìm theo email hoặc tên')),
        pick(params, 'status', 'Trạng thái', [['', 'Mọi trạng thái'], ['active', 'Đang hoạt động'], ['pending', 'Chờ duyệt'], ['banned', 'Bị khoá']]),
        pick(params, 'plan', 'Gói', [['', 'Mọi gói'], ...state.cfg.plans.map((p) => [p.id, p.name])]), pick(params, 'sort', 'Sắp xếp', [['', 'Mới nhất'], ['used', 'Dùng nhiều nhất'], ['login', 'Vừa đăng nhập']])),
      bar, d.users.length ? table([el('th', { style: 'width:40px' }, all), 'Khách hàng', 'Gói', 'Đã dùng', 'Bucket>', 'Đăng nhập cuối', '>'], d.users.map((u) => tr(box(u),
        el('td', { cls: 'name' }, el('a', { cls: 'lnk', href: `/admin/user/${u.id}` }, u.email), el('div', { cls: 'small mute' }, u.name), el('div', { cls: 'row' }, statusTag(u))), u.plan,
        el('td', { style: 'min-width:150px' }, el('span', { cls: 'small num' }, `${size(u.bytes)} / ${size(u.quota_bytes)}`), meter(u.bytes, u.quota_bytes)), right(u.buckets), el('td', { cls: 'num' }, date(u.last_login)),
        acts(u.status === 'pending' && btn('Duyệt', patchUser(u.id, { status: 'active' }, 'Đã duyệt'), 'sm main'), el('a', { cls: 'btn sm', href: `/admin/user/${u.id}` }, 'Mở')))))
        : empty('Không tìm thấy ai', 'Thử đổi từ khoá hoặc bộ lọc.', null, 'search'),
      el('div', { cls: 'row' }, page > 0 && btn('Trang trước', () => setQuery(params, { page: String(page - 1 || '') })), (page + 1) * 50 < d.total && btn('Trang sau', () => setQuery(params, { page: String(page + 1) })))];
  },

  async user(_p, id) {
    const d = await api('GET', `/admin/users/${Number(id)}`);
    const { user: u, plan, usage } = d;
    const me = u.id === state.me.user.id;
    return [el('p', {}, el('a', { href: '/admin/users' }, 'Khách hàng'), ' / ', u.email),
      head(u.name, btn('Sửa', () => editUser(u), 'main'), btn('Gửi thông báo', () => formDialog(`Gửi cho ${u.email}`, [field('Tiêu đề', 'title', { required: true, maxlength: 120 }), field('Nội dung', 'body', { tag: 'textarea', maxlength: 1000 })], 'Gửi', async (v) => { await api('POST', `/admin/users/${u.id}/notify`, v); toast('Đã gửi'); })),
        !me && (u.status === 'active' ? btn('Khoá', () => banDialog(u), 'bad') : btn(u.status === 'pending' ? 'Duyệt' : 'Mở khoá', patchUser(u.id, { status: 'active' }, 'Tài khoản đã hoạt động'))), !me && btn('Xoá', () => deleteDialog(u), 'bad')),
      el('div', { cls: 'row' }, statusTag(u), u.totp_on > 0 && el('span', { cls: 'tag' }, 'Bật 2 bước'), u.quota_override && el('span', { cls: 'tag' }, 'Hạn mức riêng'), u.over_quota > 0 && el('span', { cls: 'tag bad' }, 'Hết dung lượng')),
      u.note && el('p', { cls: 'note break', style: 'white-space:pre-wrap' }, u.note),
      el('div', { cls: 'halves' }, el('div', { cls: 'panel stack' }, el('div', { cls: 'row between' }, el('h2', {}, `${size(usage.bytes)} / ${size(plan.quota_bytes)}`), el('span', { cls: 'mute' }, `Gói ${plan.name}`)), meter(usage.bytes, plan.quota_bytes), chart(d.history, undefined, undefined, undefined, 460)),
        el('div', { cls: 'panel stack' }, el('dl', { cls: 'facts' }, [['Email', u.email], ['Tham gia', date(u.created_at)], ['Đăng nhập cuối', date(u.last_login)], ['Bucket', `${d.buckets.length} / ${plan.max_buckets}`], ['Access key', `${d.keys.length} / ${plan.max_keys}`], ['Thiết bị đang đăng nhập', d.sessions.length]].map(([k, v]) => [el('dt', {}, k), el('dd', {}, String(v))])),
          el('div', { cls: 'row' }, d.sessions.length > 0 && btn('Đăng xuất mọi thiết bị', () => confirmDialog(`Đăng xuất ${u.email}?`, 'Khách phải đăng nhập lại trên mọi thiết bị.', 'Đăng xuất', async () => { await api('DELETE', `/admin/users/${u.id}/sessions`); await again('Đã đăng xuất'); }), 'sm'),
            !u.verified && btn('Đánh dấu đã xác minh', patchUser(u.id, { verified: true }, 'Đã xác minh'), 'sm'), u.totp_on > 0 && btn('Tắt xác thực 2 bước', () => confirmDialog('Tắt xác thực 2 bước?', 'Chỉ làm khi khách mất điện thoại và bạn đã xác nhận đúng người.', 'Tắt', patchUser(u.id, { disable2fa: true }, 'Đã tắt')), 'sm')))),
      el('h2', {}, 'Bucket'), d.buckets.length ? table(['Bucket', 'File>', 'Dung lượng>', '>'], d.buckets.map((b) => tr(bucketName(b), right(num(b.objects)), right(size(b.bytes)), acts(bucketActs(b))))) : el('p', { cls: 'mute' }, 'Chưa có bucket.'),
      el('h2', {}, 'Access key'), d.keys.length ? table(['Key', 'Phạm vi', 'Hết hạn', '>'], d.keys.map((k) => tr(keyName(k), el('td', { cls: 'name' }, k.buckets ? JSON.parse(k.buckets).join(', ') : 'Tất cả'), k.expires_at ? date(k.expires_at) : 'Không', acts(keyActs(k))))) : el('p', { cls: 'mute' }, 'Chưa có key.'),
      d.shares.length > 0 && [el('h2', {}, 'Liên kết chia sẻ'), table(['File', 'Lượt tải>', '>'], d.shares.map((s) => tr(el('td', { cls: 'name' }, `${s.bucket}/${s.key}`), right(s.downloads), acts(shareAct(s)))))],
      d.boxes.length > 0 && [el('h2', {}, 'Hộp nhận file'), table(['Hộp', 'Đã nhận>', '>'], d.boxes.map((b) => tr(el('td', { cls: 'name' }, b.title), right(b.received), acts(boxAct(b)))))],
      el('h2', {}, 'Hoạt động gần đây'), d.logs.length ? logRows(d.logs, false) : el('p', { cls: 'mute' }, 'Chưa có hoạt động.')];
  },

  async buckets(params) {
    const l = await api('GET', `/admin/buckets?q=${q(params.get('q') || '')}`);
    return [head('Lưu trữ của khách'), storageTabs(), searchBox(params, 'Tìm theo tên bucket hoặc email'), l.length ? table(['Bucket', 'Khách hàng', 'File>', 'Dung lượng>', '>'], l.map((b) => tr(bucketName(b), owner(b), right(num(b.objects)), right(size(b.bytes)), acts(bucketActs(b))))) : empty('Không có bucket nào', 'Bucket của khách sẽ hiện ở đây.', null, 'bucket')];
  },
  async bucket(params, name) {
    const prefix = params.get('p') || '';
    const api0 = `/admin/buckets/${q(name)}`;
    const d = await api('GET', `${api0}/objects?prefix=${q(prefix)}&next=${q(params.get('next') || '')}`);
    const base = (k) => k.replace(/\/$/, '').split('/').pop();
    const to = (p) => `/admin/bucket/${name}${p ? `?p=${q(p)}` : ''}`;
    const parts = prefix.split('/').filter(Boolean);
    const del = (key) => btn('Xoá', () => formDialog(`Xoá ${base(key)}?`, [el('p', {}, key.endsWith('/') ? 'Mọi file trong thư mục này sẽ bị xoá.' : 'File sẽ bị xoá khỏi kho của khách.'), reason()], 'Xoá', async (v) => { await api('POST', `${api0}/delete`, { key, ...v }); await again('Đã xoá'); }, 'bad'), 'sm bad');
    return [el('p', {}, el('a', { href: '/admin/buckets' }, 'Lưu trữ'), ' / ', el('a', { href: `/admin/user/${d.ownerId}` }, d.owner)),
      el('div', { cls: 'row between' }, el('h1', { cls: 'crumbs break' }, el('a', { cls: 'lnk', href: to('') }, name), parts.map((p, i) => [el('span', { cls: 'mute' }, '/'), el('a', { cls: 'lnk', href: to(`${parts.slice(0, i + 1).join('/')}/`) }, p)])), btn('Đo lại dung lượng', async () => { await api('POST', `${api0}/scan`); toast('Đã đo lại'); })),
      el('p', { cls: 'note' }, 'Đây là dữ liệu riêng của khách. Mỗi lần mở hay xoá file đều được ghi vào nhật ký, và khách được báo khi file bị xoá.'),
      d.files.length + d.folders.length ? table(['Tên', 'Dung lượng>', 'Sửa lần cuối', '>'], [...d.folders.map((k) => tr(el('td', { cls: 'name' }, el('span', { cls: 'ico dir' }, icon('folder')), el('a', { cls: 'lnk', href: to(k) }, base(k))), right('–'), '–', acts(del(k)))),
        ...d.files.map((f) => tr(el('td', { cls: 'name' }, base(f.key)), right(size(f.size)), el('td', { cls: 'num' }, date(f.modified)), acts(btn('Mở', async () => { const w = open('', '_blank'); try { w.opener = null; w.location = (await api('POST', `${api0}/open`, { key: f.key })).url; } catch (e) { w?.close(); throw e; } }, 'sm'), del(f.key))))]) : empty('Trống', 'Không có file nào ở đây.', null, 'file'),
      d.next && el('div', {}, btn('Trang sau', () => setQuery(params, { next: d.next })))];
  },
  async keys(params) {
    const l = await api('GET', `/admin/keys?q=${q(params.get('q') || '')}`);
    return [head('Lưu trữ của khách'), storageTabs(), searchBox(params, 'Tìm theo mã key, tên hoặc email'), l.length ? table(['Key', 'Khách hàng', 'Phạm vi', 'Hết hạn', '>'], l.map((k) => tr(keyName(k), owner(k), el('td', { cls: 'name' }, k.buckets ? JSON.parse(k.buckets).join(', ') : 'Tất cả'), k.expires_at ? date(k.expires_at) : 'Không', acts(keyActs(k))))) : empty('Không có key nào', 'Access key của khách sẽ hiện ở đây.', null, 'key')];
  },
  async shares(params) {
    const l = await api('GET', `/admin/shares?q=${q(params.get('q') || '')}`);
    return [head('Lưu trữ của khách'), storageTabs(), searchBox(params, 'Tìm theo file, mã liên kết hoặc email'), l.length ? table(['File', 'Khách hàng', 'Lượt tải>', 'Hết hạn', '>'], l.map((s) => tr(el('td', { cls: 'name' }, `${s.bucket}/${s.key}`, el('div', { cls: 'row' }, s.has_pass > 0 && el('span', { cls: 'tag' }, 'Có mật khẩu'), dead(s) && el('span', { cls: 'tag' }, 'Hết hạn'))), owner(s), right(s.downloads, s.max_downloads ? ` / ${s.max_downloads}` : ''), s.expires_at ? date(s.expires_at) : 'Không', acts(btn('Sao chép', () => copy(`${location.origin}/s/${s.token}`), 'sm'), shareAct(s))))) : empty('Không có liên kết nào', 'Liên kết khách tạo sẽ hiện ở đây.', null, 'share')];
  },
  async boxes(params) {
    const [l, held] = await Promise.all([api('GET', `/admin/boxes?q=${q(params.get('q') || '')}`), api('GET', '/admin/box-files')]);
    const act = (f, allow, msg) => async () => { await api('POST', `/admin/box-files/${f.id}`, { allow }); await again(msg); };
    const heldTable = held.length > 0 && [el('h2', {}, 'Khu cách ly'), el('p', { cls: 'mute' }, 'File người lạ gửi vào hộp, chưa vào kho của khách. File bị chặn tự xoá sau 7 ngày.'),
      table(['File', 'Khách hàng', 'Hộp', 'Kết quả', '>'], held.map((f) => tr(el('td', { cls: 'name' }, el('b', {}, f.name), el('div', { cls: 'small mute' }, `${size(f.size)}, từ ${f.ip || '–'}`)), owner(f), el('td', { cls: 'name' }, f.box), el('span', { cls: `tag ${f.scan === 'bad' ? 'bad' : ''}` }, f.scan === 'bad' ? f.virus : 'Đang chờ quét'),
        acts(f.scan === 'bad' && [state.cfg.drops.scan && btn('Quét lại', act(f, false, 'Đã đưa vào hàng chờ quét'), 'sm'), btn('Chuyển vào kho', () => confirmDialog('Chuyển file này vào kho của khách?', `${f.name}: ${f.virus}. Chỉ làm vậy khi bạn chắc chắn ClamAV báo nhầm.`, 'Chuyển vào kho', act(f, true, 'Đã chuyển vào kho của khách')), 'sm')],
          btn('Xoá', () => confirmDialog(`Xoá ${f.name}?`, 'File bị xoá vĩnh viễn, khách không nhận được.', 'Xoá', async () => { await api('DELETE', `/admin/box-files/${f.id}`); await again('Đã xoá'); }), 'sm bad')))))];
    return [head('Lưu trữ của khách'), storageTabs(), searchBox(params, 'Tìm theo tiêu đề, bucket hoặc email'), l.length ? table(['Hộp', 'Khách hàng', 'Lưu vào', 'Đã nhận>', '>'], l.map((b) => tr(el('td', { cls: 'name' }, b.title), owner(b), el('td', { cls: 'name' }, `${b.bucket}/${b.prefix}`), right(b.received, b.max_files ? ` / ${b.max_files}` : ''), acts(btn('Sao chép', () => copy(`${location.origin}/nhan/${b.token}`), 'sm'), boxAct(b))))) : empty('Không có hộp nào', 'Hộp nhận file của khách sẽ hiện ở đây.', null, 'inbox'), heldTable];
  },

  async plans() {
    await loadConfig();
    return [head('Gói lưu trữ', btn([icon('plus'), 'Thêm gói'], () => editPlan(), 'main')), planTabs(), table(['Tên', 'Dung lượng>', 'Mỗi file>', 'Bucket>', 'Key>', '>'], state.cfg.plans.map((p) => tr(el('td', {}, el('b', {}, p.name), ' ', p.is_default ? el('span', { cls: 'tag on' }, 'Mặc định') : '', !p.requestable && el('span', { cls: 'tag' }, 'Ẩn với khách'), el('div', { cls: 'small mute' }, p.description)), right(size(p.quota_bytes)), right(size(p.max_file_bytes)), right(p.max_buckets), right(p.max_keys),
      acts(el('a', { cls: 'btn sm', href: `/admin/users?plan=${p.id}` }, 'Xem khách'), btn('Sửa', () => editPlan(p), 'sm'), !p.is_default && btn('Xoá', () => confirmDialog(`Xoá gói ${p.name}?`, 'Chỉ xoá được khi không còn ai dùng gói này.', 'Xoá gói', async () => { await api('DELETE', `/admin/plans/${p.id}`); await again('Đã xoá gói'); }), 'sm bad')))))];
  },
  async requests() {
    const l = await api('GET', '/admin/requests');
    const act = (r, approve) => async () => { await api('POST', `/admin/requests/${r.id}`, { approve }); await again(approve ? 'Đã duyệt' : 'Đã từ chối'); };
    return [head('Gói lưu trữ'), planTabs(), l.length ? table(['Khách hàng', 'Gói', 'Mục đích', 'Ngày gửi', '>'], l.map((r) => tr(el('td', { cls: 'name' }, el('a', { cls: 'lnk', href: `/admin/user/${r.user_id}` }, r.email), el('div', { cls: 'small mute' }, `Đang dùng ${size(r.bytes)}`)), r.status === 'pending' ? `${r.current} → ${r.plan}` : r.plan, el('td', { cls: 'name' }, r.reason), date(r.created_at),
      acts(r.status === 'pending' ? [btn('Duyệt', act(r, true), 'sm main'), btn('Từ chối', act(r, false), 'sm')] : el('span', { cls: 'tag' }, r.status === 'approved' ? 'Đã duyệt' : 'Đã từ chối'))))) : empty('Chưa có yêu cầu nào', 'Khi khách xin nâng gói, yêu cầu sẽ hiện ở đây.', null, 'plan')];
  },
  async drops(params) {
    return [head('Gửi file nhanh', el('a', { cls: 'btn', href: '/gui' }, 'Mở trang gửi')), await adminDrops(params, { search: searchBox, pick, again: async (msg, reload) => { if (reload) await loadConfig(); await again(msg); } })];
  },
  async reports() {
    const l = await api('GET', '/admin/reports');
    const act = (r, removeShare) => async () => { await api('POST', `/admin/reports/${r.id}`, { removeShare }); await again('Đã xử lý'); };
    return [head('Báo cáo vi phạm'), l.length ? table(['File', 'Lý do', 'Ngày', '>'], l.map((r) => tr(el('td', { cls: 'name' }, r.target, el('div', { cls: 'small mute' }, r.owner ? el('a', { href: `/admin/user/${r.owner_id}` }, r.owner) : r.is_drop ? 'Khách gửi' : 'Chủ đã bị xoá')), el('td', { cls: 'name' }, r.reason, r.contact && el('div', { cls: 'small mute' }, `Liên hệ: ${r.contact}`)), date(r.created_at),
      acts(r.is_drop ? r.live > 0 && el('a', { cls: 'btn sm', href: `/admin/drops?q=${r.token}` }, 'Xem file') : r.owner && el('a', { cls: 'btn sm', href: `/admin/bucket/${r.target.split('/')[0]}` }, 'Xem bucket'), r.status === 'open' ? [r.live > 0 && btn('Gỡ liên kết', act(r, true), 'sm bad'), btn('Bỏ qua', act(r, false), 'sm')] : el('span', { cls: 'tag' }, 'Đã xử lý'))))) : empty('Không có báo cáo nào', 'Người nhận liên kết chia sẻ có thể báo cáo nội dung xấu.', null, 'flag')];
  },

  async broadcast() {
    const f = form([field('Tiêu đề', 'title', { required: true, maxlength: 120, placeholder: 'vd: Bảo trì tối Chủ nhật' }), field('Nội dung', 'body', { tag: 'textarea', maxlength: 1000 }),
      field('Gửi tới', 'planId', { tag: 'select', options: options([['', 'Mọi khách đang hoạt động'], ...state.cfg.plans.map((p) => [p.id, `Khách gói ${p.name}`])]) }),
      check('Gửi cả email', 'mail', false, state.cfg.mail ? null : 'Cần cấu hình SMTP trong file .env trước.', { disabled: !state.cfg.mail })], 'Gửi thông báo', async (v, node) => { const r = await api('POST', '/admin/broadcast', { ...v, planId: +v.planId || null, mail: !!v.mail }); node.reset(); toast(`Đã gửi tới ${num(r.sent)} người`); refreshMe(); });
    const seen = el('div', { cls: 'noti' });
    const draw = () => seen.replaceChildren(el('div', { cls: 'new' }, icon('bell'), el('div', {}, el('b', { cls: 'break' }, f.elements.title.value || 'Tiêu đề thông báo'), el('p', { cls: 'mute small break' }, f.elements.body.value || 'Nội dung hiện ở đây khi bạn gõ.'))));
    f.addEventListener('input', draw); f.addEventListener('reset', () => setTimeout(draw)); draw();
    return [head('Gửi thông báo'), el('p', { cls: 'mute' }, 'Khách thấy thông báo ở nút Thông báo trên đầu trang. Muốn hiện một dòng cố định cho mọi người, dùng mục Cài đặt.'), el('div', { cls: 'halves' }, el('div', { cls: 'panel' }, f), el('div', { cls: 'panel stack' }, el('h2', {}, 'Khách sẽ thấy'), seen))];
  },
  async push() {
    const p = await api('GET', '/admin/push'), t = p.telegram, n = p.ntfy;
    const ready = t?.who || n;
    const out = (href, text) => el('a', { cls: 'btn main', href, target: '_blank', rel: 'noopener' }, text);
    const steps = (...l) => el('ol', { cls: 'steps' }, l.map((x) => el('li', {}, x)));
    const drop = (name, path) => btn('Gỡ', () => confirmDialog(`Gỡ ${name}?`, 'Điện thoại sẽ không nhận tin qua kênh này nữa.', 'Gỡ', async () => { await api('DELETE', path); await again(`Đã gỡ ${name}`); }), 'sm bad');
    const title = (ic, name, on, ...k) => el('div', { cls: 'row between' }, el('div', { cls: 'lead-i' }, icon(ic), el('h2', {}, name)), el('div', { cls: 'row' }, on && el('span', { cls: 'tag on' }, 'Đang nhận tin'), k));
    const tele = el('div', { cls: 'panel stack' }, title('send', 'Telegram', t?.who, t && drop('Telegram', '/admin/push/telegram')),
      !t ? [steps('Mở Telegram, tìm @BotFather và gửi /newbot.', 'Đặt tên cho bot. BotFather trả về một dòng mã dạng 123456789:AAE...', 'Dán mã đó vào đây.'),
        form(field('Mã bot', 'token', { type: 'password', required: true, autocomplete: 'off', placeholder: '123456789:AAE...' }, 'Ai có mã này đều điều khiển được bot. Web không hiện lại mã sau khi lưu.'), 'Tiếp tục', async (v) => { await api('PUT', '/admin/push/telegram', v); await again(); })]
        : !t.who ? [steps(`Mở bot @${t.bot} và bấm Bắt đầu (Start).`, 'Quay lại đây bấm nút xác nhận.'), el('div', { cls: 'row' }, out(t.link, 'Mở bot'), btn('Tôi đã bấm Bắt đầu', async () => { await api('POST', '/admin/push/telegram/link'); await again('Đã nối Telegram'); })),
          el('details', {}, el('summary', {}, 'Nút Mở bot không chạy, hoặc muốn báo vào nhóm'), el('p', { cls: 'mute small' }, 'Tìm bot trong Telegram, hoặc thêm bot vào nhóm, rồi gửi dòng sau:'), secret('Dòng cần gửi', `/start ${t.code}`))]
          : el('p', {}, 'Tin được gửi tới ', el('b', {}, t.who), ` qua bot @${t.bot}.`));
    const nt = el('div', { cls: 'panel stack' }, title('phone', 'App ntfy', n, n && drop('ntfy', '/admin/push/ntfy')),
      el('p', { cls: 'mute' }, 'Dùng khi mạng của bạn chặn Telegram. Miễn phí, không cần tài khoản.'),
      n ? [steps('Cài app ntfy từ Google Play hoặc App Store.', 'Bấm dấu + và nhập tên kênh dưới đây.', 'Bấm Gửi tin thử ở đầu trang này.'), secret('Tên kênh', n.topic), el('p', { cls: 'mute small' }, 'Ai biết tên kênh đều đọc được tin, đừng chia sẻ. Lỡ lộ thì gỡ rồi bật lại để đổi tên.')]
        : el('div', {}, btn('Bật ntfy', async () => { await api('POST', '/admin/push/ntfy'); await again('Đã tạo kênh'); }, 'main')));
    return [head('Báo về điện thoại', btn('Gửi tin thử', async () => { await api('POST', '/admin/push/test'); toast('Đã gửi, hãy xem điện thoại'); }, '', { disabled: !ready })),
      p.error && el('p', { cls: 'note err' }, `Lần gửi gần nhất bị lỗi (${date(p.error.at)}). ${p.error.message}`),
      el('div', { cls: 'halves' }, tele, nt),
      el('div', { cls: 'panel stack' }, el('div', { cls: 'row between' }, el('h2', {}, 'Báo cáo hằng ngày'), btn('Gửi thử ngay', async () => { await api('POST', '/admin/push/report/send'); toast('Đã gửi, hãy xem điện thoại'); }, 'sm', { disabled: !ready })), el('p', { cls: 'mute' }, 'Mỗi ngày một tin: khách mới, dung lượng, việc đang chờ, trang có bị ngắt không, sao lưu và ổ đĩa.'),
        form([check('Gửi mỗi ngày', 'on', p.report.on, ready ? '' : 'Nối Telegram hoặc ntfy ở trên thì tin mới gửi đi được.'), field('Lúc (giờ Việt Nam)', 'hour', { tag: 'select', options: options(Array.from({ length: 24 }, (_, i) => [i, `${String(i).padStart(2, '0')}:00`]), p.report.hour) })], 'Lưu', async (v) => { await api('PUT', '/admin/push/report', { on: !!v.on, hour: Number(v.hour) }); await again('Đã lưu'); })),
      el('div', { cls: 'panel stack' }, el('h2', {}, 'Báo khi có'), form(p.events.map((e) => check(e.label, e.id, e.on)), 'Lưu', async (v) => { await api('PUT', '/admin/push/events', { on: Object.keys(v) }); await again('Đã lưu'); }),
        el('p', { cls: 'mute small' }, 'Email khách được che bớt trước khi gửi ra ngoài. Nhiều tin đến cùng lúc được gộp làm một.'))];
  },
  async logs(params) {
    const l = await api('GET', `/admin/logs?${params}`);
    const ex = new URLSearchParams(params); ex.delete('before');
    return [head('Nhật ký', el('a', { cls: 'btn', href: `/api/admin/export/logs?${ex}`, target: '_blank' }, 'Xuất CSV')),
      el('div', { cls: 'row' }, el('div', { cls: 'grow', style: 'min-width:220px' }, searchBox(params, 'Tìm theo email, chi tiết hoặc IP')), pick(params, 'kind', 'Loại việc', [['', 'Mọi việc'], ['admin.', 'Quản trị viên làm'], ['login', 'Đăng nhập'], ['register', 'Đăng ký'], ['file.', 'File'], ['bucket.', 'Bucket'], ['key.', 'Access key'], ['share.', 'Chia sẻ'], ['box.', 'Hộp nhận file']])),
      l.length ? logRows(l) : empty('Không có dòng nào', 'Thử đổi từ khoá hoặc bộ lọc.', null, 'list'), el('div', { cls: 'row' }, params.get('before') && btn('Về mới nhất', () => setQuery(params, { before: '' })), l.length === 100 && btn('Cũ hơn', () => setQuery(params, { before: String(l.at(-1).id) }))),
      el('p', { cls: 'mute small' }, 'Nhật ký tự xoá sau 90 ngày.')];
  },
  guard: guardPage,
  async disks() {
    const gb = (n) => (n >= 1e12 ? `${num(+(n / 1e12).toFixed(2))} TB` : `${num(Math.round(n / 1e9))} GB`); // như số ghi trên nhãn ổ
    const { online, data: d } = await api('GET', '/admin/disks'), drives = (l) => l.map((x) => `${x}:`).join(' '), title = head('Ổ đĩa, RAID', el('span', { cls: `tag ${online ? 'on' : ''}` }, online ? 'App Máy Chủ đang chạy' : 'App Máy Chủ chưa chạy'));
    if (!d) return [title, empty('Chưa có thông tin ổ đĩa', 'Mở app FixNhanh Máy Chủ bản 1.4 trở lên trên máy chủ. Khoảng một phút sau ổ đĩa sẽ hiện ở đây.', null, 'disk')];
    const bad = [...d.disks.filter((x) => x.bad).map((x) => `Ổ ${x.name}: ${x.state.toLowerCase()}. Hãy sao lưu ngay và chuẩn bị thay ổ.`), ...d.raids.filter((x) => x.bad && !x.busy).map((x) => `RAID ${x.name} thiếu hoặc hỏng ổ. Hãy sao lưu ngay và thay ổ hỏng.`)], home = d.vols.find((v) => v.store), free = d.disks.filter((x) => x.use.startsWith('Trống')).length;
    if (home?.size && home.left / home.size < 0.05) bad.push(`Ổ ${home.letter}: chứa kho S3 sắp đầy.`);
    const state = (x, t) => el('td', {}, el('span', { cls: `tag ${x.bad ? 'bad' : 'on'}` }, t));
    return [title, bad.map((x) => el('p', { cls: 'note err' }, x)), !online && el('p', { cls: 'note' }, `Số liệu lúc ${date(d.at)}. Mở app Máy Chủ để cập nhật.`),
      home && el('div', { cls: 'panel stack' }, el('div', { cls: 'row between' }, el('h2', {}, `Kho S3 nằm ở ổ ${home.letter}:${home.label ? ` (${home.label})` : ''}`), el('span', { cls: 'mute' }, `Còn trống ${gb(home.left)} trong ${gb(home.size)}`)), meter(home.size - home.left, home.size), el('p', { cls: 'mute small' }, `Kho đang chiếm ${gb(d.used)}.`)),
      el('h2', {}, 'Ổ trong máy'), table(['Ổ', 'Loại', 'Dung lượng', 'Ký tự', 'Tình trạng', 'Đang dùng cho'], d.disks.map((x) => tr(lead('disk', el('b', {}, x.name)), x.type, gb(x.size), drives(x.letters) || '–', state(x, x.state), x.store ? `${x.use}, chứa kho S3` : x.use))),
      el('h2', {}, 'RAID của Windows'), d.raids.length ? table(['Tên', 'Kiểu', 'Dùng được', 'Ký tự', 'Tình trạng'], d.raids.map((x) => tr(lead('server', el('b', {}, x.name)), x.level, gb(x.size), drives(x.letters) || '–', state({ bad: x.bad && !x.busy }, x.busy ? 'Đang dựng lại' : x.bad ? 'Thiếu hoặc hỏng ổ' : `Tốt, ${x.count} ổ`)))) : el('p', { cls: 'mute' }, 'Chưa có RAID nào.'),
      el('div', { cls: 'panel stack' }, el('h2', {}, 'Tạo RAID, chuyển kho sang ổ khác'), el('p', {}, free >= 2 ? `Máy đang có ${free} ổ trống, tạo RAID được.` : `Muốn tạo RAID cần từ 2 ổ trống, máy đang có ${free}.`), el('p', { cls: 'mute' }, 'Việc này làm trên máy chủ: mở app FixNhanh Máy Chủ, mục Ổ đĩa, RAID. Windows phải hỏi quyền quản trị ngay tại máy, nên web chỉ xem được.'))];
  },
  async system() {
    const [s, up, mc] = await Promise.all([api('GET', '/admin/system'), api('GET', '/admin/update').catch(() => null), api('GET', '/admin/machine').catch(() => null)]);
    const m = s.minio;
    const facts = (l) => el('dl', { cls: 'facts' }, l.map(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
    const warn = [m && s.promised > m.total && `Đã cấp ${size(s.promised)} hạn mức nhưng ổ đĩa chỉ có ${size(m.total)}. Nếu khách dùng hết, máy chủ sẽ đầy.`, m && m.total && m.free / m.total < 0.1 && 'Ổ đĩa còn dưới 10%. Hãy thêm dung lượng sớm.', !s.mail && 'Chưa cấu hình email: khách không tự lấy lại mật khẩu được và không cần xác minh khi đăng ký.', !s.https && 'Trang chưa chạy HTTPS. Chỉ nên dùng như vậy khi thử trên máy.'].filter(Boolean);
    return [head('Máy chủ', el('span', { cls: `tag ${m ? 'on' : 'bad'}` }, m ? 'MinIO đang chạy' : 'Không đọc được trạng thái MinIO')), warn.map((w) => el('p', { cls: 'note' }, w)), up && updateBox(up), mc && machineBox(mc),
      m && el('div', { cls: 'panel stack' }, el('div', { cls: 'row between' }, el('h2', {}, `Ổ đĩa: đã dùng ${size(m.used)} trong ${size(m.total)}`), el('span', { cls: 'mute' }, `Còn trống ${size(m.free)}`)), meter(m.used, m.total)),
      el('div', { cls: 'halves' }, el('div', { cls: 'panel stack' }, el('h2', {}, 'Lưu trữ'), facts([['Phiên bản MinIO', m?.version || '–'], ['Đã chạy', m ? span(m.uptime) : '–'], ['Ổ đĩa tốt', m ? `${m.healthy} / ${m.drives}` : '–'], ['Địa chỉ S3', s.s3Url], ['Hạn mức đã cấp', size(s.promised)], ['Đang tải lên', num(s.uploads)]])),
        el('div', { cls: 'panel stack' }, el('h2', {}, 'Web'), facts([['Node.js', s.app.node], ['Đã chạy', span(s.app.uptime)], ['Bộ nhớ', size(s.app.memory)], ['Cơ sở dữ liệu', size(s.app.db)], ['Địa chỉ web', s.appUrl], ['Người đang đăng nhập', num(s.sessions)], ['Đo dung lượng mỗi', `${s.scanSeconds} giây`]]))),
      el('h2', {}, 'Công cụ'), el('div', { cls: 'tools' },
        tool('disk', 'Đo lại dung lượng', 'Quét mọi bucket và cập nhật số liệu ngay.', 'Đo lại', async () => { const r = await api('POST', '/admin/system/rescan'); await again(`Đã đo ${r.done} bucket`); }),
        tool('trash', 'Dọn lượt tải lên dở', `${s.stale} lượt đã treo hơn 1 giờ, đang giữ chỗ dung lượng.`, 'Dọn', async () => { const r = await api('POST', '/admin/system/clean-uploads'); await again(`Đã dọn ${r.done} lượt`); }),
        tool('mail', 'Thử gửi email', s.mail ? `Gửi một email thử tới ${state.me.user.email}.` : 'Điền SMTP trong file .env để dùng.', 'Gửi thử', async () => { await api('POST', '/admin/system/test-mail'); toast('Đã gửi, hãy kiểm tra hộp thư'); }, !s.mail),
        tool('save', 'Sao lưu cơ sở dữ liệu', 'Gồm tài khoản, gói, cài đặt. Không gồm file của khách. Có chứa mật khẩu đã mã hoá, hãy cất nơi an toàn.', 'Tải về', () => { location.href = '/api/admin/backup'; }))];
  },
  async settings() {
    const s = await api('GET', '/admin/settings');
    const on = (k) => s[k] === '1';
    const sec = (t, ...k) => el('div', { cls: 'panel stack' }, el('h2', {}, t), ...k);
    const f = form(el('div', { cls: 'set' }, el('div', {}, sec('Chung', field('Tên trang', 'site_name', { required: true, maxlength: 60, value: s.site_name }), field('Dòng thông báo cố định', 'announcement', { tag: 'textarea', maxlength: 500, value: s.announcement }, 'Hiện trên đầu mọi trang. Để trống nếu không cần.'), field('Liên hệ hỗ trợ', 'contact', { maxlength: 300, value: s.contact, placeholder: 'Email, số điện thoại hoặc đường dẫn' }, 'Hiện ở chân trang chủ.'),
      el('fieldset', { cls: 'swatches' }, el('legend', {}, 'Màu của trang'), Object.entries(s.colors).map(([id, c]) => el('label', { cls: 'sw' }, el('input', { type: 'radio', name: 'color', value: id, checked: id === s.color, onchange: () => window.setColor(c.main, c.mark) }), el('i', { style: `background:linear-gradient(135deg,${c.main} 62%,${c.mark} 62%)` }), c.name)))), sec('Điều khoản sử dụng', field('Nội dung', 'terms', { tag: 'textarea', maxlength: 20000, value: s.terms, style: 'min-height:180px' }, 'Có nội dung thì trang đăng ký và chân trang chủ sẽ hiện liên kết.'))), el('div', {}, sec('Đăng ký', check('Cho phép đăng ký mới', 'registration', on('registration')), check('Quản trị viên duyệt từng tài khoản', 'approve_signup', on('approve_signup'), 'Khách đăng ký xong phải chờ duyệt mới đăng nhập được.'), field('Chặn đuôi email', 'blocked_domains', { tag: 'textarea', value: s.blocked_domains, placeholder: 'mailinator.com, tempmail.dev' }, 'Cách nhau bằng dấu phẩy hoặc xuống dòng. Chặn cả tên miền con.')),
    sec('Tính năng cho khách', check('Bucket công khai', 'allow_public', on('allow_public'), 'Tắt thì khách không bật mới được. Bucket đang công khai không đổi.'), check('Hộp nhận file', 'allow_boxes', on('allow_boxes'), 'Tắt thì mọi hộp ngừng nhận file.'), check('Nhập từ URL', 'allow_import', on('allow_import'))),
    sec('Bảo trì', check('Đóng web để bảo trì', 'maintenance', on('maintenance'), 'Chỉ quản trị viên vào được. Access key S3 của khách vẫn chạy.')))), 'Lưu cài đặt', async (v) => {
      const flags = Object.fromEntries(['registration', 'approve_signup', 'maintenance', 'allow_public', 'allow_boxes', 'allow_import'].map((k) => [k, !!v[k]]));
      await api('PUT', '/admin/settings', { ...v, ...flags }); await loadConfig(); await again('Đã lưu cài đặt');
    });
    return [head('Cài đặt'), f];
  },
};
const tool = (ic, t, d, label, fn, disabled) => el('div', {}, icon(ic), el('div', { cls: 'grow' }, el('b', {}, t), el('div', { cls: 'mute small' }, d)), btn(label, fn, 'sm', { disabled }));

function editPlan(p) {
  formDialog(p ? `Sửa gói ${p.name}` : 'Thêm gói', [
    field('Tên gói', 'name', { required: true, value: p?.name || '' }), field('Mô tả', 'description', { value: p?.description || '' }),
    field('Dung lượng (GB)', 'quota', { type: 'number', step: 'any', min: 0.001, required: true, value: p ? p.quota_bytes / GB : 10 }),
    field('Tối đa mỗi file (GB)', 'file', { type: 'number', step: 'any', min: 0.001, required: true, value: p ? p.max_file_bytes / GB : 2 }),
    field('Số bucket', 'max_buckets', { type: 'number', min: 0, required: true, value: p?.max_buckets ?? 5 }), field('Số key', 'max_keys', { type: 'number', min: 0, required: true, value: p?.max_keys ?? 5 }),
    check('Cho khách xin gói này', 'requestable', p ? !!p.requestable : true), !p?.is_default && check('Dùng làm gói mặc định khi đăng ký', 'is_default', false)],
  'Lưu gói', async (v) => { await api(p ? 'PUT' : 'POST', `/admin/plans${p ? `/${p.id}` : ''}`, { ...v, quota_bytes: Math.round(v.quota * GB), max_file_bytes: Math.round(v.file * GB) }); await again('Đã lưu gói'); });
}
