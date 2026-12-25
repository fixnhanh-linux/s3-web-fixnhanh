import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { client, startStack, until } from './helpers.js';

/* Kho gắn thành ổ đĩa: gắn thật vào Windows rồi đọc ghi như mọi phần mềm. Ổ tạm được gỡ khi xong. */
const opt = { skip: process.platform !== 'win32' };
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fn-kho-'))), exe = path.join(base, 'thu.exe'), run = path.join(base, 'app');
let st, u, app, gate, live = true, X, port, secret; const socks = new Set();
const news = () => { try { return fs.readFileSync(path.join(run, 'tin.txt'), 'utf8'); } catch { return ''; } };
const start = () => { app = spawn(exe, [run, `http://127.0.0.1:${gate.address().port}`, 'dia@test.local', 'matkhau-dai-1'], { stdio: 'ignore' }); };
async function say(...lines) {
  const o = path.join(run, 'tra-loi.txt'); await fsp.rm(o, { force: true });
  await fsp.writeFile(path.join(run, 'lenh.tmp'), '\ufeff' + lines.map((x) => x + '\r\n').join('')); await fsp.rename(path.join(run, 'lenh.tmp'), path.join(run, 'lenh.txt'));
  const r = await until(() => { if (app.exitCode !== null) throw new Error('App đã tắt'); try { return fs.readFileSync(o, 'utf8').replace(/^\ufeff/, '') || ' '; } catch { return null; } }, 15000).catch((e) => { throw new Error(`${e.message}\n${lines}\n${news()}`); });
  if (r.startsWith('LOI')) throw new Error(r); return r;
}
const bytes = async (b, key) => { const r = await u('GET', `/buckets/${b}/info?key=${encodeURIComponent(key)}`); if (r.status !== 200) return null; const { url } = await u.ok('GET', `/buckets/${b}/url?key=${encodeURIComponent(key)}`); return Buffer.from(await (await fetch(url)).arrayBuffer()); };
const text = async (...a) => (await bytes(...a))?.toString();
const idle = () => until(async () => (await say('o-cho')).split('|').slice(2).join('') === '', 30000).catch(async (e) => { throw new Error(`${e.message} ${await say('o-cho')}\n${news()}`); });
const mount = async (s = '') => { const n = news().split('GAN ').length; await say('o-dia', s); const m = await until(() => news().split('GAN ').length > n && /GAN (\w+) (\S*) (\d+) (\w+)\s*$/.exec(news()), 30000); assert.equal(m[1], 'True', news()); X = m[2] + '\\'; port = Number(m[3]); secret = m[4]; };
/** Gọi thẳng máy chủ của ổ đĩa. */
const dav = (method, p, body, headers = {}) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { host: `localhost:${port}`, ...(body ? { 'content-length': Buffer.byteLength(body) } : {}), ...headers } }, (s) => { const c = []; s.on('data', (d) => c.push(d)); s.on('end', () => ok({ status: s.statusCode, text: Buffer.concat(c).toString(), headers: s.headers })); }); r.on('error', no); r.end(body); });

