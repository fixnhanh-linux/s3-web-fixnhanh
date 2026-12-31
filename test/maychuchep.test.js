import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { until } from './helpers.js';
import { base, opt, read, run, say, see, sh } from './maychu-gia.js';

/* Thẻ Chép file: lệnh `fixnhanh files` thật, docker giả ghi một file vào đúng thư mục Windows. */
const wait = (ok) => until(async () => { const t = (await say('xemchep')).split('|'); return ok(t) && t; }, 25000).catch(async (e) => { throw new Error(`${e.message}\n${await say('xemchep')}\n${read('tin.txt')}`); });
const root = path.join(run, "Sao lưu 'nhà'", 'FixNhanh-file'), file = path.join(root, 'Gui-file', '2026-12-31', 'ảnh chụp.png'), runs = () => sh("grep -o 'chep-ra.js .*' /viec || true").split('\n').filter(Boolean);
const shot = async (n) => { await say(`ve ${path.join(base, n)}`); if (process.env.HINH) fs.copyFileSync(path.join(base, n), path.join(process.env.HINH, n)); };
test('bật file gửi nhanh: hỏi chỗ, chép ngay, đánh dấu file lấy từ Internet', opt, async () => {
  await see((x) => x.head.startsWith('Trang đang chạy')); await say('the 12'); let t = await wait((x) => x[2] === 'False'); assert.match(t[4], /Chưa chọn/); assert.deepEqual(runs(), []);
  await say('tickchep File gửi nhanh'); t = await wait((x) => /^Đã chép 1 file, 2 KB/.test(x[1]) && x[0] === 'False'); assert.deepEqual(t.slice(2, 4), ['True', 'False']); assert.ok(t[4].includes(root) && /còn trống/.test(t[4])); assert.match(t[5], /Gui-file\\2026-12-31\\ảnh chụp\.png/); assert.deepEqual(runs(), ['chep-ra.js gui']);
  assert.equal(fs.readFileSync(file, 'utf8'), 'thu\n'); assert.match(fs.readFileSync(`${file}:Zone.Identifier`, 'utf8'), /ZoneId=3/); assert.match(execFileSync('attrib', [path.join(root, '.fixnhanh')], { encoding: 'utf8' }), /^\s*A?\s+H/); await shot('chepfile.png');
  await new Promise((r) => setTimeout(r, 2500)); assert.equal(runs().length, 1); // chưa tới lượt thì không chạy lại
});
test('bật kho của khách phải đồng ý; đang chép thì dừng được, chép tiếp theo lựa chọn mới', opt, async () => {
  await say('hoi khong'); await say('tickchep File trong kho'); await wait((x) => x[3] === 'False'); assert.equal(runs().length, 1); await say('hoi co'); sh('touch /chep-lau'); await say('tickchep File trong kho'); await wait((x) => x[3] === 'True' && x[0] === 'True'); await until(() => sh('ls /chep-chay 2>/dev/null || true')); assert.equal(runs().at(-1), 'chep-ra.js gui,khach');
  sh('rm -f /chep-lau'); await say('tickchep File gửi nhanh'); await wait((x) => x[0] === 'False' && x[2] === 'False' && /^Đã chép/.test(x[1])); assert.equal(runs().at(-1), 'chep-ra.js khach');
  sh('touch /chep-lau'); await say('nutchep Chép ngay'); await until(() => sh('ls /chep-chay 2>/dev/null || true')); sh('rm -f /chep-lau'); await say('nutchep Dừng'); await wait((x) => x[0] === 'False' && x[1] === 'Đã dừng.');
});
test('sao lưu thì việc chép nhường chỗ', opt, async () => {
  sh('touch /chep-lau'); await say('nutchep Chép ngay'); await until(() => sh('ls /chep-chay 2>/dev/null || true')); sh('rm -f /chep-lau'); assert.match(sh('mkdir -p /s && fixnhanh backup /s 2>&1'), /\[OK\]/); await wait((x) => x[0] === 'False' && /^Tạm dừng/.test(x[1]));
  assert.match(sh('(exec 9>/run/fixnhanh.lock; flock 9; sleep 3) & sleep 0.5; fixnhanh files /s gui 2>&1; true'), /Dang sao luu/); assert.match(sh('fixnhanh files /mnt/khongco gui 2>&1; fixnhanh files /s "gui;id" 2>&1; true'), /Khong thay thu muc[^]*Chon loai/);
});
test('hỏng thì báo một lần và nói lý do; tắt hết thì thôi, file còn nguyên', opt, async () => {
  sh('touch /chep-hong'); const n = () => read('tin.txt').split('Chưa chép hết file').length; const was = n(); await say('nutchep Chép ngay'); await wait((x) => /^Ổ đích sắp đầy/.test(x[1])); await until(() => n() > was); const one = n(); await say('nutchep Chép ngay'); await wait((x) => x[0] === 'False'); assert.equal(n(), one);
  sh('rm -f /chep-hong; : >/viec; : >/tro-ly'); await say('tickchep File trong kho'); await wait((x) => x[3] === 'False' && /^Đã tắt/.test(x[1])); await until(() => /thoigiu/.test(sh('cat /tro-ly'))); assert.deepEqual(runs(), []); assert.ok(fs.existsSync(file)); assert.equal(await say('nutchep Mở thư mục').then(() => read('tin.txt').includes(`MO ${root}`)), true); assert.doesNotMatch(read('tin.txt'), /LOI LUONG/);
});
