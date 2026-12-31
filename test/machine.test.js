import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { client, startStack } from './helpers.js';

/* Web xem máy và gửi việc cho app Máy Chủ; báo cáo hằng ngày. Bài kiểm tra đóng vai app. */
let st, ad, dir, hub; const sent = [];
const put = (f, o) => fs.writeFileSync(path.join(dir, f), typeof o === 'string' ? o : JSON.stringify(o)), old = (f, min) => { const t = new Date(Date.now() - min * 60000); fs.utimesSync(path.join(dir, f), t, t); }, has = (f) => fs.existsSync(path.join(dir, f));
const now = () => Math.floor(Date.now() / 1000), live = (o) => put('may.json', { cpu: 12, mem: [4000, 16000], down: 1e6, up: 2e6, net: true, backup: Date.now() - 3600000, auto: true, hour: '03:00', keep: 7, twin: 'D:\\Luu', days: [{ day: '2026-12-26', up: 1000, down: 10 }], gaps: [{ from: now() - 600, to: now() - 420, why: 'Mất đường ra Internet' }], copies: [{ at: 1, size: 2, where: 'Trong WSL', la: 1 }], ...o });
before(async () => {
  hub = http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)).on('end', () => { sent.push(JSON.parse(b).message); r.setHeader('content-type', 'application/json'); r.end('{}'); }); }); await new Promise((r) => hub.listen(0, r));
  st = await startStack({ env: { NTFY_URL: `http://127.0.0.1:${hub.address().port}` } }); dir = path.join(st.dir, 'cap-nhat'); ad = client(st.url); await ad.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
});
after(async () => { hub?.close(); await st?.stop(); });

