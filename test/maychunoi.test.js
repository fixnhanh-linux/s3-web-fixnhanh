import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { until } from './helpers.js';
import { base, opt, poll, read, say, see, sh } from './maychu-gia.js';

/* Ba thẻ Tunnel, Quản lý máy, Cài đặt: lệnh `fixnhanh tunnel` và `fixnhanh conf` thật, docker giả, không tắt máy thật. */
const wait = (what, ok) => until(async () => { const t = (await say(what)).split('|'); return t[0] === 'False' && ok(t) && t; }, 25000).catch(async (e) => { throw new Error(`${e.message}\n${await say(what)}\n${read('tin.txt')}`); });
const shot = async (n) => { await say(`ve ${path.join(base, n)}`); if (process.env.HINH) fs.copyFileSync(path.join(base, n), path.join(process.env.HINH, n)); }, DIR = '/opt/fixnhanh-s3', CFG = `${DIR}/deploy/cloudflared/config.yml`;
test('Tunnel: chưa nối thì mời nối; nối rồi thì hiện từng tên miền', opt, async () => {
  await see((x) => x.head.startsWith('Trang đang chạy')); await say('the 9'); await wait('xemnoi', (t) => /Bấm Nối tên miền/.test(t[3]));
  sh(`mkdir -p ${DIR}/deploy/cloudflared && cd ${DIR}/deploy/cloudflared && echo '{"TunnelID":"12345678-1234-1234-1234-123456789012"}' >credentials.json && printf 'tunnel: x\\ningress:\\n  - hostname: s3.thu.test\\n    service: http://app:8088\\n  - hostname: k.thu.test\\n    service: http://proxy:8080\\n  # them-dau hong.thu.test\\n  - hostname: hong.thu.test\\n    service: https://192.168.1.9:8006\\n    originRequest:\\n      noTLSVerify: true\\n  # them-cuoi\\n  - service: http_status:404\\n' >config.yml; touch /noi; sed -i 's/=scan/=tunnel,scan/' ${DIR}/.env`);
  await say('hoinoi'); const t = await wait('xemnoi', (x) => x[2] === 'Tunnel đang nối' && /Web phía sau/.test(x[4])); assert.match(t[3], /4 đường nối qua SIN01, chạy từ .*, cloudflared 2026\.12\.2/); assert.equal(t[4], 's3.thu.test,http://app:8088,Vào được;k.thu.test,http://proxy:8080,Vào được;hong.thu.test,https://192.168.1.9:8006,Web phía sau không trả lời'); await shot('tunnel.png');
});
test('Tunnel: tắt thì app không tự bật lại, bật và bỏ tên miền được', opt, async () => {
  await say('nutnoi Tắt'); await wait('xemnoi', (t) => t[1] === 'Đã tắt Tunnel.' && t[2] === 'Tunnel đang tắt'); sh(`sed -i 's#^APP_URL=.*#APP_URL=https://127.0.0.1:1#' ${DIR}/.env; : >/viec`); for (let i = 0; i < 5; i++) await poll(); assert.ok(!sh('cat /viec').includes('restart proxy tunnel')); await see((x) => /Tunnel đang tắt/.test(x.head));
  sh(`sed -i 's#^APP_URL=.*#APP_URL=http://localhost:8088#' ${DIR}/.env`); await say('nutnoi Bật'); await wait('xemnoi', (t) => t[1] === 'Đã bật Tunnel.' && t[2] === 'Tunnel đang nối');
  await say('chonnoi1 hong.thu.test'); await say('nutnoi Bỏ'); await wait('xemnoi', (t) => t[1] === 'Đã bỏ hong.thu.test.' && !/hong/.test(t[4])); assert.equal(sh(`cat ${CFG}`), 'tunnel: x\ningress:\n  - hostname: s3.thu.test\n    service: http://app:8088\n  - hostname: k.thu.test\n    service: http://proxy:8080\n  - service: http_status:404\n');
});
test('Tunnel: thêm tên miền mở cửa sổ lệnh, chặn chữ lạ', opt, async () => {
  await say("them a.thu.test http://x';touch"); await wait('xemnoi', (t) => /không hợp lệ/.test(t[1])); await say('them web.thu.test http://192.168.1.10:8080'); await until(() => read('tin.txt').includes('CUASO Ubuntu-24.04 /root/them-ten-mien.sh')); assert.match(sh('cat /root/them-ten-mien.sh'), /^fixnhanh tunnel add 'web\.thu\.test' 'http:\/\/192\.168\.1\.10:8080'\n/); sh('bash -n /root/them-ten-mien.sh'); await say('hopthem'); if (process.env.HINH) fs.copyFileSync(path.join(base, 'app', 'them.png'), path.join(process.env.HINH, 'them.png'));
});
test('Quản lý máy: bật tắt từng phần, phần của trang S3 không tắt được ở đây', opt, async () => {
  await say('the 10'); const t = await wait('xemmay', (x) => /web-khac/.test(x.join('|'))); assert.match(t.join('|'), /s3-fixnhanh-app-1,Chạy 2 giờ,1\.25%,80\.5MB,8088 \(chỉ máy này\);web-khac,Chạy 3 ngày,,,8080/); await shot('may.png');
  assert.doesNotMatch(`,${await say('chonmay s3-fixnhanh-app-1')},`, /,(Tắt|Bật),/); assert.match(`,${await say('chonmay web-khac')},`, /,Tắt,/); await say('nutmay Tắt'); await wait('xemmay', (x) => x[1] === 'Đã tắt web-khac.'); sh('test -e /khac-tat'); assert.match(`,${await say('chonmay web-khac')},`, /,Bật,/); await say('nutmay Bật'); await wait('xemmay', (x) => x[1] === 'Đã bật web-khac.'); sh('test ! -e /khac-tat');
});
test('Quản lý máy: khởi động lại máy có hỏi trước, huỷ được, trang chạy lại', opt, async () => {
  await say('hoi khong'); await say('nutmay Khởi động lại máy'); assert.doesNotMatch(read('tin.txt'), /NGUON/); await say('hoi co'); await say('nutmay Khởi động lại máy'); await until(() => /NGUON \/r \/t 30/.test(read('tin.txt'))); await until(async () => /sau 30 giây/.test(await say('xemmay'))); sh(': >/viec'); await say('nutmay Huỷ'); await until(() => /NGUON \/a/.test(read('tin.txt'))); await until(async () => /Đã huỷ/.test(await say('xemmay')), 20000); assert.match(sh('cat /viec'), /compose up -d/); await see((x) => x.head.startsWith('Trang đang chạy'));
});
test('Cài đặt: email gửi thử trước rồi mới lưu, sai thì giữ nguyên; mật khẩu không lộ', opt, async () => {
  await say('the 11'); await wait('xemdat', (t) => /Email gửi khách,Chưa đặt/.test(t[3])); await shot('caidat.png'); await say('mail smtp.thu.vn sai-mk'); await wait('xemdat', (t) => /Sai tài khoản/.test(t[1])); assert.ok(!sh(`cat ${DIR}/.env`).includes('smtp.thu.vn')); if (process.env.HINH) fs.copyFileSync(path.join(base, 'app', 'mail.png'), path.join(process.env.HINH, 'mail.png'));
  sh(': >/viec'); await say('mail smtp.thu.vn mk$HOME#1'); await wait('xemdat', (t) => /^Đã lưu/.test(t[1]) && /toi@thu\.vn qua smtp\.thu\.vn:587/.test(t[3])); assert.match(sh(`cat ${DIR}/.env`), /^SMTP_PASS='mk\$HOME#1'$/m); assert.match(sh(`cat ${DIR}/.env`), /^SMTP_FROM='Kho Tôi <toi@thu\.vn>'$/m); assert.ok(!(await say('xemdat')).includes('mk$HOME') && !sh('cat /viec').includes('mk$HOME') && !read('tin.txt').includes('mk$HOME'));
});
test('Cài đặt: bật tắt quét virus, giữ Tunnel', opt, async () => {
  sh(`sed -i '/^CLAMAV_HOST/d' ${DIR}/.env`); await say('quet'); await wait('xemdat', (t) => t[2] === 'True' && /^Đã bật/.test(t[1])); assert.match(sh(`cat ${DIR}/.env`), /^COMPOSE_PROFILES=tunnel,scan$/m); assert.match(sh(`cat ${DIR}/.env`), /^CLAMAV_HOST=clamav$/m);
  await say('quet'); await wait('xemdat', (t) => t[2] === 'False' && /^Đã tắt/.test(t[1])); assert.match(sh(`cat ${DIR}/.env`), /^COMPOSE_PROFILES=tunnel$/m); assert.doesNotMatch(read('tin.txt'), /LOI LUONG/);
});
