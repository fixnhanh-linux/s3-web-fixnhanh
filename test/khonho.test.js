import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { client, startStack, until } from './helpers.js';

/* Nhớ việc dở qua lần mở sau, giới hạn tốc độ và số file cùng lúc. */
const opt = { skip: process.platform !== 'win32' };
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fn-kho-'))), exe = path.join(base, 'thu.exe'), run = path.join(base, 'app'), pic = process.env.GIU_ANH;
let st, u, app;
const news = () => { try { return fs.readFileSync(path.join(run, 'tin.txt'), 'utf8'); } catch { return ''; } };
async function say(...lines) {
  const o = path.join(run, 'tra-loi.txt'); fs.rmSync(o, { force: true });
  fs.writeFileSync(path.join(run, 'lenh.tmp'), '\ufeff' + lines.map((x) => x + '\r\n').join('')); fs.renameSync(path.join(run, 'lenh.tmp'), path.join(run, 'lenh.txt'));
  const r = await until(() => { if (app.exitCode !== null) throw new Error('App đã tắt'); try { return fs.readFileSync(o, 'utf8').replace(/^\ufeff/, '') || ' '; } catch { return null; } }, 15000).catch((e) => { throw new Error(`${e.message}\n${lines}\n${news()}`); });
  if (r.startsWith('LOI')) throw new Error(r); return r;
}
const list = () => until(async () => { const r = await say('ds'); return r !== '...' && r.split('\n|')[0].split('\n').filter(Boolean); });
const open = async (b, p = '') => { await until(() => say('mo', b, p).catch((e) => { if (app.exitCode !== null) throw e; })); return list(); };
const box = (re) => until(async () => { const r = await say('hop'); return re.test(r) && r; }).catch(async (e) => { throw new Error(`${e.message} chờ ${re}, đang là: ${await say('hop')}\n${news()}`); });
const gone = () => until(async () => (await say('hop')) === 'khong');
const press = async (t) => { await until(async () => (await say('nut', t)) !== 'tat'); };
const bytes = async (b, key) => { const r = await u('GET', `/buckets/${b}/info?key=${encodeURIComponent(key)}`); if (r.status !== 200) return null; const { url } = await u.ok('GET', `/buckets/${b}/url?key=${encodeURIComponent(key)}`); return Buffer.from(await (await fetch(url)).arrayBuffer()); };
const text = async (...a) => (await bytes(...a))?.toString();
const store = async (n) => (await u.ok('GET', '/buckets')).find((b) => b.name === n);

const start = () => { app = spawn(exe, [run, st.url, 'nho@test.local', 'matkhau-dai-1'], { stdio: 'ignore' }); };
const jobs = async () => (await say('viec')).split('\n|')[0].split('\n').filter(Boolean).map((l) => { const [s, name, , error] = l.split('\t'); return { s, name, error }; });
const wait = (f, ms = 40000) => until(async () => { const l = await jobs(); return f(l) && l; }, ms).catch(async (e) => { throw new Error(`${e.message}: ${f}\n${JSON.stringify(await jobs())}\n${news()}`); });
const saved = () => { try { return Object.values(JSON.parse(fs.readFileSync(path.join(run, 'cfg/viec-do.json'), 'utf8').replace(/^\ufeff/, ''))); } catch { return null; } };
const file = (n, size, v = 7) => { const f = path.join(base, n); fs.writeFileSync(f, Buffer.alloc(size, v)); return f; };
const speed = async (s, n) => { await say('bam', 'Tốc độ và số file cùng lúc...'); await box(/Tốc độ và số file/); await say('nhap', 'Tốc độ tối đa', s); await say('nhap', 'Số file cùng lúc', String(n)); };
const quit = async () => { await say('thoat').catch((e) => { if (app.exitCode === null) throw e; }); await until(() => app.exitCode !== null); };

