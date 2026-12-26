import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { until } from './helpers.js';
import { LXSS, OK, SVC, app, base, disks, opt, poll, read, run, say, see, sh, start, val, wsl } from './maychu-gia.js';

test('thấy trang đang chạy, giữ WSL sống, đọc nhật ký', opt, async () => {
  const s = await see((x) => x.head.startsWith('Trang đang chạy')); assert.equal(s.parts, 'app:running,minio:running,clamav:running'); assert.ok(s.mem > 500); assert.ok(s.hold); assert.ok(fs.existsSync(path.join(base, 'giu')));
  await say(`ve ${path.join(base, 'chinh.png')}`); await until(async () => /nhật ký của app/.test(await say('nhatky'))); await say(`venk ${path.join(base, 'nhatky.png')}`);
  if (process.env.HINH) for (const f of ['chinh.png', 'nhatky.png']) fs.copyFileSync(path.join(base, f), path.join(process.env.HINH, f));
});
test('sao lưu vào thư mục Windows có dấu và dấu nháy, trang chạy lại sau đó', opt, async () => {
  await say('saoluu'); await see((x) => x.foot.startsWith('Đã sao lưu vào')); const l = fs.readdirSync(path.join(run, "Sao lưu 'nhà'")); assert.equal(l.length, 1); assert.match(l[0], /^fixnhanh-\d{8}-\d{6}\.tar\.gz$/); await see((x) => x.head.startsWith('Trang đang chạy'));
});
test('khôi phục đúng bản sao lưu, mở cửa sổ nối tên miền', opt, async () => {
  sh("sed -i 's/^PORT=.*/PORT=8088\\nLA=1/' /opt/fixnhanh-s3/.env"); await say('khoiphuc'); await see((x) => x.foot === 'Đã khôi phục bản sao lưu.'); sh('! grep -q LA=1 /opt/fixnhanh-s3/.env');
  fs.writeFileSync(path.join(run, 'Tải về', 'cài đặt.sh'), '#!/usr/bin/env bash\n# FixNhanh S3: thử\necho TEN-MIEN\nexit 0\n__GOI_CAI_DAT__\n'); await say('tenmien'); await until(() => read('tin.txt').includes('CUASO Ubuntu-24.04 /root/noi-ten-mien.sh')); assert.match(sh('echo | bash /root/noi-ten-mien.sh'), /TEN-MIEN/);
});
test('bật và tắt lịch sao lưu', opt, async () => {
  await say('lich'); await see((x) => x.auto === 'True'); sh('test -e /lich && grep -q "20:00:00 UTC" /etc/systemd/system/fixnhanh-backup.timer'); await say('lich'); await see((x) => x.auto === 'False'); sh('test ! -e /lich');
});
test('cập nhật: từ chối file lạ, chạy file thật không chờ người gõ', opt, async () => {
  const f = path.join(run, 'Tải về', 'cài đặt.sh'); fs.writeFileSync(f, '#!/bin/bash\ntouch /la\n'); await say('capnhat'); assert.match(read('tin.txt'), /không phải file cài/); sh('test ! -e /la');
  const real = (end) => `#!/usr/bin/env bash\n# FixNhanh S3: thử\n: </dev/tty && echo CO_TTY\necho "$*" >/doi\n${end}\n__GOI_CAI_DAT__\n`;
  fs.writeFileSync(f, real("printf '\\033[1;34m>> Hoan tat\\033[0m\\n'; exit 0")); await say('capnhat'); await see((x) => x.foot === 'Đã cập nhật trang.'); assert.equal(sh('cat /doi').trim(), '--no-tunnel');
  fs.writeFileSync(f, real("printf '\\033[31m[LOI] Het cho trong\\033[0m\\n' >&2; exit 1")); sh("sed -i 's/=scan/=tunnel,scan/' /opt/fixnhanh-s3/.env"); await say('capnhat'); await see((x) => x.foot === 'Lỗi: Het cho trong'); assert.equal(sh('cat /doi').trim(), '');
});
test('trang chết thì tự bật lại; mất đường ra Internet thì nối lại', opt, async () => {
  await see((x) => x.head.startsWith('Trang đang chạy')); sh('rm /bat; : >/viec'); await until(async () => { await poll(); return sh('cat /viec').includes('compose up -d'); }, 30000); await see((x) => x.head.startsWith('Trang đang chạy'));
  sh("sed -i 's#^APP_URL=.*#APP_URL=https://127.0.0.1:1#' /opt/fixnhanh-s3/.env; : >/viec"); await until(async () => { await poll(); return sh('cat /viec').includes('compose restart proxy tunnel'); }, 40000);
  assert.match((await see((x) => x.net === 'False')).head, /Internet chưa vào được/); sh("sed -i 's#^APP_URL=.*#APP_URL=http://localhost:8088#' /opt/fixnhanh-s3/.env"); assert.match(read('tin.txt'), /BAO (Trang không trả lời|Khách không vào được)/);
});
const win = (ok) => until(async () => { const [busy, foot] = (await say('xemwin')).split('|'); return busy === 'False' && ok(foot) && foot; }, 15000).catch(async (e) => { throw new Error(`${e.message} ${await say('xemwin')}`); });
test('Windows: app tự chạy tắt bật được, app điều khiển từ xa phải hỏi lại', opt, async () => {
  await say('the 2'); assert.equal(await say('chon Ứng dụng chat'), 'False'); assert.match(val(`Nguoi\\${OK}`, 'Ứng dụng chat'), /^03/); assert.equal(await say('chon Ứng dụng chat'), 'True'); assert.match(val(`Nguoi\\${OK}`, 'Ứng dụng chat'), /^02/);
  await say('hoi khong'); assert.equal(await say('chon AnyDesk'), 'True'); assert.equal(val(`May\\${OK}`, 'AnyDesk'), null); assert.match(read('tin.txt'), /Tắt tự chạy cho AnyDesk/); await say('hoi co');
});
test('Windows: dịch vụ tắt rồi bật lại đúng như cũ', opt, async () => {
  await say('dichvu'); await win((x) => x === 'Đã tắt dịch vụ ít dùng.'); for (const n of ['DiagTrack', 'XblGameSave', 'MapsBroker']) assert.equal(val(`${SVC}\\${n}`, 'Start'), '0x4'); assert.equal(read('sc.txt'), 'config DiagTrack start= disabled\nstop DiagTrack\nconfig XblGameSave start= disabled\nstop XblGameSave\n');
  await say('dichvu'); await win((x) => x === 'Đã bật lại dịch vụ như cũ.'); assert.equal(val(`${SVC}\\DiagTrack`, 'Start'), '0x2'); assert.equal(val(`${SVC}\\XblGameSave`, 'Start'), '0x3');
  await say('hieuung'); await win((x) => x === 'Đã tắt hiệu ứng.'); assert.equal(val('Nguoi\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', 'EnableTransparency'), '0x0');
});
test('Windows: dọn file tạm cũ, giữ file mới và không đi theo lối tắt', opt, async () => {
  const tam = path.join(run, 'Rác tạm của máy'); await say('don'); await win((x) => /^Đã xoá 2 file tạm, 5 MB/.test(x)); assert.deepEqual(fs.readdirSync(tam).sort(), ['cu', 'loi-tat', 'moi.tmp'].filter((x) => fs.existsSync(path.join(tam, x))).sort()); assert.ok(fs.existsSync(path.join(tam, 'moi.tmp'))); assert.ok(!fs.existsSync(path.join(tam, 'cu.tmp'))); assert.ok(!fs.existsSync(path.join(tam, 'cu', 'sau'))); assert.equal(fs.statSync(path.join(base, 'quan-trong', 'giu.txt')).size, 3e6);
});
test('Windows: danh sách app và đóng app', opt, async () => {
  const kid = path.join(base, 'app-nang.exe'); fs.copyFileSync(wsl, kid); const k = spawn(kid, ['--exec', 'cat'], { stdio: ['pipe', 'ignore', 'ignore'] }); await until(async () => (await say('nang')).split('\n').some((x) => /^app-nang\|\d+\|$/.test(x)));
  const all = await say('nang'); assert.match(all, /^svchost\|\d+\|Của Windows$/m); assert.match(all, /^explorer\|\d+\|Của Windows$/m); assert.equal(await say('dong app-nang'), 'True|Điều khiển từ xa|Điều khiển từ xa'); await until(() => k.exitCode !== null || k.signalCode !== null); assert.equal((await say('dong AnyDesk')).split('|')[0], 'False'); fs.writeFileSync(path.join(base, 'giu'), '');
  await say(`ve ${path.join(base, 'win.png')}`); if (process.env.HINH) fs.copyFileSync(path.join(base, 'win.png'), path.join(process.env.HINH, 'win.png'));
});
test('Windows: đặt bộ nhớ WSL, giữ dòng khác, khởi động lại WSL và trang', opt, async () => {
  await say('bonho 6'); await see((x) => x.foot === 'Đã áp dụng mức bộ nhớ mới.'); assert.equal(read('wslconfig'), '# của tôi\r\n[wsl2]\r\nmemory=6GB\r\nprocessors=4\r\n[experimental]\r\nsparseVhd=true\r\n'); assert.match(read('wslconfig.cu'), /memory=2GB/); assert.equal(fs.readFileSync(path.join(base, 'tat-wsl'), 'utf8'), 'x');
  await see((x) => x.hold && x.head.startsWith('Trang đang chạy')); await say('hoi khong'); await say('bonho 0'); assert.doesNotMatch(read('wslconfig'), /memory/); await say('hoi co');
});
const drive = async (ok = () => true) => { const [busy, foot, where, rows] = (await say('xemo')).split('|'); return busy === 'False' && !foot.startsWith('Đang') && ok(foot) && { foot, where, rows }; };
const seeDrive = (ok) => until(() => drive(ok), 15000).catch(async (e) => { throw new Error(`${e.message} ${await say('xemo')}`); });
test('Ổ đĩa: hiện đúng từng ổ và chỗ chứa kho; chỉ ổ trống mới tạo được RAID', opt, async () => {
  await say('the 1'); const s = await seeDrive((x) => x.startsWith('Có 2 ổ trống')); assert.match(s.where, /Kho đang chiếm 5 MB/); for (const x of [/LSI MegaRAID,HDD RAID,4 TB,R:,Tốt,RAID phần cứng/, /WD Red A,HDD SATA,2 TB,,Tốt,Trống, tạo RAID được/, /USB cầm tay,HDD USB,64 GB,U:,Tốt,Có dữ liệu/]) assert.match(s.rows, x);
  await say(`ve ${path.join(base, 'o.png')}`); await say('raid'); await seeDrive((x) => x.startsWith('Đã tạo RAID KHO-S3')); assert.equal(read('raid.txt'), 'Mirror\nKHO-S3\nU2|U3'); assert.match(read('tin.txt'), /Tạo RAID 1 \(soi gương\) tên KHO-S3 từ 2 ổ này/);
  fs.writeFileSync(path.join(run, 'raid-hong'), ''); await say('raid'); await seeDrive((x) => x.startsWith('Có ổ không còn trống')); fs.rmSync(path.join(run, 'raid.txt')); disks({ d3: { Free: false } }); await say('taio'); await seeDrive((x) => x.includes('có 1 ổ trống')); await say('raid'); assert.match(read('tin.txt'), /Cần ít nhất 2 ổ trống/); assert.equal(read('raid.txt'), '');
  if (process.env.HINH) { fs.copyFileSync(path.join(base, 'o.png'), path.join(process.env.HINH, 'o.png')); fs.copyFileSync(path.join(run, 'taoraid.png'), path.join(process.env.HINH, 'taoraid.png')); }
});
test('Ổ đĩa: báo khi RAID thiếu ổ hoặc ổ sắp hỏng, mỗi lỗi báo một lần', opt, async () => {
  disks({ d3: { Free: false, Health: 'Warning' }, all: { Raids: [{ Name: 'KHO-S3', Level: 'Mirror', Size: 2e12, Health: 'Warning', Op: 'Degraded', Disk: '9', Uids: ['U2', 'U3'] }] } }); for (let i = 0; i < 2; i++) { await say('taio'); await seeDrive((x) => x !== ''); }
  assert.match((await drive()).rows, /KHO-S3,RAID 1 \(soi gương\),2 TB,,Thiếu hoặc hỏng ổ/); assert.equal(read('tin.txt').match(/BAO Ổ WD Red B: cảnh báo\. RAID KHO-S3 thiếu hoặc hỏng ổ\./g).length, 1); disks(); await say('taio'); await seeDrive((x) => x.startsWith('Có 2'));
});
test('chuyển kho sang ổ khác: chỉ gợi ý ổ NTFS gắn trong; hỏng thì giữ chỗ cũ và bật lại trang', opt, async () => {
  const at = () => val(LXSS, 'BasePath'), ran = () => fs.readFileSync(path.join(base, 'lenh-wsl'), 'utf8'), to = path.join(run, 'O moi', 'Ubuntu-24.04'); await see((x) => x.head.startsWith('Trang đang chạy')); fs.writeFileSync(path.join(base, 'chuyen-hong'), ''); await say(`chuyen ${to}`); await until(() => read('tin.txt').includes('Chưa chuyển được')); await see((x) => x.head.startsWith('Trang đang chạy') && x.hold); assert.equal(at(), path.join(run, 'wsl-cu')); assert.ok(!fs.existsSync(to)); assert.match(read('tin.txt'), /Khong du cho/);
  fs.rmSync(path.join(base, 'chuyen-hong')); await say(`chuyen ${to}`); await see((x) => x.foot === `Đã chuyển kho sang ${to}.` && x.hold); assert.ok(at().endsWith(to)); assert.equal(ran().split('\n')[0], '--terminate Ubuntu-24.04'); assert.ok(ran().includes(`--manage Ubuntu-24.04 --move ${to}`));
  fs.writeFileSync(path.join(to, 'a'), ''); await say(`chuyen ${to}`); assert.match(read('tin.txt'), /đã có file/); await say('hoi khong'); await say('chuyen'); assert.match(read('tin.txt'), /CHON R /); await say('hoi co');
});
test('tắt trang thì thả WSL và không đánh thức lại; bật lại được', opt, async () => {
  await poll(); await see((x) => x.head.startsWith('Trang đang chạy')); await say('battat'); const s = await see((x) => x.head.startsWith('Trang đang tắt')); assert.ok(!s.hold); assert.ok(!fs.existsSync(path.join(base, 'giu')));
  // Lượt hỏi đang dở lúc vừa tắt có thể còn chạm WSL một lần; sau đó thì không được nữa.
  await until(async () => { fs.rmSync(path.join(base, 'dang-chay'), { force: true }); await poll(); await poll(); return !fs.existsSync(path.join(base, 'dang-chay')); }); await say('battat'); assert.ok((await see((x) => x.head.startsWith('Trang đang chạy'))).hold);
});
test('không có lỗi ngầm; thoát app thì không để lại gì', opt, async () => {
  assert.doesNotMatch(read('tin.txt'), /LOI LUONG/); await say('thoat').catch(() => {}); await until(() => app.exitCode !== null); await until(() => !fs.existsSync(path.join(base, 'giu')));
});
