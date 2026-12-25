import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { iconPng } from '../server/icon.js';
import { client, startStack, until } from './helpers.js';

/* Lùi tới, ghim, dạng lưới, dung lượng và file trùng, đổi tên hàng loạt: bấm trong app thật. */
const opt = { skip: process.platform !== 'win32' };
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fn-kho-'))), exe = path.join(base, 'thu.exe'), run = path.join(base, 'app'), pic = process.env.GIU_ANH;
let st, u, b, app;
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

before(async () => {
  if (opt.skip) return;
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe, 'kho'], { stdio: 'ignore' }); st = await startStack();
  u = client(st.url); await u.ok('POST', '/register', { email: 'plus@test.local', name: 'P', password: 'matkhau-dai-1' }); b = client(st.url); await b.ok('POST', '/register', { email: 'khach@test.local', name: 'K', password: 'matkhau-dai-1' });
  await u.ok('POST', '/buckets', { name: 'mot' }); await u.ok('POST', '/buckets', { name: 'hai' });
  for (const [i, c] of ['#2563c4', '#1b9e8a', '#d98e04', '#7c4dbd'].entries()) await u.upload('mot', `anh/hinh ${i + 1}.png`, iconPng(256, { main: c, mark: '#ffffff' })); await u.upload('mot', 'anh/hong.png', 'không phải ảnh'); await u.upload('mot', 'anh/ghi chú dài để xem chữ có xuống dòng không.txt', 'chữ'); await u.ok('POST', '/buckets/mot/folders', { path: 'anh/con' });
  await u.upload('mot', 'tài liệu/báo cáo.pdf', 'p'.repeat(3000)); await u.upload('mot', 'bản sao.pdf', 'p'.repeat(3000)); await u.upload('mot', 'tài liệu/bản ba.pdf', 'p'.repeat(3000)); await u.upload('mot', 'phim.mp4', 'v'.repeat(9000)); await u.upload('mot', 'khác cỡ.pdf', 'p'.repeat(2999));
  fs.mkdirSync(run, { recursive: true }); app = spawn(exe, [run, st.url, 'plus@test.local', 'matkhau-dai-1'], { stdio: 'ignore' });
});
after(async () => { app?.kill(); await st?.stop(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const shot = async (n) => { if (pic) await say('chup', path.join(pic, n)); };
const ask = (name, re, ...pick) => until(async () => { // app đang bận lưu thì bỏ qua cú bấm, nên bấm lại
  if ((await say('hop')) === 'khong') await say('bam', name, ...pick);
  for (let i = 0; i < 8; i++) { const r = await say('hop'); if (r !== 'khong') return box(re); await new Promise((x) => setTimeout(x, 100)); }
});

const at = (x) => until(async () => (await say('dau')) === x).catch(async (e) => { throw new Error(`${e.message} chờ ${x}, đang ở ${await say('dau')}`); });
const keys = async (b, p) => (await u.ok('GET', `/buckets/${b}/objects?prefix=${encodeURIComponent(p)}`)).files.map((f) => f.key.slice(p.length));

test('lùi và tới qua các thư mục và kho', opt, async () => {
  await open('mot'); await open('mot', 'anh/'); await open('hai'); await say('phim', 'Alt, Left'); await at('mot/anh/'); await say('phim', 'Alt, Left'); await at('mot/'); await say('bam', 'Đi tới'); await at('mot/anh/');
  await open('mot', 'tài liệu/'); await say('phim', 'Alt, Right'); await new Promise((r) => setTimeout(r, 300)); await at('mot/tài liệu/'); await say('phim', 'Alt, Left'); await at('mot/anh/');
});

test('ghim thư mục và file, giữ trên máy chủ, đổi tên thì ghim đi theo', opt, async () => {
  await open('mot', 'anh/'); await until(async () => { await say('bam', 'Ghim vào cột trái'); return until(async () => (await say('ghim')) === 'mot/anh/', 1500).catch(() => false); });
  await open('mot'); await say('bam', 'Ghim vào cột trái', 'phim.mp4'); await until(async () => /mot\/phim\.mp4/.test(await say('ghim'))); assert.equal((await u.ok('GET', '/favorites')).length, 2); if (pic) await say('anh', path.join(pic, 'ghim'), '1500', '900');
  await u.ok('POST', '/buckets/mot/transfer', { mode: 'rename', keys: ['phim.mp4'], name: 'phim mới.mp4' }); await say('phim', 'F5'); await until(async () => /mot\/phim mới\.mp4/.test(await say('ghim'))); await u.ok('POST', '/favorites', { bucket: 'mot', key: 'phim mới.mp4', on: false }); await say('phim', 'F5'); await until(async () => (await say('ghim')) === 'mot/anh/');
  assert.equal((await b('POST', '/favorites', { bucket: 'mot', key: 'anh/', on: true })).status, 404);
});

test('dạng lưới: hiện ảnh nhỏ, bỏ qua ảnh hỏng, vẫn chọn và đổi thư mục được', opt, async () => {
  await open('mot', 'anh/'); await until(async () => { await say('phim', 'F5'); await say('bam', 'Xem dạng lưới'); return (await say('luoi')).startsWith('LargeIcon'); });
  if (pic) await say('anh', path.join(pic, 'luoi'), '1500', '900'); else await say('co', '1500', '900'); await until(async () => (await say('luoi')).startsWith('LargeIcon|4|')); if (pic) await say('anh', path.join(pic, 'luoi'), '1500', '900', 'anh/hinh 2.png');
  await say('chon', 'anh/hinh 1.png', 'anh/hinh 3.png'); assert.equal(await say('da-chon'), 'anh/hinh 1.png\nanh/hinh 3.png'); await say('phim', 'F5'); await list(); assert.equal(await say('da-chon'), 'anh/hinh 1.png\nanh/hinh 3.png'); await open('mot'); await open('mot', 'anh/');
  await say('phim', 'F5'); await list(); await say('mui-ten', 'Home'); const l = (await list()).map((x) => x.slice(2)), go = []; for (const k of ['Home', 'Right', 'Right', 'Left', 'Down', 'Up', 'End', 'Right']) go.push(l.indexOf(await say('mui-ten', k))); assert.deepEqual([...go.slice(0, 4), go[5], go[6], go[7]], [0, 1, 2, 1, 1, l.length - 1, l.length - 1], go.join()); assert.ok(go[4] > 2, go.join()); // Down xuống hàng dưới
  await say('bam', 'Xem dạng lưới'); assert.match(await say('luoi'), /^Details/); assert.equal(await say('co', '1100', '700'), 'gon');
});

test('đổi tên hàng loạt: đánh số, tìm và thay, báo trùng, đổi vòng tròn', opt, async () => {
  const p = ['1', '2', '3', '4'].map((n) => `anh/hinh ${n}.png`); await open('mot', 'anh/'); await ask('Đổi tên...', /Đổi tên 4 mục/, ...p); await box(/Gõ tên mới/); await say('nhap', 'Tên mới', 'hong'); await say('nhap', 'Bắt đầu từ', '9'); await box(/hinh 1\.png \| hong 09\.png[^]*hinh 4\.png \| hong 12\.png/); await shot('doi-ten'); await say('nhap', 'Tên mới', 'a/b'); await box(/không được chứa dấu/);
  await say('nhap', 'Cách đổi', 'Tìm và thay chữ'); await say('nhap', 'Tên mới', 'hinh 1'); await say('nhap', 'Thay bằng', 'hong'); await box(/Thư mục này đã có hong\.png/); await say('nhap', 'Tên mới', 'hinh'); await say('nhap', 'Thay bằng', 'ảnh'); await box(/hinh 1\.png \| ảnh 1\.png/); await press('Đổi tên'); await gone(); await until(async () => (await keys('mot', 'anh/')).filter((k) => /^ảnh \d\.png$/.test(k)).length === 4);
  // tên mới trùng tên cũ của mục bên cạnh: 1 thành 2, 2 thành 3...
  const one = await bytes('mot', 'anh/ảnh 1.png'); await until(async () => (await list()).includes('F anh/ảnh 4.png')); await ask('Đổi tên...', /Đổi tên 4 mục/, ...p.map((x) => x.replace('hinh', 'ảnh'))); await say('nhap', 'Tên mới', 'so'); await say('nhap', 'Bắt đầu từ', '1'); await press('Đổi tên'); await gone(); await until(async () => (await keys('mot', 'anh/')).includes('so 04.png')); await until(async () => (await list()).includes('F anh/so 04.png'));
  await ask('Đổi tên...', /Đổi tên 4 mục/, ...[1, 2, 3, 4].map((n) => `anh/so 0${n}.png`)); await say('nhap', 'Tên mới', 'so'); await say('nhap', 'Bắt đầu từ', '2'); await press('Đổi tên'); await gone(); await until(async () => { const k = await keys('mot', 'anh/'); return k.includes('so 05.png') && !k.includes('so 01.png'); }); assert.ok((await bytes('mot', 'anh/so 02.png')).equals(one));
});

test('dung lượng: theo loại, file lớn, thư mục; xoá bản thừa mà luôn còn một bản', opt, async () => {
  const s = await u.ok('GET', '/buckets/mot/stats'); assert.equal(s.kinds.doc.count, 5); assert.equal(s.kinds.image.count, 5); assert.equal(s.kinds.video.size, 9000); assert.equal(s.biggest[0].key, 'phim mới.mp4'); assert.equal(s.dups.length, 1); assert.equal(s.wasted, 6000); assert.equal((await b('GET', '/buckets/mot/stats')).status, 404);
  await open('mot'); await ask('Dung lượng và file trùng...', /phim mới\.mp4 \| 8\.8 KB/); await shot('dung-luong'); await press('Theo thư mục'); await box(/tài liệu\/ \| [^\n]* \| 2 file/); await press('File trùng nhau'); await box(/bản đầu tiên[^]*bản thừa/); await press('Chọn các bản thừa'); await shot('trung'); assert.equal(await say('dong-chon', 'tài liệu/báo cáo.pdf', 'bản sao.pdf', 'tài liệu/bản ba.pdf'), '3'); await press('Xoá file đã chọn'); await box(/để lại ít nhất một bản/);
  await press('Chọn các bản thừa'); await press('Xoá file đã chọn'); await box(/Không có file nào trùng nhau/); assert.match(news(), /Xoá 2 file/); assert.equal((await text('mot', 'tài liệu/báo cáo.pdf')).length, 3000); assert.equal(await bytes('mot', 'bản sao.pdf'), null); assert.ok(await bytes('mot', 'khác cỡ.pdf')); await press('Đóng'); await gone(); assert.doesNotMatch(news(), /LOI (LUONG|CHET)/);
});
