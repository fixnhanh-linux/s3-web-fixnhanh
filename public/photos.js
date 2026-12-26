import { api, btn, confirmDialog, copy, date, el, empty, form, num, options, field, toast } from './ui.js';
import { icon } from './icons.js';
import { go } from './app.js';
/* Tự sao lưu ảnh iPhone bằng app Phím tắt có sẵn, không cần cài app. */
const PAGE = '/anh-iphone';
const b = (t) => el('b', {}, t);
const steps = (...l) => el('ol', { cls: 'steps' }, l.map((s) => el('li', {}, s)));
const part = (n, title, ...k) => el('div', { cls: 'panel stack' }, el('h2', {}, `${n}. ${title}`), ...k);

export async function photosPage() {
  const [{ link: l }, buckets] = await Promise.all([api('GET', '/photo-link'), api('GET', '/buckets')]);
  const intro = [el('h1', {}, 'Sao lưu ảnh iPhone'), el('p', { cls: 'mute' }, 'Ảnh mới tự lên kho mỗi ngày bằng app Phím tắt có sẵn trên iPhone, không phải cài gì thêm. Xoá ảnh trên iPhone thì bản trên kho vẫn còn.')];
  if (!l) return [...intro, buckets.length ? el('div', { cls: 'panel stack' }, form([field('Lưu ảnh vào kho', 'bucket', { tag: 'select', options: options(buckets.map((x) => [x.name, x.name])) }, 'Ảnh nằm trong thư mục Ảnh iPhone, chia theo năm và tháng.')], 'Bật', async (v) => { await api('POST', '/photo-link', v); go(PAGE, true); }))
    : empty('Chưa có kho nào', 'Tạo một kho trước rồi quay lại đây.', el('a', { cls: 'btn main', href: '/buckets' }, 'Tạo kho'), 'bucket')];

  const count = el('b', {}), last = el('p', { cls: 'mute' }), bad = el('div', { cls: 'note err', hidden: true });
  const draw = (x) => {
    count.textContent = x.received ? `Đã nhận ${num(x.received)} ảnh và video` : 'Chưa nhận ảnh nào';
    last.textContent = x.lastAt ? `Lần gần nhất: ${date(x.lastAt)}` : 'Làm xong phần 2, bấm chạy thử là số này tăng lên.';
    bad.hidden = !x.error; bad.textContent = x.error ? `${date(x.errorAt)}: ${x.error}` : '';
  };
  draw(l);
  // Đang mở trang thì tự cập nhật, để chạy thử phím tắt là thấy ngay.
  const tick = setInterval(async () => { if (!count.isConnected) return clearInterval(tick); if (!document.hidden) try { const r = await api('GET', '/photo-link'); if (r.link) draw(r.link); } catch { /* lần sau hỏi lại */ } }, 5000);
  const renew = () => confirmDialog('Đổi liên kết?', 'Liên kết cũ ngừng nhận ảnh ngay. Bạn phải dán liên kết mới vào phím tắt.', 'Đổi liên kết', async () => { await api('POST', '/photo-link', { bucket: l.bucket, renew: true }); toast('Đã đổi liên kết'); go(PAGE, true); });
  const off = () => confirmDialog('Tắt sao lưu ảnh?', 'Liên kết ngừng nhận ảnh. Ảnh đã lên kho vẫn còn.', 'Tắt', async () => { await api('DELETE', '/photo-link'); go(PAGE, true); });
  return [...intro, bad,
    el('div', { cls: 'panel stack' }, el('div', { cls: 'row between' }, el('div', {}, count, last), el('a', { cls: 'btn', href: `/b/${l.bucket}?p=${encodeURIComponent(l.received ? l.folder : '')}` }, icon('folder'), 'Xem ảnh trên kho'))),
    part(1, 'Chép liên kết', el('p', {}, 'Liên kết này chỉ gửi ảnh vào được, không xem hay xoá được gì. Đừng đưa cho người khác.'),
      el('div', { cls: 'secret' }, el('code', {}, l.url), btn('Sao chép', () => copy(l.url), 'sm main'))),
    part(2, 'Tạo phím tắt', el('p', { cls: 'mute' }, 'Làm một lần, chừng 3 phút. Tên trong ngoặc là tên tiếng Anh, dùng khi iPhone của bạn hiện khác.'), steps(
      ['Mở app ', b('Phím tắt'), ' (Shortcuts), bấm ', b('+'), ' ở góc trên.'],
      ['Tìm và thêm ', b('Tìm ảnh'), ' (Find Photos). Bấm ', b('Thêm bộ lọc'), ' (Add Filter), chọn ', b('Ngày chụp'), ' (Date Taken), ', b('trong vòng'), ' (is in the last), ', b('2 ngày'), '.'],
      ['Tìm và thêm ', b('Lặp lại với từng mục'), ' (Repeat with Each).'],
      ['Tìm và thêm ', b('Lấy nội dung của URL'), ' (Get Contents of URL), kéo vào giữa hai dòng Lặp lại và Kết thúc lặp lại. Dán liên kết ở phần 1 vào ô URL.'],
      ['Bấm mũi tên cạnh ô URL. ', b('Phương thức'), ' (Method) chọn ', b('POST'), '. ', b('Nội dung yêu cầu'), ' (Request Body) chọn ', b('Tệp'), ' (File). Ô Tệp chọn ', b('Mục lặp lại'), ' (Repeat Item).'],
      ['Đặt tên là Sao lưu ảnh, bấm nút chạy ', b('▶'), '. iPhone hỏi quyền thì chọn ', b('Luôn cho phép'), '. Số ảnh ở đầu trang này sẽ tăng lên.'])),
    part(3, 'Cho chạy mỗi ngày', steps(
      ['Trong app Phím tắt, mở thẻ ', b('Tự động hoá'), ' (Automation), bấm ', b('+'), '.'],
      ['Chọn ', b('Thời gian trong ngày'), ' (Time of Day), đặt giờ bạn thường ở nhà và đang dùng máy, ví dụ 21:00, ', b('Hằng ngày'), ' (Daily).'],
      ['Chọn ', b('Chạy ngay'), ' (Run Immediately), rồi chọn phím tắt ', b('Sao lưu ảnh'), '.'])),
    el('div', { cls: 'panel stack' }, el('h2', {}, 'Nên biết'), el('ul', { cls: 'steps' }, [
      'Ảnh đã gửi rồi thì trang tự bỏ qua, không lưu hai bản.', 'Muốn gửi cả ảnh cũ: đổi 2 ngày thành số ngày lớn hơn, chạy một lần rồi đổi lại. Nên chia nhiều lượt, cắm sạc và để máy sáng.',
      'Vài ngày không chạy được thì tăng số ngày trong bộ lọc để không sót ảnh.', 'Ảnh Zalo chỉ lên kho khi Zalo đã lưu ảnh đó vào ứng dụng Ảnh. Tin nhắn Zalo thì không lấy được.', /^http:/.test(l.url) && 'Trang đang chạy trong mạng nội bộ, nên iPhone phải cùng Wi-Fi với máy chủ.'].filter(Boolean).map((t) => el('li', {}, t))),
    el('div', { cls: 'row' }, btn('Đổi liên kết', renew), btn('Tắt', off, 'bad')))];
}
