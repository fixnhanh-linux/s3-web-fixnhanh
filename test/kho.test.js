import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { totp } from '../server/util.js';
import { client, startStack, until } from './helpers.js';

/* App Windows quản lý kho: chạy đúng app thật với máy chủ thử. Chỉ chạy được trên Windows. */
const opt = { skip: process.platform !== 'win32' };
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fn-kho-'))), exe = path.join(base, 'thu.exe'), src = path.join(base, 'Máy'), run = path.join(base, 'app'), out = path.join(run, 've');
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const w = (p, data) => { const f = path.join(src, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
const rd = (...p) => fs.readFileSync(path.join(...p));
let st, u, app, gate, live = true;
const socks = new Set();
const news = () => { try { return fs.readFileSync(path.join(run, 'tin.txt'), 'utf8'); } catch { return ''; } };
const start = () => { app = spawn(exe, [run, `http://127.0.0.1:${gate.address().port}`, 'kho@test.local', 'matkhau-dai-1'], { stdio: 'ignore' }); };
async function say(...lines) {
  const o = path.join(run, 'tra-loi.txt'); fs.rmSync(o, { force: true });
  fs.writeFileSync(path.join(run, 'lenh.tmp'), '\ufeff' + lines.map((x) => x + '\r\n').join('')); fs.renameSync(path.join(run, 'lenh.tmp'), path.join(run, 'lenh.txt'));
  const r = await until(() => { if (app.exitCode !== null) throw new Error('App đã tắt'); try { return fs.readFileSync(o, 'utf8').replace(/^\ufeff/, '') || ' '; } catch { return null; } }, 20000).catch((e) => { throw new Error(`${e.message}\n${lines}, mã thoát ${app.exitCode}\n${news()}`); });
  if (r.startsWith('LOI')) throw new Error(r); return r;
}
const list = () => until(async () => { const r = await say('ds'); return r !== '...' && r.split('\n|')[0].split('\n').filter(Boolean); });
const open = async (b, p = '') => { await until(() => say('mo', b, p).catch((e) => { if (app.exitCode !== null) throw e; })); return list(); };
const jobs = async () => { const [l, lock] = (await say('viec')).split('\n|'); return Object.assign(l.split('\n').filter(Boolean).map((x) => { const [s, name, done, error] = x.split('\t'); return { s, name, done: Number(done), error }; }), { lock: lock === 'True' }); };
const calm = (n) => until(async () => { const l = await jobs(); return l.length >= n && l.every((j) => !['Wait', 'Run'].includes(j.s)) && l; }, 25000).catch(async (e) => { throw new Error(`${e.message} ${JSON.stringify(await jobs())}\n${news()}`); });
const bytes = async (key, b = 'kho-a') => { const r = await u('GET', `/buckets/${b}/info?key=${encodeURIComponent(key)}`); if (r.status !== 200) return null; const { url } = await u.ok('GET', `/buckets/${b}/url?key=${encodeURIComponent(key)}`); return Buffer.from(await (await fetch(url)).arrayBuffer()); };
const text = async (...a) => (await bytes(...a))?.toString();

before(async () => {
  if (opt.skip) return;
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe, 'kho'], { stdio: 'ignore' });
  st = await startStack();
  gate = net.createServer((c) => { if (!live) return c.destroy(); const s = net.connect(new URL(st.url).port, 'localhost'); for (const [a, b] of [[c, s], [s, c]]) { socks.add(a); a.on('error', () => {}); a.on('close', () => { socks.delete(a); b.destroy(); }); a.pipe(b); } });
  await new Promise((r) => gate.listen(0, '127.0.0.1', r));
  u = client(st.url); await u.ok('POST', '/register', { email: 'kho@test.local', name: 'K', password: 'matkhau-dai-1' });
  await u.ok('POST', '/buckets', { name: 'kho-a' }); await u.ok('POST', '/buckets', { name: 'kho-b', versioning: true });
  fs.mkdirSync(run, { recursive: true }); fs.mkdirSync(src); start();
});
after(async () => { app?.kill(); gate?.close(); for (const s of socks) s.destroy(); await st?.stop(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const big = crypto.randomBytes(40 << 20);
const deep = Array.from({ length: 6 }, (_, i) => `thu-muc-rat-dai-${i}-${'x'.repeat(40)}`).join('/') + '/cuoi.txt';
test('kéo file và thư mục vào kho: tiếng Việt, trống, lớn, đường dẫn dài, bỏ lối tắt vòng', opt, async () => {
  w('Dự án/Báo cáo quý 4.txt', 'số liệu'); w('Dự án/ảnh/bé #1 + 50%.png', 'png'); w('Dự án/trống.txt', ''); w(`Dự án/${deep}`, 'sâu'); fs.mkdirSync(path.join(src, 'Dự án/rỗng')); fs.symlinkSync(src, path.join(src, 'Dự án/vong'), 'junction');
  assert.deepEqual(await open('kho-a'), []);
  await say('len', 'kho-a', '', path.join(src, 'Dự án'), w('phim.bin', big)); const l = await calm(5); assert.ok(l.every((j) => j.s === 'Done'), JSON.stringify(l));
  for (const [k, v] of [['Báo cáo quý 4.txt', 'số liệu'], ['ảnh/bé #1 + 50%.png', 'png'], ['trống.txt', ''], [deep, 'sâu']]) assert.equal(await text(`Dự án/${k}`), v, k);
  assert.equal(md5(await bytes('phim.bin')), md5(big)); assert.ok((await u.ok('GET', `/buckets/kho-a/objects?prefix=${encodeURIComponent('Dự án/')}`)).folders.includes('Dự án/rỗng/'));
  assert.match(news(), /Bỏ qua 1 mục/); await until(async () => (await list()).join() === 'D Dự án/,F phim.bin');
});

test('trùng tên khi tải lên: giữ cả hai, bỏ qua, thay', opt, async () => {
  const f = w('a.txt', 'một'); await say('don'); await say('len', 'kho-a', '', f); await calm(1); w('a.txt', 'hai');
  await say('trung', '1'); await say('len', 'kho-a', '', f); await calm(2); assert.equal(await text('a.txt'), 'một'); assert.equal(await text('a (2).txt'), 'hai');
  await say('trung', '2'); await say('len', 'kho-a', '', f); await new Promise((r) => setTimeout(r, 800)); assert.equal((await jobs()).length, 2);
  await say('trung', '0'); await say('len', 'kho-a', '', f); await calm(3); assert.equal(await text('a.txt'), 'hai');
});

test('tải về: cả thư mục, tên Windows cấm, trùng hoa thường, đánh dấu từ mạng, giữ giờ sửa', opt, async () => {
  for (const [k, v] of [['la/a:b?.txt', '1'], ['la/CON.txt', '2'], ['la/Hoa.txt', '3'], ['la/hoa.txt', '4'], ['la/cham./x.txt', '5'], ['la/x/y.txt', '7']]) await u.upload('kho-b', k, v);
  await say('don'); await open('kho-b'); await say('ve', out, 'la/'); const l = await calm(6); assert.ok(l.every((j) => j.s === 'Done'), JSON.stringify(l));
  assert.deepEqual(fs.readdirSync(path.join(out, 'la')).sort(), ['Hoa.txt', '_CON.txt', 'a_b_.txt', 'cham', 'hoa (2).txt', 'x'].sort());
  assert.equal(rd(out, 'la/x/y.txt').toString(), '7'); assert.match(rd(out, 'la/_CON.txt:Zone.Identifier').toString(), /ZoneId=3/);
  await open('kho-a'); await say('trung', '1'); await say('ve', out, 'Dự án/', 'phim.bin'); await calm(11);
  assert.equal(md5(rd(out, 'phim.bin')), md5(big)); assert.equal(rd(out, 'Dự án', deep).toString(), 'sâu'); assert.ok(fs.statSync(path.join(out, 'Dự án/rỗng')).isDirectory()); assert.equal(rd(out, 'Dự án/trống.txt').length, 0);
  const { modified } = await u.ok('GET', '/buckets/kho-a/info?key=phim.bin'); assert.ok(Math.abs(fs.statSync(path.join(out, 'phim.bin')).mtimeMs - Date.parse(modified)) < 2000);
  await say('trung', '1'); await say('ve', out, 'phim.bin'); await calm(12); assert.ok(fs.existsSync(path.join(out, 'phim (2).bin')));
});

test('kéo từ kho ra thư mục Windows bằng bộ nhận của Explorer', opt, async () => {
  const to = path.join(base, 'tha'); fs.mkdirSync(to); await open('kho-a');
  const r = await say('keo', 'kho-a', to, 'phim.bin', 'a.txt'); assert.match(r, /^0 1 0 /);
  await until(() => { try { return md5(rd(to, 'phim.bin')) === md5(big) && rd(to, 'a.txt').toString() === 'hai'; } catch { return false; } });
  await open('kho-b'); await say('keo', 'kho-b', to, 'la/'); await until(() => { try { return rd(to, 'la/x/y.txt').toString() === '7' && rd(to, 'la/cham/x.txt').toString() === '5' && rd(to, 'la/_CON.txt').toString() === '2'; } catch { return false; } });
});

test('chuyển vào thư mục và sang kho khác, không đè file trùng, xoá', opt, async () => {
  await open('kho-a'); await say('chuyen', 'kho-a', 'Dự án/', 'a.txt', 'a (2).txt'); await until(async () => (await text('Dự án/a.txt')) === 'hai' && !(await bytes('a.txt')));
  await open('kho-a', 'Dự án/'); await say('chuyen', 'kho-b', '', 'Dự án/a.txt'); await until(async () => (await text('a.txt', 'kho-b')) === 'hai');
  await u.upload('kho-a', 'a.txt', 'khác'); await open('kho-a'); await say('chuyen', 'kho-b', '', 'a.txt'); await until(() => news().includes('Nơi đến đã có a.txt')); assert.equal(await text('a.txt', 'kho-b'), 'hai'); assert.equal(await text('a.txt'), 'khác');
  await list(); await say('xoa', 'a.txt'); await until(async () => !(await bytes('a.txt'))); assert.ok(await bytes('phim.bin'));
});

test('kéo file vào giữa thư mục trống thì tải lên đúng thư mục đó', opt, async () => {
  await u.ok('POST', '/buckets/kho-a/folders', { path: 'moi-tinh' }); await open('kho-a', 'moi-tinh/'); const f = path.join(base, 'tha-vao.txt'); fs.writeFileSync(f, 'thả'); await until(async () => (await say('tha', f)) === 'True Copy True False'); await until(async () => (await text('moi-tinh/tha-vao.txt')) === 'thả'); await open('kho-a', 'moi-tinh/'); await say('dung'); await say('don');
});

test('dừng, mất mạng, hết phiên, đầy kho, file đang mở', opt, async () => {
  await say('don'); const huge = w('to.bin', crypto.randomBytes(300 << 20)); await say('len', 'kho-a', '', huge); await until(async () => (await jobs()).some((j) => j.done > 0)); await say('dung');
  await until(async () => (await jobs())[0].s === 'Stop'); await until(async () => (await u.ok('GET', '/me')).usage.pending === 0); assert.equal(await bytes('to.bin'), null);
  await say('don'); live = false; for (const s of socks) s.destroy(); await say('mo', 'kho-a', ''); await until(() => news().includes('Không kết nối được')); live = true; await open('kho-a');
  st.sql("DELETE FROM sessions WHERE ua LIKE 'FixNhanh-%'"); await say('len', 'kho-a', '', w('sau.txt', 's')); await until(async () => (await say('cua-so')).includes('LoginForm')); await say('dn'); await until(async () => !(await say('cua-so')).includes('LoginForm'));
  await say('len', 'kho-a', '', path.join(src, 'sau.txt')); await until(async () => (await text('sau.txt')) === 's'); await say('don');
  const { bytes: now } = (await u.ok('GET', '/me')).usage; st.sql('UPDATE users SET quota_override=? WHERE email=?', now + 1000, 'kho@test.local'); await say('len', 'kho-a', '', w('qua.txt', 'q'.repeat(5000)));
  assert.match((await calm(1))[0].error, /Không đủ dung lượng/); assert.match(news(), /kho chỉ còn trống 1000 B/); st.sql('UPDATE users SET quota_override=NULL WHERE email=?', 'kho@test.local'); await say('lai'); await until(async () => (await text('qua.txt'))?.length === 5000);
  assert.doesNotMatch(news(), /LOI (LUONG|CHET)/);
});

test('thư mục 2.300 file mở đủ, tắt ngang khi đang gửi thì lần sau trả lại chỗ', opt, async () => {
  const s3 = new S3Client({ endpoint: st.s3Url, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: 'testroot', secretAccessKey: 'test-root-password' } });
  for (let i = 0; i < 2300; i += 50) await Promise.all(Array.from({ length: 50 }, (_, k) => s3.send(new PutObjectCommand({ Bucket: 'kho-b', Key: `nhieu/f${i + k}.txt`, Body: 'x' }))));
  const l = await open('kho-b', 'nhieu/'); assert.equal(l.length, 2300); assert.equal(l[10], 'F nhieu/f10.txt');
  await say('don'); await say('len', 'kho-a', '', path.join(src, 'to.bin')); await until(async () => (await u.ok('GET', '/me')).usage.pending > 0); await until(() => fs.readFileSync(path.join(run, 'cfg/dang-gui.txt'), 'utf8').trim());
  app.kill(); await new Promise((r) => app.once('exit', r)); assert.ok((await u.ok('GET', '/me')).usage.pending > 0); start(); await until(async () => (await u.ok('GET', '/me')).usage.pending === 0);
  await open('kho-a'); for (const [a, b] of [[1500, 800], [950, 880], [1300, 700], [950, 650]]) assert.equal(await say('co', String(a), String(b)), 'gon', `${a}x${b}`);
  if (process.env.GIU_ANH) { await open('kho-a'); await say('trung', '1'); await say('ve', out, 'Dự án/', 'phim.bin', 'qua.txt'); await calm(7); await say('anh', path.join(process.env.GIU_ANH, 'kho')); await say('anh', path.join(process.env.GIU_ANH, 'kho-nho'), '760', '520', 'phim.bin'); await say('don'); await say('mo', 'kho-a', 'Dự án/rỗng/'); await list(); await say('anh', path.join(process.env.GIU_ANH, 'kho-rong'), '1080', '680'); await say('anh', path.join(process.env.GIU_ANH, 'kho-to'), '1900', '1010'); await new Promise((r) => setTimeout(r, 600)); await say('anh', path.join(process.env.GIU_ANH, 'kho-to'), '1900', '1010'); }
  // Đăng xuất: chỉ còn màn hình mời đăng nhập; bấm nút thì hiện hộp đăng nhập, vào xong trở lại kho
  assert.equal(await say('cua'), 'False True'); await say('ra'); await until(async () => await say('cua') === 'True False');
  if (process.env.GIU_ANH) { await say('cua', path.join(process.env.GIU_ANH, 'cua'), '1300', '800'); await say('cua', path.join(process.env.GIU_ANH, 'cua-nho'), '760', '520'); }
  await say('bam-dang-nhap'); await until(async () => (await say('cua-so')).includes("LoginForm"));
  // gõ thật vào hộp: thiếu, sai, cần mã 2 bước, rồi vào được
  const { secret } = await u.ok('POST', '/me/2fa/setup'); await u.ok('POST', '/me/2fa/enable', { code: totp(secret) });
  const box = (re) => until(async () => re.test(await say('hop'))), snap = async (n) => { if (process.env.GIU_ANH) { await new Promise((r) => setTimeout(r, 500)); await say('chup', path.join(process.env.GIU_ANH, n)); } };
  const mark = path.join(base, 'co-dia-chi.exe'), none = path.join(base, 'khong-dia-chi.exe'); fs.writeFileSync(mark, 'x'.repeat(900) + '\nFIXNHANH-URL:https://kho.vi-du.test\n'); fs.writeFileSync(none, 'x'.repeat(900));
  assert.equal(await say('gan-trang', mark), 'https://kho.vi-du.test|True'); assert.equal(await say('gan-trang', none), `http://127.0.0.1:${gate.address().port}|True`); assert.doesNotMatch(await say('hop'), /Đang dùng|Đổi địa chỉ/);
  assert.match(await say('hop'), /kho@test\.local/); await snap('dn-1'); await say('nut', 'Đăng nhập'); await box(/Nhập mật khẩu\./); await say('nhap', 'Mật khẩu', 'sai-mat-khau'); await say('nut', 'Đăng nhập'); await box(/không đúng/i); await snap('dn-2');
  await say('nhap', 'Mật khẩu', 'matkhau-dai-1'); await until(async () => (await say('nut', 'Đăng nhập')) === 'ok'); await box(/Nhập mã 6 số trong/); await say('nhap', 'Mã 2 bước', '000000'); await until(async () => (await say('nut', 'Đăng nhập')) === 'ok'); await box(/không đúng|chưa đúng/i);
  await say('f8'); await snap('dn-3'); await say('nhap', 'Mã 2 bước', totp(secret)); await until(async () => (await say('nut', 'Đăng nhập')) === 'ok');
  await until(async () => await say('cua') === 'False True'); assert.ok((await open('kho-a')).length);
  assert.doesNotMatch(news(), /LOI (LUONG|CHET)/);
  await say('thoat-de-cap-nhat').catch(() => {}); await until(() => app.exitCode === 0, 8000); // đang chờ đăng nhập vẫn đóng được để cập nhật
});
