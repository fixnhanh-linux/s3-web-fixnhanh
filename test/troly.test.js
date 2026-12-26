import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { client, startStack } from './helpers.js';

/* server/tro-ly.js chạy cạnh web đang mở, như app Máy Chủ gọi qua docker compose exec. */
let st, ad, u;
const aide = (args, input = '') => new Promise((done, fail) => { const c = spawn(process.execPath, ['server/tro-ly.js', ...args], { env: { ...process.env, NO_ENV_FILE: '1', APP_URL: st.url, S3_ENDPOINT: st.s3Url, S3_PUBLIC_URL: st.s3Url, DATA_DIR: st.dir, MINIO_ROOT_USER: 'testroot', MINIO_ROOT_PASSWORD: 'test-root-password' } }); let out = ''; c.stdout.on('data', (d) => (out += d)); c.stdin.end(input); c.on('close', (status) => { try { done({ code: status, ...JSON.parse(out.trim().split('\n').at(-1)) }); } catch { fail(new Error(out)); } }); });
const login = (c, email, password) => c('POST', '/login', { email, password });
before(async () => { st = await startStack(); ad = client(st.url); u = client(st.url); await ad.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' }); await u.ok('POST', '/register', { email: 'khach@test.local', name: 'Khách', password: 'matkhau-dai-1' }); });
after(() => st?.stop());

test('xem khách, khám dữ liệu, tạo mã QR', async () => {
  const k = (await aide(['khach'])); assert.equal(k.total, 2); assert.equal(k.users.find((x) => x.email === 'khach@test.local').plan, 'Free'); assert.doesNotMatch(JSON.stringify(k), /pass|totp/); assert.equal((await aide(['kham'])).db, true);
  const q = (await aide(['qr', 'https://cloud.example.com'])); assert.equal(q.bits.length, q.size ** 2); assert.match(q.bits, /^1111111/); assert.deepEqual([(await aide(['la'])).code, (await aide(['constructor'])).ok], [1, false]);
});
test('khoá thì khách văng ra và key S3 bị chặn, mở lại được; không khoá được quản trị viên', async () => {
  const id = (await aide(['khach'])).users.find((x) => x.role === 'user').id, boss = (await aide(['khach'])).users.find((x) => x.role === 'admin').id; assert.equal((await aide(['trangthai', String(id), 'banned'])).ok, true); assert.equal((await u('GET', '/me')).body.user ?? null, null); assert.equal((await login(u, 'khach@test.local', 'matkhau-dai-1')).status, 403);
  assert.equal((await aide(['trangthai', String(id), 'active'])).ok, true); assert.equal((await login(u, 'khach@test.local', 'matkhau-dai-1')).status, 200); assert.equal((await aide(['trangthai', String(boss), 'banned'])).ok, false); assert.equal((await aide(['matkhau', String(id)], 'mat-khau-moi')).ok, false);
});
test('đặt lại mật khẩu quản trị, tắt 2 bước, đăng xuất chỗ cũ', async () => {
  const id = (await aide(['khach'])).users.find((x) => x.role === 'admin').id; st.sql("UPDATE users SET totp_on=1, totp_secret='ABC' WHERE id=?", id); assert.match((await aide(['matkhau', String(id)], 'ngan')).error, /ít nhất 8/); assert.equal((await aide(['matkhau', String(id)], 'mật khẩu mới')).ok, true);
  assert.equal((await ad('GET', '/admin/disks')).status, 401); assert.equal((await login(ad, 'admin@test.local', 'admin-pass-1')).status, 401); assert.equal((await login(ad, 'admin@test.local', 'mật khẩu mới')).status, 200);
});
test('cảnh báo từ máy chủ vào chuông', async () => { assert.equal((await aide(['bao'], JSON.stringify({ title: 'Máy chủ cần xem', body: 'Ổ WD: cảnh báo.' }))).ok, true); assert.match(JSON.stringify(await ad.ok('GET', '/notifications')), /Ổ WD: cảnh báo/); });
test('web hiện ổ đĩa do app ghi, chỉ cho quản trị viên, bỏ dữ liệu lạ', async () => {
  assert.equal((await u('GET', '/admin/disks')).status, 403); assert.equal((await ad.ok('GET', '/admin/disks')).data, null); const f = path.join(st.dir, 'cap-nhat', 'o-dia.json');
  fs.writeFileSync(f, JSON.stringify({ home: 'R:\\WSL', used: 5e9, disks: [{ name: 'LSI', type: 'HDD RAID', size: 4e12, letters: ['R'], state: 'Tốt', bad: false, use: 'RAID phần cứng', store: true, la: '<b>' }, null], raids: 'x', vols: [{ letter: 'R', label: 'RAID', size: 4e12, left: 3e12, store: true }] }));
  const { data: d } = await ad.ok('GET', '/admin/disks'); assert.equal(d.disks.length, 1); assert.deepEqual(d.disks[0], { name: 'LSI', type: 'HDD RAID', size: 4e12, letters: ['R'], state: 'Tốt', bad: false, use: 'RAID phần cứng', store: true }); assert.deepEqual(d.raids, []); fs.writeFileSync(f, 'hỏng'); assert.equal((await ad.ok('GET', '/admin/disks')).data, null);
});
test('chống phá từ app: chặn, bỏ chặn, đổi chế độ có tác dụng ngay trên trang đang chạy', async () => {
  assert.equal((await aide(['chan', '10.0.0.1', '1'])).ok, false); assert.equal((await aide(['chan', 'abc', '1'])).ok, false); assert.equal((await aide(['chan', '203.0.113.9', '24'])).ip, '203.0.113.9'); assert.deepEqual((await ad.ok('GET', '/admin/guard')).blocks.map((b) => b.ip), ['203.0.113.9']); assert.equal((await aide(['chongpha'])).blocks.length, 1); assert.equal((await aide(['bochan', '203.0.113.9'])).ok, true); assert.equal((await aide(['bochan', '203.0.113.9'])).ok, false); assert.equal((await aide(['chedo', 'watch'])).ok, true); assert.equal((await aide(['chedo', 'la'])).ok, false); assert.equal((await aide(['siet', '1'])).ok, true); const c = (await aide(['chongpha'])); assert.equal(c.mode, 'watch'); assert.ok(c.tight > Date.now());
});
