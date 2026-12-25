import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { client, startStack, until } from './helpers.js';

/* App Windows tự sao lưu thư mục: chạy đúng app thật với máy chủ thử. Chỉ chạy được trên Windows. */
const opt = { skip: process.platform !== 'win32' };
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-luu-')), exe = path.join(base, 'thu.exe'), src = path.join(base, 'Tài liệu'), run = path.join(base, 'app');
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const w = (p, data) => { const f = path.join(src, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
let st, u, app, gate, live = true;
const socks = new Set();
const start = () => { app = spawn(exe, [run, `http://127.0.0.1:${gate.address().port}`, 'luu@test.local', 'matkhau-dai-1', '--canh'], { stdio: 'ignore' }); };
async function say(...lines) {
  const out = path.join(run, 'tra-loi.txt'); fs.rmSync(out, { force: true });
  fs.writeFileSync(path.join(run, 'lenh.tmp'), '\ufeff' + lines.join('\r\n')); fs.renameSync(path.join(run, 'lenh.tmp'), path.join(run, 'lenh.txt'));
  return until(() => { try { return fs.readFileSync(out, 'utf8').replace(/^\ufeff/, '') || ' '; } catch { return null; } }, 20000).catch((e) => { throw new Error(`${e.message}\n${lines}, mã thoát ${app.exitCode}\n${news()}`); });
}
const state = async (i = 0) => { const [s, sent, bad] = (await say('tinh-trang')).split('\n')[i].split('\t'); return { s, sent: Number(sent), bad }; };
const calm = (n, i = 0) => until(async () => { const x = await state(i); return x.s === `Đã sao lưu ${n.toLocaleString('vi-VN')} file` && x; }, 25000).catch(async (e) => { throw new Error(`${e.message} ${n} ${JSON.stringify(await state(i))}`); });
const bytes = async (key, b = 'kho-luu') => { const r = await u('GET', `/buckets/${b}/info?key=${encodeURIComponent(key)}`); if (r.status !== 200) return null; const { url } = await u.ok('GET', `/buckets/${b}/url?key=${encodeURIComponent(key)}`); return Buffer.from(await (await fetch(url)).arrayBuffer()); };
const has = async (key, data, bucket) => { const b = await bytes(key, bucket); return !!b && b.equals(Buffer.from(data)); };
const news = () => { try { return fs.readFileSync(path.join(run, 'tin.txt'), 'utf8'); } catch { return ''; } };

before(async () => {
  if (opt.skip) return;
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe], { stdio: 'ignore' });
  st = await startStack({ scan: 2 });
  // Cổng trung gian để giả mất mạng.
  gate = net.createServer((c) => { if (!live) return c.destroy(); const s = net.connect(new URL(st.url).port, 'localhost'); for (const [a, b] of [[c, s], [s, c]]) { socks.add(a); a.on('error', () => {}); a.on('close', () => { socks.delete(a); b.destroy(); }); a.pipe(b); } });
  await new Promise((r) => gate.listen(0, '127.0.0.1', r));
  u = client(st.url); await u.ok('POST', '/register', { email: 'luu@test.local', name: 'L', password: 'matkhau-dai-1' });
  await u.ok('POST', '/buckets', { name: 'kho-luu', versioning: true });
  fs.mkdirSync(run, { recursive: true }); fs.mkdirSync(src); start();
});
after(async () => { app?.kill(); gate?.close(); for (const s of socks) s.destroy(); await st?.stop(); if (process.env.GIU_ANH) for (const f of ['BackupForm.png', 'BackupAdd.png']) fs.copyFileSync(path.join(run, f), path.join(process.env.GIU_ANH, f)); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const big = crypto.randomBytes(40 << 20);
const deep = Array.from({ length: 6 }, (_, i) => `thu-muc-rat-dai-${i}-${'x'.repeat(40)}`).join('/') + '/cuoi.txt';
test('gửi file đang có: tên tiếng Việt, trống, lớn, đường dẫn dài; bỏ file ẩn, file tạm, lối tắt vòng', opt, async () => {
  w('Báo cáo quý 4.txt', 'số liệu'); w('ảnh/bé #1 + 50%.png', 'png'); w('trống.txt', ''); w('phim.bin', big); w(deep, 'sâu'); w('~$khoa.docx', 'x'); w('tai.crdownload', 'x');
  execFileSync('attrib', ['+h', w('an.txt', 'x')]); fs.symlinkSync(src, path.join(src, 'vong'), 'junction');
  assert.equal(await say('them', src, 'kho-luu', 'may/Tài liệu/', '1', '0'), 'ok');
  await calm(5);
  for (const [k, v] of [['Báo cáo quý 4.txt', 'số liệu'], ['ảnh/bé #1 + 50%.png', 'png'], ['trống.txt', ''], [deep, 'sâu']]) assert.ok(await has(`may/Tài liệu/${k}`, v), k);
  assert.equal(md5(await bytes('may/Tài liệu/phim.bin')), md5(big));
  const l = await u.ok('GET', `/buckets/kho-luu/objects?prefix=${encodeURIComponent('may/')}&q=${encodeURIComponent('t')}`);
  assert.ok(!l.files.some((f) => /an\.txt|~\$|crdownload|vong/.test(f.key)));
  assert.ok((await say('them', path.join(src, 'ảnh'), 'kho-luu', 'x/', '1', '0')).includes('lồng'));
  for (const p of ['C:\\', 'C:\\Windows', base + '\\khong-co', run]) assert.notEqual(await say('them', p, 'kho-luu', 'x/', '1', '0'), 'ok', p);
});

test('file mới, sửa, đổi tên, chép cả thư mục vào; xoá trên máy không xoá trên kho', opt, async () => {
  w('moi.txt', 'một'); await until(() => has('may/Tài liệu/moi.txt', 'một'));
  w('moi.txt', 'hai'); await until(() => has('may/Tài liệu/moi.txt', 'hai'));
  assert.ok((await u.ok('GET', `/buckets/kho-luu/versions?key=${encodeURIComponent('may/Tài liệu/moi.txt')}`)).length >= 2, 'giữ bản cũ');
  const out = path.join(base, 'ngoai'); fs.mkdirSync(path.join(out, 'con'), { recursive: true }); fs.writeFileSync(path.join(out, 'con', 'a.txt'), 'a'); fs.renameSync(out, path.join(src, 'chuyen-vao'));
  await until(() => has('may/Tài liệu/chuyen-vao/con/a.txt', 'a'));
  fs.renameSync(path.join(src, 'moi.txt'), path.join(src, 'doi-ten.txt')); await until(() => has('may/Tài liệu/doi-ten.txt', 'hai'));
  fs.rmSync(path.join(src, 'doi-ten.txt')); await new Promise((r) => setTimeout(r, 2500));
  assert.ok(await has('may/Tài liệu/doi-ten.txt', 'hai')); assert.ok(await has('may/Tài liệu/moi.txt', 'hai'));
});

test('file đang được ghi thì chờ ghi xong, không bao giờ gửi bản dở', opt, async () => {
  const fd = fs.openSync(path.join(src, 'dang-ghi.log'), 'w');
  for (let i = 0; i < 8; i++) { fs.writeSync(fd, `dòng ${i}\n`); await new Promise((r) => setTimeout(r, 400)); }
  await until(async () => (await state()).bad.includes('app khác'));
  assert.equal(await bytes('may/Tài liệu/dang-ghi.log'), null);
  fs.closeSync(fd); await say('ngay');
  await until(() => has('may/Tài liệu/dang-ghi.log', Array.from({ length: 8 }, (_, i) => `dòng ${i}\n`).join('')));
  assert.equal((await state()).bad, '');
});

test('mở lại app: không gửi lại, bắt được file đổi lúc tắt; tắt ngang thì trả lại chỗ', opt, async () => {
  await say('thoat'); w('luc-tat.txt', 'x'); start();
  await until(() => has('may/Tài liệu/luc-tat.txt', 'x'));
  await until(async () => /^Đã/.test((await state()).s)); assert.equal((await state()).sent, 1);
  w('ngang.bin', crypto.randomBytes(300 << 20)); await until(async () => (await u.ok('GET', '/me')).usage.pending > 0, 20000);
  await until(() => fs.readFileSync(path.join(run, 'cfg', 'sao-luu-do.txt'), 'utf8').trim());
  app.kill(); await new Promise((r) => app.once('exit', r)); assert.ok((await u.ok('GET', '/me')).usage.pending > 0);
  fs.rmSync(path.join(src, 'ngang.bin')); start(); await until(async () => (await u.ok('GET', '/me')).usage.pending === 0);
  assert.equal(await bytes('may/Tài liệu/ngang.bin'), null);
});

test('mất mạng, hết phiên, đầy kho: dừng, báo đúng lý do rồi tự chạy tiếp', opt, async () => {
  live = false; for (const s of socks) s.destroy(); w('mat-mang.txt', 'm'); await until(async () => (await state()).s.startsWith('Mất kết nối'));
  live = true; await say('ngay'); await until(() => has('may/Tài liệu/mat-mang.txt', 'm'));
  st.sql("UPDATE sessions SET expires_at=? WHERE ua LIKE 'FixNhanh-%'", Date.now() + 864e5); w('gia-han.txt', 'g'); await until(() => has('may/Tài liệu/gia-han.txt', 'g'));
  const dev = (await u.ok('GET', '/me/sessions')).filter((s) => /^FixNhanh-/.test(s.ua)); assert.ok(dev.length);
  st.sql("DELETE FROM sessions WHERE ua LIKE 'FixNhanh-%' AND expires_at<?", Date.now() + 2 * 864e5); assert.ok((await u.ok('GET', '/me/sessions')).some((s) => /^FixNhanh-/.test(s.ua)), 'phiên của app được gia hạn');
  st.sql("DELETE FROM sessions WHERE ua LIKE 'FixNhanh-%'"); w('het-phien.txt', 'h'); await until(async () => (await state()).s === 'Cần đăng nhập'); assert.ok(news().includes('Phiên đăng nhập đã hết'));
  await say('dang-nhap'); await until(() => has('may/Tài liệu/het-phien.txt', 'h'));
  const { bytes: now } = (await u.ok('GET', '/me')).usage; st.sql('UPDATE users SET quota_override=? WHERE email=?', now + 1000, 'luu@test.local');
  w('qua-to.txt', 'q'.repeat(5000)); await until(async () => (await state()).s.startsWith('Kho đã đầy')); assert.ok(news().includes('Kho đã đầy'));
  st.sql('UPDATE users SET quota_override=NULL WHERE email=?', 'luu@test.local'); await say('ngay'); await until(() => has('may/Tài liệu/qua-to.txt', 'q'.repeat(5000)));
});

test('hộp thoại thêm thư mục tạo kho mới giữ bản cũ 30 ngày', opt, async () => {
  const d = path.join(base, 'Ảnh gia đình'); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'a.jpg'), 'jpg');
  assert.match(await say('anh', d), /^OK/, news());
  const b = (await u.ok('GET', '/buckets')).find((x) => x.name.startsWith('sao-luu-')); assert.ok(b.versioning && b.noncurrentDays === 30 && !b.public);
  await until(async () => (await has(`${os.hostname()}/Ảnh gia đình/a.jpg`, 'jpg', b.name)));
  await say('bo', '1');
});