before(async () => {
  if (opt.skip) return;
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe, 'kho'], { stdio: 'ignore' }); st = await startStack();
  gate = net.createServer((c) => { if (!live) return c.destroy(); const s = net.connect(new URL(st.url).port, 'localhost'); for (const [a, b] of [[c, s], [s, c]]) { socks.add(a); a.on('error', () => {}); a.on('close', () => { socks.delete(a); b.destroy(); }); a.pipe(b); } }); await new Promise((r) => gate.listen(0, '127.0.0.1', r));
  u = client(st.url); await u.ok('POST', '/register', { email: 'dia@test.local', name: 'D', password: 'matkhau-dai-1' }); await u.ok('POST', '/buckets', { name: 'kho-a' }); await u.ok('POST', '/buckets', { name: 'kho-b', versioning: true });
  await u.upload('kho-a', 'có sẵn.txt', 'cũ'); await u.upload('kho-a', 'la/a:b?.txt', 'lạ'); await u.upload('kho-a', 'la/HOA.txt', '1'); await u.upload('kho-a', 'la/hoa.txt', '2'); await u.upload('kho-b', 'bao-cao.docx', 'gốc');
  fs.mkdirSync(run, { recursive: true }); start(); await until(() => fs.existsSync(path.join(run, 'cfg/cau-hinh.json'))); await until(async () => (await say('mo', 'kho-a', '').catch(() => '')) === 'ok');
});
after(async () => { if (process.env.THU_LOG) fs.copyFileSync(path.join(run, 'dav.txt'), process.env.THU_LOG); if (app?.exitCode === null) { await say('tra-loi', 'co').catch(() => {}); await say('thoat').catch(() => {}); await until(() => app.exitCode !== null, 8000).catch(() => app.kill()); } if (X && fs.existsSync(X)) try { execFileSync('net', ['use', X.slice(0, 2), '/delete', '/y'], { stdio: 'ignore' }); } catch {} gate?.close(); for (const s of socks) s.destroy(); await st?.stop(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

test('gắn ổ thật: xem, đọc, ghi, thư mục, đổi tên, chuyển, xoá, file lớn', opt, async () => {
  await mount(); assert.deepEqual((await fsp.readdir(X)).sort(), ['kho-a', 'kho-b']); const A = X + 'kho-a\\';
  assert.equal(await fsp.readFile(A + 'có sẵn.txt', 'utf8'), 'cũ'); assert.deepEqual((await fsp.readdir(A + 'la')).sort(), ['HOA.txt', 'a_b_.txt', 'hoa (2).txt'].sort()); assert.equal(await fsp.readFile(A + 'la\\a_b_.txt', 'utf8'), 'lạ'); assert.equal(await fsp.readFile(A + 'la\\hoa (2).txt', 'utf8'), '2');
  await fsp.writeFile(A + 'Ghi chú #1 50%.txt', 'mới'); assert.equal(await fsp.readFile(A + 'Ghi chú #1 50%.txt', 'utf8'), 'mới'); await fsp.writeFile(A + 'có sẵn.txt', 'sửa'); await fsp.mkdir(A + 'Thư mục'); await fsp.writeFile(A + 'Thư mục\\b.txt', 'b');
  await idle(); assert.equal(await text('kho-a', 'Ghi chú #1 50%.txt'), 'mới'); assert.equal(await text('kho-a', 'có sẵn.txt'), 'sửa'); assert.equal(await text('kho-a', 'Thư mục/b.txt'), 'b');
  await fsp.rename(A + 'Thư mục\\b.txt', A + 'Thư mục\\B lớn.txt'); await fsp.rename(A + 'Thư mục', A + 'Đổi'); await fsp.rename(A + 'Đổi\\B lớn.txt', X + 'kho-b\\sang.txt'); await idle(); assert.equal(await text('kho-b', 'sang.txt'), 'b'); assert.equal(await bytes('kho-a', 'Thư mục/b.txt'), null); assert.deepEqual(await fsp.readdir(A + 'Đổi'), []);
  await fsp.unlink(A + 'Ghi chú #1 50%.txt'); await fsp.rm(A + 'Đổi', { recursive: true }); assert.equal(await bytes('kho-a', 'Ghi chú #1 50%.txt'), null); assert.ok(!(await fsp.readdir(A)).includes('Đổi'));
  const big = crypto.randomBytes(60 << 20); await fsp.writeFile(A + 'lớn.bin', big); await idle(); assert.ok((await bytes('kho-a', 'lớn.bin')).equals(big)); assert.ok((await fsp.readFile(A + 'lớn.bin')).equals(big)); await assert.rejects(fsp.mkdir(X + 'kho-moi')); 
});

test('lưu kiểu Word và Excel: file đúng, link chia sẻ còn, không để lại rác', opt, async () => {
  const B = X + 'kho-b\\'; const { url } = await u.ok('POST', '/shares', { bucket: 'kho-b', key: 'bao-cao.docx', hours: 0 });
  for (const [k, tmp, bak] of [['bản hai', '~WRD0001.tmp', '~WRL0002.tmp'], ['bản ba', '5C3A1000', '7D2B0000.tmp']]) {
    assert.ok((await fsp.readFile(B + 'bao-cao.docx', 'utf8')).length); await fsp.writeFile(B + '~$o-cao.docx', 'khoá'); await fsp.writeFile(B + tmp, k); await fsp.rename(B + 'bao-cao.docx', B + bak); await fsp.rename(B + tmp, B + 'bao-cao.docx'); await fsp.unlink(B + bak); await fsp.unlink(B + '~$o-cao.docx');
    await until(async () => (await text('kho-b', 'bao-cao.docx')) === k, 15000); assert.equal(await fsp.readFile(B + 'bao-cao.docx', 'utf8'), k);
  }
  await idle(); const { files } = await u.ok('GET', '/buckets/kho-b/objects?prefix='); assert.deepEqual(files.map((f) => f.key).sort(), ['bao-cao.docx', 'sang.txt']); assert.equal((await u.ok('GET', '/buckets/kho-b/trash')).length, 0); assert.ok((await u.ok('GET', '/shares')).some((s) => s.url === url)); assert.equal((await u.ok('GET', '/buckets/kho-b/versions?key=bao-cao.docx')).length, 3); assert.doesNotMatch(news(), /ở nơi khác/);
});

// Word và Excel thật, chỉ chạy khi chỉ rõ file kịch bản: THU_OFFICE=<office.ps1>
test('Word và Excel thật lưu thẳng vào ổ', { skip: !process.env.THU_OFFICE }, async () => {
  const r = await promisify(execFile)('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', process.env.THU_OFFICE, '-D', X + 'kho-b'], { timeout: 80000 }).catch((e) => e); console.log(r.stdout, r.stderr); if (process.env.THU_LOG) fs.copyFileSync(path.join(run, 'dav.txt'), process.env.THU_LOG);
  await idle(); const l = (await u.ok('GET', '/buckets/kho-b/objects?prefix=')).files.map((f) => f.key); console.log(l, news().split('\n').filter((x) => /BAO|LOI/.test(x)), (await u.ok('GET', '/buckets/kho-b/trash')).map((x) => x.key)); for (const k of ['word that.docx', 'excel that.xlsx']) assert.equal((await bytes('kho-b', k)).subarray(0, 2).toString(), 'PK', k);
  await until(async () => !(await u.ok('GET', '/buckets/kho-b/objects?prefix=')).files.some((f) => /^~|\.tmp$|^[0-9A-F]{8}$/.test(f.key)), 5000);
});

test('nơi khác đã sửa thì giữ cả hai; mất mạng và tắt ngang vẫn gửi tiếp; hết chỗ thì báo', opt, async () => {
  const A = X + 'kho-a\\'; const at = `/${secret}/kho-a/chung.txt`; await u.upload('kho-a', 'chung.txt', 'gốc'); await until(async () => (await dav('GET', at)).text === 'gốc', 15000); /* ổ nhớ danh sách tối đa vài giây */ await u.upload('kho-a', 'chung.txt', 'người khác'); assert.equal((await dav('PUT', at, 'của tôi')).status, 204);
  await until(async () => (await u.ok('GET', '/buckets/kho-a/objects?prefix=chung')).files.length === 2, 15000); assert.equal(await text('kho-a', 'chung.txt'), 'người khác'); assert.match(news(), /BAO chung\.txt vừa được sửa ở nơi khác/);
  await fsp.readdir(A); live = false; for (const s of socks) s.destroy(); assert.equal((await dav('PUT', `/${secret}/kho-a/mang.txt`, 'chờ mạng')).status < 300, true); await new Promise((r) => setTimeout(r, 2500)); assert.match(await say('o-cho'), /mang\.txt/);
  app.kill(); await new Promise((r) => app.once('exit', r)); live = true; start(); await until(async () => (await text('kho-a', 'mang.txt')) === 'chờ mạng', 30000); await until(async () => (await say('o-cho')).split('|')[1] !== '', 20000); assert.equal(await fsp.readFile(X + 'kho-a\\mang.txt', 'utf8'), 'chờ mạng');
  const { usage } = await u.ok('GET', '/me'); st.sql('UPDATE users SET quota_override=? WHERE email=?', usage.bytes + 1000, 'dia@test.local'); await say('o-go'); await until(() => /GO True\s*$/.test(news())); await mount(); assert.equal((await dav('PUT', `/${secret}/kho-a/qua.bin`, 'x'.repeat(5000))).status, 507); await until(() => /không đủ chỗ cho qua\.bin/.test(news())); assert.equal(await bytes('kho-a', 'qua.bin'), null); st.sql('UPDATE users SET quota_override=NULL WHERE email=?', 'dia@test.local');
});

test('chỉ app của chủ máy vào được; đóng cửa sổ thì ổ còn, thoát thì gỡ', opt, async () => {
  assert.equal((await dav('PROPFIND', '/sai/kho-a', '', { depth: '1' })).status, 404); assert.equal((await dav('PROPFIND', `/${secret}`, '', { host: `evil.test:${port}` })).status, 403); assert.ok(!(await dav('PROPFIND', '/', '', { depth: '1' })).text.includes(secret)); assert.equal((await dav('GET', `/${secret}/kho-a/..%2f..%2fx`)).status, 400);
  assert.equal((await dav('MOVE', `/${secret}/kho-a/mang.txt`, '', { destination: `http://localhost:${port}/${secret}/kho-a/chung.txt`, overwrite: 'F' })).status, 412); assert.equal((await dav('PUT', `/${secret}/kho-a/khong-co/x.txt`, 'x')).status, 409); const k = await dav('LOCK', `/${secret}/kho-a/mang.txt`, '<lockinfo xmlns="DAV:"><owner><href>a</href></owner></lockinfo>'); assert.equal(k.status, 200); assert.match(k.headers['lock-token'], /opaquelocktoken/);
  const r = await new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port, path: `/${secret}/kho-a/mang.txt`, headers: { host: `localhost:${port}`, range: 'bytes=2-4' } }, (s) => { s.resume(); ok(s); }); q.on('error', no); q.end(); }); assert.equal(r.statusCode, 206); assert.match(r.headers['content-range'], /^bytes 2-4\//);
  assert.equal((await dav('DELETE', `/${secret}/kho-b`)).status, 403); assert.ok((await u.ok('GET', '/buckets')).some((b) => b.name === 'kho-b')); // không xoá được cả kho từ ổ đĩa
  await say('bam', 'Gắn thành ổ đĩa...'); await until(async () => /Gắn kho thành ổ đĩa Windows[^]*Gỡ ổ đĩa/.test(await say('hop'))); if (process.env.GIU_ANH) { await new Promise((r) => setTimeout(r, 1200)); await say('chup', path.join(process.env.GIU_ANH, 'o-dia')); } await say('nut', 'Đóng'); await until(async () => (await say('hop')) === 'khong');
  await say('o-go'); await until(() => /GO True\s*$/.test(news())); assert.ok(!fs.existsSync(X)); await mount('kho-b'); assert.ok((await fsp.readdir(X)).includes('sang.txt'));
  await say('thoat', 'cua-so'); await until(async () => (await say('o-cho')).startsWith('False')); assert.ok(fs.existsSync(X)); assert.match(news(), /vẫn dùng được/);
  await say('tra-loi', 'co'); await say('thoat').catch(() => {}); await until(() => app.exitCode !== null, 15000); assert.ok(!fs.existsSync(X)); assert.doesNotMatch(news(), /LOI (LUONG|CHET|O DIA)/); assert.deepEqual(fs.readdirSync(path.join(run, 'cfg/o-dia')).filter((f) => f.endsWith('.bin')), []);
});
