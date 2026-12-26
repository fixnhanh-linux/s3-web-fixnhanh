import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { until } from './helpers.js';
import { base, opt, poll, read, run, say, see, sh } from './maychu-gia.js';

const shot = async (tab, name) => { await say(`the ${tab}`); await new Promise((r) => setTimeout(r, 2500)); await say(`ve ${path.join(base, name)}`); if (process.env.HINH) fs.copyFileSync(path.join(base, name), path.join(process.env.HINH, name)); };
const pic = (name) => process.env.HINH && fs.copyFileSync(path.join(run, name), path.join(process.env.HINH, name));
const wait = (cmd, ok, ms = 20000) => until(async () => { const t = (await say(cmd)).split('|'); return !t.includes('True') && ok(t) && t; }, ms).catch(async (e) => { throw new Error(`${e.message}\n${await say(cmd)}\n${read('tin.txt')}`); });
const old = (n) => `fixnhanh-2026120${n}-030000.tar.gz`, auto = '/var/backups/fixnhanh/tu-dong', out = path.join(run, "Sao lưu 'nhà'", 'FixNhanh-sao-luu');

test('ổ đĩa được ghi lên web', opt, async () => {
  await see((x) => x.head.startsWith('Trang đang chạy')); await poll(); const o = JSON.parse(await until(async () => { await poll(); return sh('cat /web/data/cap-nhat/o-dia.json 2>/dev/null || true'); }));
  assert.equal(o.disks.length, 5); assert.deepEqual([o.disks[0].store, o.disks[1].use, o.disks[2].use], [true, 'RAID phần cứng', 'Trống, tạo RAID được']); assert.equal(o.vols.filter((v) => v.store).length, 1); assert.equal(o.used, 5e6);
});
test('sao lưu: liệt kê, kiểm tra, chép, xoá đúng bản đang chọn', opt, async () => {
  sh(`mkdir -p ${auto} /t/s3-fixnhanh_app/_data /t/s3-fixnhanh_minio/_data && cd /t && touch .env s3-fixnhanh_app/_data/app.db && tar -czf ${auto}/${old(1)} s3-fixnhanh_app s3-fixnhanh_minio .env && cp ${auto}/${old(1)} ${auto}/${old(2)} && printf hong >/var/backups/fixnhanh/${old(3)} && touch ${auto}/khac.tar.gz`);
  await say('the 5'); await wait('xemluu', (t) => t[3].split(';').length === 3); assert.match((await say('xemluu')).split('|')[3], new RegExp(`^${old(3)},False,False,Trong WSL;${old(2)},True,False,Tự động`));
  assert.equal(await say(`chonluu ${old(3)}`), '1'); await say('thuluu'); await wait('xemluu', (t) => t[2].startsWith('Bản này bị hỏng')); await say(`chonluu ${old(2)}`); await say('thuluu'); await wait('xemluu', (t) => t[2].includes('còn tốt'));
  await say('hoi khong'); await say('xoaluu'); sh(`test -e ${auto}/${old(2)}`); await say('hoi co'); await say(`chonluu ${old(3)}`); await say('xoaluu'); await wait('xemluu', (t) => t[3].split(';').length === 2); sh(`test ! -e /var/backups/fixnhanh/${old(3)} && test -e ${auto}/${old(2)} && test -e ${auto}/khac.tar.gz`);
  await say(`chonluu ${old(1)}`); await say('chepluu'); await wait('xemluu', (t) => t[2].startsWith('Đã chép sang')); assert.ok(fs.existsSync(path.join(path.dirname(out), old(1))));
});
test('sao lưu: tự chép bản mới nhất sang ổ khác, giữ đúng số bản, không xoá file lạ', opt, async () => {
  fs.mkdirSync(out); for (let i = 1; i <= 8; i++) fs.writeFileSync(path.join(out, `fixnhanh-2025010${i}-030000.tar.gz`), 'x'); fs.writeFileSync(path.join(out, 'anh cuoi.tar.gz'), 'x'); await say('chonnoi'); await wait('xemluu', (t) => t[2].startsWith('Đã chép bản mới nhất'));
  const l = fs.readdirSync(out).sort(); assert.equal(l.length, 8); assert.ok(l.includes('anh cuoi.tar.gz') && l.includes(old(2)) && !l.includes('fixnhanh-20250102-030000.tar.gz') && l.includes('fixnhanh-20250103-030000.tar.gz')); await shot(5, 'luu.png');
  await say(`chonluu ${old(1)}`); const n = read('tin.txt').length; fs.rmSync(out, { recursive: true }); fs.renameSync(path.dirname(out), path.join(run, 'mat')); fs.writeFileSync(path.join(run, 'Sao'), ''); // thư mục biến mất như khi rút ổ
  await say('chonnoi').catch(() => {}); await wait('xemluu', (t) => t[2].includes('Không thấy thư mục')); assert.match(read('tin.txt').slice(n), /BAO Chưa chép được bản sao lưu sang ổ khác/); await until(() => sh('cat /bao 2>/dev/null || true').includes('Không thấy thư mục')); fs.renameSync(path.join(run, 'mat'), path.dirname(out));
});
test('khách hàng: xem, duyệt, khoá, không khoá quản trị; mật khẩu chỉ đi qua ống', opt, async () => {
  await say('the 4'); const t = await wait('xemkhach', (x) => x[2].includes('3 tài khoản')); assert.match(t[2], /1 khách chờ duyệt, 2 báo cáo vi phạm/); assert.match(t[3], /moi@test\.local,Free,0 MB \/ 5 GB,0,Chưa lần nào,Chờ duyệt/); assert.match(t[3], /day@test\.local.*Hết chỗ/); await shot(4, 'khach.png');
  await say('chonkhach moi@test.local'); await say('doikhach active'); await wait('xemkhach', (x) => x[1] === 'Đã mở moi@test.local.'); assert.match(sh('cat /tro-ly'), /^trangthai 2 active$/m); await say('chonkhach chu@test.local'); await say('doikhach banned'); assert.doesNotMatch(sh('cat /tro-ly'), /trangthai 1/);
  await say('datmk'); await wait('xemkhach', (x) => x[1].startsWith('Đã đặt mật khẩu mới cho chu@test.local')); assert.equal(sh('cat /mat-khau'), "mat khau 'moi'"); assert.doesNotMatch(sh('cat /tro-ly /viec'), /mat khau/); pic('matkhau.png');
});
test('công cụ: khám, mã QR, đo mạng, dọn Docker', opt, async () => {
  await say('the 6'); await say('kham'); const [, foot, all] = await wait('xemkham', (t) => /lỗi cần sửa|nên lưu ý/.test(t[1]), 60000); for (const x of ['[Tốt] Trang web: Đang chạy, bản 1.0.', '[Tốt] Giờ của Linux', '[Tốt] Dữ liệu tài khoản', '[Lưu ý] Tên miền trang: Chưa nối', '[Lưu ý] Bản lưu ở ổ khác: Đang chép sang', '[Lưu ý] Tài khoản quản trị: 1 tài khoản chưa bật']) assert.ok(all.includes(x), `${x}\n${all}`); assert.match(foot, /\d+ điều nên lưu ý/); await shot(6, 'congcu.png');
  await say('maqr'); await until(() => fs.existsSync(path.join(run, 'ma.png'))); pic('qr.png'); await wait('xemkham', () => true); await say('donocker'); await wait('xemkham', (t) => t[1] === 'Đã dọn, lấy lại 1.2GB.'); await say('domang'); await wait('xemkham', (t) => /^Tải xuống [\d.,]+ [MK]b\/s, tải lên [\d.,]+ [MK]b\/s/.test(t[1]), 40000);
});
test('theo dõi: số liệu từng phần, ghi lần ngắt và báo khi chạy lại', opt, async () => {
  await say('the 3'); await until(async () => /Trang web,1\.25%,80\.5MB,10MB \/ 20MB/.test(await say('xemtheo'))); assert.match(await say('xemtheo'), /Hôm nay 100%.*\|\d+%\|.*GB \/ .*GB\|/);
  sh('touch /hong; rm /bat'); await until(async () => { await poll(); return /Đang ngắt,Trang không trả lời/.test(read('cfg/theo-doi.json')) || JSON.parse(read('cfg/theo-doi.json') || '{"Gaps":[]}').Gaps.some((g) => g.To === 0); }, 30000); sh('rm /hong; touch /bat'); await until(async () => { await poll(); return JSON.parse(read('cfg/theo-doi.json')).Gaps.at(-1).To > 0; }, 40000);
  const g = JSON.parse(read('cfg/theo-doi.json')).Gaps; assert.equal(g.length, 1); assert.equal(g[0].Why, 'Trang không trả lời'); await see((x) => x.head.startsWith('Trang đang chạy')); await shot(3, 'theodoi.png'); await shot(0, 'chinh2.png'); assert.doesNotMatch(read('tin.txt'), /LOI LUONG/);
});
