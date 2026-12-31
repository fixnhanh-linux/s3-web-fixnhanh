import { copy, btn, el, empty, size } from './ui.js';
import { icon } from './icons.js';
import { demoShot, state } from './app.js';

const KEYS = [['PrintScreen', 'Chụp một vùng, hoặc bấm để lấy cả cửa sổ'], ['Ctrl + Alt + U', 'Chụp một vùng rồi chép link'], ['Ctrl + PrintScreen', 'Chụp toàn màn hình'], ['Ctrl + Shift + PrintScreen', 'Chụp cửa sổ đang mở'], ['Ctrl + Alt + PrintScreen', 'Tự cuộn và chụp trang dài']];
const get = (d, ic) => el('div', { cls: 'row' }, el('a', { cls: 'btn main', href: d.url, target: '_self', download: d.name }, icon(ic), 'Tải file cài'), el('span', { cls: 'mute small' }, `${d.name}${d.version ? ` bản ${d.version}` : ''}, ${size(d.size)}`));
export const demoStore = () => el('div', { cls: 'demo-store', 'aria-hidden': 'true' }, el('ul', {}, ['anh-gia-dinh', 'tai-lieu'].map((x, i) => el('li', { cls: i ? '' : 'on' }, icon('bucket'), x))), el('ul', {}, [['folder', 'Chuyến đi 2026', ''], ['file', 'bien-xanh.jpg', '3,1 MB'], ['file', 'bao-gia.pdf', '820 KB'], ['file', 'phim-gia-dinh.mp4', '64%']].map(([ic, n, s]) => el('li', {}, icon(ic), el('span', {}, n), el('small', {}, s)))));
/** Trang giới thiệu và tải hai app cho Windows. */
export function desktopPage() {
  const d = state.cfg.desktop, k = state.cfg.desktopStore;
  if (!d && !k) return [el('h1', {}, 'App Windows'), empty('Chưa có file cài', 'Quản trị viên chưa đưa app Windows lên trang này.')];
  const f = (ic, t, p) => el('div', {}, icon(ic), el('h3', {}, t), el('p', {}, p));
  return [el('h1', {}, 'App cho Windows'),
    el('p', { cls: 'mute' }, `${d && k ? 'Hai app cài riêng, dùng một hoặc cả hai. ' : ''}File chưa có chữ ký số nên Windows có thể cảnh báo. Chỉ chạy file tải từ chính trang này: bấm “Thông tin thêm”, rồi “Vẫn chạy”.`),
    k && el('div', { cls: 'panel intro' }, el('div', { cls: 'stack' }, el('h2', {}, 'FixNhanh Kho'), el('p', { cls: 'big' }, 'Duyệt kho như một thư mục trên máy. Kéo file vào để tải lên, kéo ra để tải về.'), get(k, 'bucket'),
      el('p', { cls: 'mute small' }, 'Kéo được cả thư mục. Rớt mạng thì tự nối lại, trùng tên thì hỏi trước. Gắn được kho thành một ổ đĩa Windows, mở và lưu file bằng mọi phần mềm. Khoá kho, chia sẻ kho cho người khác, làm trang web từ kho, xem ảnh dạng lưới, đổi tên hàng loạt, tìm file trùng, đăng nhập bằng tài khoản hoặc Access key của kho S3 bất kỳ, sao lưu ra Amazon S3, Cloudflare R2 và nơi khác. Có menu và phím tắt: xem trước ảnh, mở file ra sửa rồi tự lưu lên kho, chép cắt dán, thùng rác, bản cũ, link chia sẻ và cài đặt kho.')), demoStore()),
    ...(d ? [el('div', { cls: 'panel intro' }, el('div', { cls: 'stack' }, el('h2', {}, 'FixNhanh Chụp'), el('p', { cls: 'big' }, 'Chụp màn hình rồi gửi lấy link, và tự sao lưu thư mục lên kho của bạn. Dùng cho Windows 10 và 11, không cần quyền quản trị máy.'),
      get(d, 'camera')), demoShot()),
    el('div', { cls: 'feat four' }, f('camera', 'Chụp đúng phần cần', 'Kéo chọn vùng, thả tay là có nút vẽ, chép, lưu và lấy link ngay tại chỗ. Tự cuộn để chụp trọn trang dài.'), f('edit', 'Sửa ngay trên ảnh', 'Mũi tên, khung, chữ, đánh số, tô sáng, cắt, làm mờ hoặc che kín thông tin riêng.'),
      state.cfg.drops.mode !== 'off' && f('link', 'Gửi lấy link', 'Ảnh hoặc file bất kỳ lên trang này, link được chép sẵn để dán. Tự xoá khi hết hạn.'), f('star', 'Tiện ích kèm theo', 'Ghim ảnh nổi trên màn hình, lấy mã màu, tự lưu vào thư mục Ảnh.')),
    el('section', { cls: 'panel stack' }, el('div', { cls: 'lead-i' }, icon('save'), el('h2', {}, 'Tự sao lưu thư mục')), el('p', {}, 'Chọn một thư mục, file mới và file vừa sửa tự lên kho sau vài giây.'),
      el('ol', { cls: 'steps' }, ['Cài app, bấm chuột phải biểu tượng cạnh đồng hồ, chọn Tự sao lưu thư mục.', 'Đăng nhập, bấm Thêm thư mục rồi chọn thư mục trên máy.', 'Để app tự chạy khi mở máy. Tắt máy hay mất mạng thì lần sau gửi tiếp.'].map((x) => el('li', {}, x))),
      el('p', { cls: 'mute small' }, 'Chỉ gửi một chiều: xoá file trên máy không xoá bản trên web. Kho do app tạo giữ bản cũ của file bị sửa trong 30 ngày. File đang mở ở app khác được gửi sau khi đóng.')),
    el('section', { cls: 'panel stack' }, el('h2', {}, 'Phím tắt'), el('dl', { cls: 'keys' }, KEYS.map(([k, t]) => el('div', {}, el('dt', {}, k.split(' + ').map((x) => el('kbd', {}, x))), el('dd', {}, t)))), el('p', { cls: 'mute small' }, 'Muốn dùng phím khác: bấm chuột phải biểu tượng cạnh đồng hồ, chọn Đổi phím tắt.'))] : []),
    el('details', {}, el('summary', {}, 'Kiểm tra file tải về'), [k, d].filter(Boolean).map((x) => el('div', {}, el('p', { cls: 'mute small' }, `Mã SHA-256 của ${x.name}:`), el('div', { cls: 'row' }, el('code', { cls: 'break' }, x.sha256), btn('Sao chép', () => copy(x.sha256), 'sm')))))];
}