test('tạm dừng, bỏ thư mục, thêm lại không gửi trùng, chọn chỉ gửi file mới', opt, async () => {
  await say('dung', '1'); w('khi-dung.txt', 'd'); await new Promise((r) => setTimeout(r, 2500)); assert.equal(await bytes('may/Tài liệu/khi-dung.txt'), null);
  await say('dung', '0'); await until(() => has('may/Tài liệu/khi-dung.txt', 'd')); await until(async () => /^Đã/.test((await state()).s));
  await say('bo', '0'); w('luc-bo.txt', 'b'); assert.equal((await say('tinh-trang')).trim(), '');
  assert.equal(await say('them', src, 'kho-luu', 'may/Tài liệu/', '1', '1'), 'ok'); await until(() => has('may/Tài liệu/luc-bo.txt', 'b')); await until(async () => /^Đã/.test((await state()).s));
  assert.equal((await state()).sent, 1, 'chỉ gửi file chưa có, kể cả file 40 MB chia phần');
  const two = path.join(base, 'hai'); fs.mkdirSync(two); fs.writeFileSync(path.join(two, 'cu.txt'), 'cu');
  assert.equal(await say('them', two, 'kho-luu', 'hai/', '0', '0'), 'ok'); await calm(1, 1); fs.writeFileSync(path.join(two, 'moi.txt'), 'moi'); await until(() => has('hai/moi.txt', 'moi')); assert.equal(await bytes('hai/cu.txt'), null);
});