before(async () => {
  if (opt.skip) return;
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe, 'kho'], { stdio: 'ignore' }); st = await startStack();
  u = client(st.url); await u.ok('POST', '/register', { email: 'nho@test.local', name: 'N', password: 'matkhau-dai-1' }); await u.ok('POST', '/buckets', { name: 'mot' }); await u.upload('mot', 'tai.txt', 'từ kho');
  fs.mkdirSync(run, { recursive: true }); start();
});
after(async () => { app?.kill(); await st?.stop(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

test('giới hạn tốc độ và số file cùng lúc, đổi giữa chừng có tác dụng ngay', opt, async () => {
  await open('mot'); await speed('512 KB/giây', 1); if (pic) await say('chup', path.join(pic, 'toc-do')); await press('Lưu'); await gone();
  const cfg = JSON.parse(fs.readFileSync(path.join(run, 'cfg/cau-hinh.json'), 'utf8').replace(/^\ufeff/, '')); assert.equal(cfg.Speed, 512); assert.equal(cfg.Lanes, 1);
  const t = Date.now(); await say('len', 'mot', 'cham/', file('c1.bin', 1 << 20), file('c2.bin', 1 << 20)); let most = 0; await wait((l) => { most = Math.max(most, l.filter((j) => j.s === 'Run').length); return l.length === 2 && l.every((j) => j.s === 'Done'); });
  const took = Date.now() - t; assert.ok(took > 3500, `${took}ms`); assert.equal(most, 1); assert.equal((await bytes('mot', 'cham/c2.bin')).length, 1 << 20);
  await say('don'); await speed('256 KB/giây', 4); await press('Lưu'); await gone(); await say('len', 'mot', 'doi/', ...Array.from({ length: 6 }, (_, i) => file(`d${i}.bin`, 5 << 20))); await wait((l) => l.filter((j) => j.s === 'Run').length === 4); assert.match(await say('tong'), /tối đa 256 KB\/giây$/); // 30 MB ở tốc độ này mất 2 phút
  await speed('Không giới hạn', 3); await press('Lưu'); await gone(); await wait((l) => l.every((j) => j.s === 'Done'), 25000); assert.doesNotMatch(await say('tong'), /tối đa/); await say('don');
});

test('tắt app giữa chừng: lần sau còn việc dở, không tự chạy, không đè bản mới hơn', opt, async () => {
  await speed('256 KB/giây', 3); await press('Lưu'); await gone(); await say('len', 'mot', 'do/', ...[1, 2, 3, 4].map((i) => file(`e${i}.bin`, 4 << 20, i))); await open('mot'); await say('ve', path.join(base, 've2'), 'tai.txt'); await wait((l) => l.length === 5);
  await until(() => saved()?.[0].length === 5, 9000); await quit(); assert.equal(saved()[0].length, 5); assert.match(news(), /lần sau mở app bạn có thể chạy tiếp/);
  await new Promise((r) => setTimeout(r, 1100)); await u.upload('mot', 'do/e2.bin', 'người khác sửa'); fs.mkdirSync(path.join(base, 've2'), { recursive: true }); fs.writeFileSync(path.join(base, 've2/tai.txt'), 'của tôi');
  start(); let l = await wait((x) => x.length === 5); await new Promise((r) => setTimeout(r, 1500)); l = await jobs(); assert.ok(l.every((j) => j.s === 'Stop'), JSON.stringify(l)); assert.equal(await say('tong'), '5 việc chưa xong, bấm Chạy hết để làm tiếp'); if (pic) await say('cua', path.join(pic, 'viec-do'), '1100', '720');
  await speed('Không giới hạn', 3); await press('Lưu'); await gone(); await say('loc', 'Chạy hết'); l = await wait((x) => x.every((j) => j.s === 'Done' || j.s === 'Fail')); assert.deepEqual(l.filter((j) => j.s === 'Fail').map((j) => j.name).sort(), ['e2.bin', 'tai.txt'], JSON.stringify(l)); assert.ok(l.filter((j) => j.s === 'Fail').every((j) => /đã có bản mới hơn/.test(j.error)));
  assert.equal(await text('mot', 'do/e2.bin'), 'người khác sửa'); assert.equal(fs.readFileSync(path.join(base, 've2/tai.txt'), 'utf8'), 'của tôi'); assert.deepEqual(await bytes('mot', 'do/e3.bin'), Buffer.alloc(4 << 20, 3));
  await quit(); start(); l = await wait((x) => x.length === 2); assert.ok(l.every((j) => j.s === 'Fail')); // việc lỗi cũng được nhớ, kèm lý do
});

test('đổi tài khoản không mang theo việc dở, quay lại thì còn; làm xong thì quên', opt, async () => {
  const login = async () => { await until(async () => (await say('cua')).startsWith('True')); await until(async () => { if ((await say('hop')) !== 'khong') return true; await say('bam-dang-nhap'); return false; }); };
  await say('ra'); await wait((l) => l.length === 0); assert.equal(saved()[0].length, 2); const k = await u.ok('POST', '/keys', { name: 'app', perm: 'rw' }); await login(); await press('Khoá S3'); for (const [n, v] of [['Địa chỉ S3', st.s3Url], ['Access key', k.accessKey], ['Secret key', k.secretKey]]) await say('nhap', n, v); await press('Đăng nhập'); await gone(); await until(async () => (await say('ten-kho')).includes('mot')); assert.equal((await jobs()).length, 0);
  // nối thẳng S3 cũng nhớ việc dở và cũng không đè bản mới hơn
  await open('mot'); await speed('256 KB/giây', 2); await press('Lưu'); await gone(); await say('len', 'mot', 's3/', file('g1.bin', 4 << 20), file('g2.bin', 4 << 20)); await wait((l) => l.length === 2); await quit(); assert.equal(saved().length, 2); await new Promise((r) => setTimeout(r, 1100)); await u.upload('mot', 's3/g1.bin', 'mới'); start(); await wait((l) => l.length === 2 && l.every((j) => j.s === 'Stop')); assert.doesNotMatch(fs.readFileSync(path.join(run, 'cfg/viec-do.json'), 'utf8'), new RegExp(k.secretKey.replace(/[^\w]/g, '.')));
  await speed('Không giới hạn', 3); await press('Lưu'); await gone(); await say('lai'); const l = await wait((x) => x.every((j) => j.s === 'Done' || j.s === 'Fail')); assert.deepEqual(l.map((j) => j.s), ['Fail', 'Done']); assert.match(l[0].error, /Trên kho đã có bản mới hơn/); assert.equal(await text('mot', 's3/g1.bin'), 'mới'); await say('loc', 'Huỷ hết'); await wait((x) => x.every((j) => j.s === 'Done'));
  await say('ra'); await login(); await say('dn'); await wait((x) => x.length === 2 && x.every((j) => j.s === 'Fail')); await say('lai'); await wait((x) => x.every((j) => j.s === 'Done')); assert.equal(fs.readFileSync(path.join(base, 've2/tai.txt'), 'utf8'), 'từ kho'); assert.equal((await bytes('mot', 'do/e2.bin')).length, 4 << 20);
  await until(() => !fs.existsSync(path.join(run, 'cfg/viec-do.json')), 9000); assert.doesNotMatch(news(), /LOI (LUONG|CHET)/);
});