test('chưa có app, hoặc app bản cũ, thì không gửi được việc', async () => {
  const m = await ad.ok('GET', '/admin/machine'); assert.equal(m.data, null); assert.equal(m.online, false); assert.equal((await ad('POST', '/admin/machine', { job: 'kham' })).status, 409); put('song', ''); assert.match((await ad('POST', '/admin/machine', { job: 'kham' })).body.error, /bản cũ/); assert.ok(!has('viec'));
});
test('gửi việc: chỉ nhận việc trong danh sách, mỗi lúc một việc, có ghi nhật ký', async () => {
  live(); for (const b of [{ job: 'rm -rf /' }, { job: 'constructor' }, { job: ['kham'] }, {}, { job: 'lich', on: true, hour: '3:00; reboot', keep: 7 }, { job: 'lich', on: true, hour: '03:00', keep: 4 }, { job: 'lich', on: 'co' }]) assert.equal((await ad('POST', '/admin/machine', b)).status, 400, JSON.stringify(b)); assert.ok(!has('viec'));
  const { id } = await ad.ok('POST', '/admin/machine', { job: 'lich', on: true, hour: '22:00', keep: 14, la: 1 }); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'viec'), 'utf8')), { id, job: 'lich', on: true, hour: '22:00', keep: 14 }); assert.equal((await ad('POST', '/admin/machine', { job: 'kham' })).status, 409); assert.match(JSON.stringify(await ad.ok('GET', '/admin/logs?')), /admin\.machine/);
  fs.rmSync(path.join(dir, 'viec')); put('viec-xong.json', { id, job: 'lich', state: 'xong', text: 'Xong.' }); const m = await ad.ok('GET', '/admin/machine'); assert.equal(m.state.id, id); assert.equal(m.data.copies[0].la, undefined); assert.equal(m.data.gaps[0].why, 'Mất đường ra Internet'); assert.equal(m.data.tunnel, null);
  live({ tunnel: { state: 'running', links: 4, where: 'sin01', la: 1, hosts: [{ name: 's3.thu.test', to: 'Trang S3', state: 'Vào được', bad: false, la: 1 }, null] } }); assert.deepEqual((await ad.ok('GET', '/admin/machine')).data.tunnel, { state: 'running', links: 4, where: 'sin01', hosts: [{ name: 's3.thu.test', to: 'Trang S3', state: 'Vào được', bad: false }] });
});
test('app tắt giữa chừng thì việc không kẹt mãi', async () => {
  put('viec-xong.json', { id: 'a', job: 'saoluu', state: 'lam', text: '' }); live(); old('may.json', 2); assert.equal((await ad.ok('GET', '/admin/machine')).state.state, 'lam'); assert.equal((await ad('POST', '/admin/machine', { job: 'kham' })).status, 409); old('viec-xong.json', 5); live(); assert.equal((await ad.ok('GET', '/admin/machine')).state, null);
  await ad.ok('POST', '/admin/machine', { job: 'kham' }); old('viec', 11); assert.equal((await ad.ok('GET', '/admin/machine')).wait, null); assert.ok(!has('viec'));
});
test('kiểm tra bản mới: app cũ chưa nhận được thì ẩn nút và nói rõ', async () => {
  live(); put('viec-xong.json', { id: 'a', job: 'kham', state: 'xong', text: '' }); assert.equal((await ad.ok('GET', '/admin/update')).canAsk, false); assert.match((await ad('POST', '/admin/machine', { job: 'moi' })).body.error, /bản cũ/); assert.ok(!has('viec'));
  live({ moi: true }); assert.equal((await ad.ok('GET', '/admin/update')).canAsk, true); const { id } = await ad.ok('POST', '/admin/machine', { job: 'moi' }); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'viec'), 'utf8')), { id, job: 'moi' }); fs.rmSync(path.join(dir, 'viec')); old('song', 6); assert.equal((await ad.ok('GET', '/admin/update')).canAsk, false); put('song', '');
});
test('khách không xem, không gửi việc được', async () => { const u = client(st.url); assert.equal((await u('GET', '/admin/machine')).status, 401); await u.ok('POST', '/register', { email: 'khach@test.local', name: 'Khách Bí Mật', password: 'matkhau-dai-1' }); assert.equal((await u('GET', '/admin/machine')).status, 403); assert.equal((await u('POST', '/admin/machine', { job: 'khoidong' })).status, 403); assert.equal((await u('POST', '/admin/push/report/send')).status, 403); });
test('báo cáo: đủ mục, không lộ email và tên khách; đặt giờ được', async () => {
  assert.equal((await ad('POST', '/admin/push/report/send')).status, 400); await ad.ok('POST', '/admin/push/ntfy'); live(); put('o-dia.json', { disks: [{ name: 'WD Red', bad: true }], raids: [] }); await ad.ok('POST', '/admin/push/report/send'); const t = sent.at(-1);
  for (const x of [/Khách: 1, mới trong 24 giờ: 1/, /Dữ liệu: 0 MB/, /ngắt 1 lần, tổng 3 phút/, /Sao lưu gần nhất: \d\d:\d\d \d\d\/\d\d$/m, /Ổ đĩa cần xem: WD Red/]) assert.match(t, x); assert.doesNotMatch(t, /test\.local|Bí Mật/);
  for (const b of [{ on: true, hour: 24 }, { on: 1, hour: 8 }, { on: true, hour: '8' }]) assert.equal((await ad('PUT', '/admin/push/report', b)).status, 400); await ad.ok('PUT', '/admin/push/report', { on: true, hour: 0 }); assert.deepEqual((await ad.ok('GET', '/admin/push')).report, { on: true, hour: 0 });
});
test('tự gửi đúng một lần mỗi ngày, từ giờ đã đặt', async () => {
  Object.assign(process.env, { NO_ENV_FILE: '1', DATA_DIR: st.dir, APP_URL: st.url, S3_ENDPOINT: st.s3Url, MINIO_ROOT_USER: 'testroot', MINIO_ROOT_PASSWORD: 'test-root-password', NTFY_URL: `http://127.0.0.1:${hub.address().port}` }); const { checkReport, setReport } = await import('../server/report.js'), { db } = await import('../server/db.js'); const n = sent.length, vn = (s) => Date.parse(`${s}+07:00`);
  setReport(true, 8); assert.equal(await checkReport(vn('2027-01-05T07:59:00')), false); assert.equal(await checkReport(vn('2027-01-05T08:00:30')), true); assert.equal(await checkReport(vn('2027-01-05T23:00:00')), false); assert.equal(await checkReport(vn('2027-01-06T08:30:00')), true); setReport(false, 8); assert.equal(await checkReport(vn('2027-01-07T09:00:00')), false); assert.equal(sent.length, n + 2); assert.match(sent.at(-1), /ngày 06\/01/); db.close();
});
