import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { until } from './helpers.js';
import { base, opt, read, run, say, see, sh } from './maychu-gia.js';

/* Thẻ Nhịp VPS: lệnh `fixnhanh vps` thật, docker giả. */
const wait = (ok) => until(async () => { const t = (await say('xemvps')).split('|'); return t[0] === 'False' && ok(t) && t; }, 25000).catch(async (e) => { throw new Error(`${e.message}\n${await say('xemvps')}\n${read('tin.txt')}`); });
test('chưa có web Nhịp VPS thì nói rõ; có rồi thì hiện số liệu', opt, async () => {
  await see((x) => x.head.startsWith('Trang đang chạy')); await say('the 8'); await wait((t) => /Chưa thấy web Nhịp VPS/.test(t[2] + t[3]));
  sh(`mkdir -p /opt/nhip && echo '{ "name": "proxmox-web" }' >/opt/nhip/package.json && printf 'PORT=3010\\r\\nAPP_URL=http://localhost:3010\\nAPP_KEY=khoa\\n' >/opt/nhip/.env && touch /nhip`); await say('hoivps');
  const t = await wait((x) => x[2] === 'Nhịp VPS đang chạy'); assert.match(t[3], /Khách,12;VPS,5, 1 đang lỗi;Chờ bạn xử lý,2 khoản nạp chờ duyệt;Cho thuê kho S3,Chưa nối/); assert.match(t[3], /chỉ mở được trên máy này/); await say(`ve ${path.join(base, 'vps.png')}`); if (process.env.HINH) fs.copyFileSync(path.join(base, 'vps.png'), path.join(process.env.HINH, 'vps.png'));
});
test('tắt, bật, sao lưu ra thư mục Windows, nối kho S3 không lộ khoá', opt, async () => {
  await say('nutvps Tắt'); await wait((t) => t[1] === 'Đã tắt web Nhịp VPS.' && t[2] === 'Nhịp VPS đang tắt'); await say('nutvps Bật'); await wait((t) => /^Đã bật/.test(t[1]) && t[2] === 'Nhịp VPS đang chạy');
  await say('nutvps Sao lưu'); await wait((t) => /^Đã sao lưu vào/.test(t[1]) && /Sao lưu gần nhất,\d\d:\d\d/.test(t[3])); const f = fs.readdirSync(path.join(run, "Sao lưu 'nhà'")).filter((x) => /^nhip-vps-\d{8}-\d{6}\.tar\.gz$/.test(x)); assert.equal(f.length, 1); assert.match(sh('ls /tmp'), /^((?!tmp\.).)*$/s);
  await say('nutvps Nối'); await wait((t) => /cần|can co ten mien https/.test(t[1])); sh('sed -i "s#^APP_URL=.*#APP_URL=https://s3.thu#" /opt/fixnhanh-s3/.env'); await say('nutvps Nối'); await wait((t) => /^Đã nối/.test(t[1]) && /Đã nối với https:\/\/s3\.thu/.test(t[3]));
  const key = sh("sed -n 's/^PARTNER_TOKEN=//p' /opt/fixnhanh-s3/.env").trim(); assert.match(key, /^[0-9a-f]{64}$/); assert.equal(sh('cat /noi'), `https://s3.thu\n${key}\n`); assert.ok(!sh('cat /viec').includes(key) && !(await say('xemvps')).includes(key)); assert.doesNotMatch(read('tin.txt'), /LOI LUONG/);
});
test('web tự hỏng thì báo một lần, chạy lại cũng báo', opt, async () => {
  await say('hoivps'); await wait((t) => t[2] === 'Nhịp VPS đang chạy'); sh(`sed -i 's#/nhip ;; \\*) f=/bat#/khong-co ;; *) f=/bat#' /usr/local/bin/curl`); for (let i = 0; i < 4; i++) { await say('hoivps'); await wait(() => true); } await wait((t) => t[2] === 'Nhịp VPS chưa trả lời'); assert.equal(read('tin.txt').split('BAO Web Nhịp VPS không trả lời').length, 2);
  sh(`sed -i 's#/khong-co ;; \\*) f=/bat#/nhip ;; *) f=/bat#' /usr/local/bin/curl`); await say('hoivps'); await until(() => read('tin.txt').includes('BAO Web Nhịp VPS đã chạy lại')); assert.doesNotMatch(read('tin.txt'), /LOI LUONG/);
});
