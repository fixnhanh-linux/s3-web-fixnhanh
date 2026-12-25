import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { iconPng } from '../server/icon.js';
import { client, startStack, until } from './helpers.js';

/* Menu của app Windows quản lý kho: bấm từng mục trong app thật rồi xem kết quả trên máy chủ thử. */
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
// app còn bận việc trước thì bỏ qua cú bấm, nên bấm lại tới khi hộp hiện ra
const ask = (name, re, ...pick) => until(async () => {
  if ((await say('hop')) === 'khong') await say('bam', name, ...pick);
  for (let i = 0; i < 8; i++) { if ((await say('hop')) !== 'khong') return box(re); await new Promise((x) => setTimeout(x, 100)); }
});
const store = async (n) => (await u.ok('GET', '/buckets')).find((b) => b.name === n);

before(async () => {
  if (opt.skip) return;
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe, 'kho'], { stdio: 'ignore' }); st = await startStack();
  u = client(st.url); await u.ok('POST', '/register', { email: 'menu@test.local', name: 'M', password: 'matkhau-dai-1' });
  await u.ok('POST', '/buckets', { name: 'mot', versioning: true }); await u.ok('POST', '/buckets', { name: 'hai' });
  await u.upload('mot', 'ghi chú.txt', 'dòng một\ndòng hai'); await u.upload('mot', 'hinh.png', iconPng(256, { main: '#2563c4', mark: '#9bdcff' })); await u.upload('mot', 'hong.png', 'không phải ảnh'); await u.upload('mot', 'cu/a.txt', 'bản 1'); await u.upload('mot', 'cu/a.txt', 'bản 2');
  fs.mkdirSync(run, { recursive: true }); app = spawn(exe, [run, st.url, 'menu@test.local', 'matkhau-dai-1'], { stdio: 'ignore' });
});
after(async () => { app?.kill(); await st?.stop(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

test('menu đủ mục, phím tắt không trùng, xem trước ảnh và chữ', opt, async () => {
  await open('mot'); const m = (await say('menu')).split('\n'); const keys = m.map((x) => x.split(' | ')[1]).filter(Boolean); assert.equal(new Set(keys).size, keys.length, keys.join()); assert.ok(m.length >= 30);
  await say('chon', 'ghi chú.txt'); await until(async () => /dòng một\r?\ndòng hai/.test(await say('xem'))); if (pic) await say('cua', path.join(pic, 'xem-chu'), '1100', '700');
  await say('chon', 'hinh.png'); await until(async () => /^True\|True\|\{Width=256/.test(await say('xem'))); if (pic) await say('cua', path.join(pic, 'xem-anh'), '1100', '700');
  if (pic) await say('anh-menu', path.join(pic, 'menu')); for (const [a, b] of [[1080, 680], [1300, 800], [1000, 640], [1500, 900]]) assert.equal(await say('co', String(a), String(b)), 'gon', `${a}x${b}`);
  await say('chon', 'hong.png'); await until(async () => /Không xem trước được/.test(await say('xem')));
  await say('bam', 'Khung xem trước'); await until(async () => (await say('xem')).startsWith('False')); await say('bam', 'Khung xem trước'); await until(async () => (await say('xem')).startsWith('True'));
});

test('chép, cắt, dán; chép và chuyển cả kho; tải cả kho', opt, async () => {
  await say('chon', 'ghi chú.txt'); await say('phim', 'C, Control'); await say('mo', 'mot', 'cu/'); await list(); await say('phim', 'V, Control'); await until(async () => (await text('mot', 'cu/ghi chú.txt')) === 'dòng một\ndòng hai'); assert.ok(await bytes('mot', 'ghi chú.txt'));
  await list(); await say('bam', 'Cắt', 'cu/ghi chú.txt'); await open('hai'); await say('bam', 'Dán'); await until(async () => (await text('hai', 'ghi chú.txt')) && !(await bytes('mot', 'cu/ghi chú.txt')));
  await open('hai'); await ask('Chép tất cả file sang kho khác...', /Chép mọi file trong hai/); await press('Chép'); await gone(); await until(() => /Nơi đến đã có ghi chú\.txt/.test(news()));
  await u.ok('POST', '/buckets', { name: 'kho-ba' }); await say('phim', 'F5'); await until(async () => { await ask('Chép tất cả file sang kho khác...', /Chép mọi file/); await say('nhap', 'Sang kho', 'kho-ba'); await press('Chép'); await gone(); return bytes('kho-ba', 'ghi chú.txt'); });
  await open('mot'); await say('bam', 'Tải tất cả file về máy...'); await until(() => { try { return fs.readFileSync(path.join(run, 'chon/mot/cu/a.txt'), 'utf8') === 'bản 2' && fs.existsSync(path.join(run, 'chon/mot/hinh.png')); } catch { return false; } });
  await open('kho-ba'); await ask('Chuyển tất cả file sang kho khác...', /Chuyển mọi file trong kho-ba/); await say('nhap', 'Sang kho', 'mot'); await press('Chuyển'); await gone(); await until(() => news().split('Nơi đến đã có ghi chú.txt').length > 2); assert.ok(await bytes('kho-ba', 'ghi chú.txt'));
  await until(async () => { await open('kho-ba'); await say('chon', 'ghi chú.txt'); return (await say('ds')).includes('Đã chọn 1'); }); await u.ok('POST', '/buckets/mot/delete', { keys: ['ghi chú.txt'] }); await ask('Chuyển tất cả file sang kho khác...', /Chuyển mọi file/); await say('nhap', 'Sang kho', 'mot'); await press('Chuyển'); await gone(); await until(async () => (await bytes('mot', 'ghi chú.txt')) && !(await bytes('kho-ba', 'ghi chú.txt')));
});

test('cài đặt kho: công khai, bản cũ, tự xoá, thông tin, xoá kho', opt, async () => {
  await open('kho-ba'); await say('bam', 'public'); await until(async () => (await store('kho-ba')).public); assert.match(news(), /Ai có địa chỉ file cũng xem/); await until(async () => (await say('menu')).length && (await list()));
  await until(async () => { await say('bam', 'keeps'); return until(async () => (await store('kho-ba')).versioning, 3000).catch(() => false); }); // app còn đang lưu việc trước thì bỏ qua cú bấm
  await list(); await say('bam', 'Tự xoá file cũ...'); await box(/Tự xoá trong kho kho-ba/); await say('nhap', 'Xoá file sau', '30'); await say('nhap', 'Xoá bản cũ sau', '7'); if (pic) await say('chup', path.join(pic, 'tu-xoa')); await press('Lưu'); await gone(); await until(async () => { const b = await store('kho-ba'); return b.expireDays === 30 && b.noncurrentDays === 7; });
  await until(async () => { await say('bam', 'Thông tin kho...'); const r = await box(/Thông tin kho/); await say('nut', 'Đóng'); await gone(); return /Sau 30 ngày/.test(r) && /Công khai/.test(r); });
  await say('bam', 'Xoá kho...'); await box(/Xoá vĩnh viễn/); assert.equal(await say('nut', 'Xoá kho'), 'tat'); await say('nhap', 'Gõ lại tên kho', 'hai'); assert.equal(await say('nut', 'Xoá kho'), 'tat'); await say('nhap', 'Gõ lại tên kho', 'kho-ba'); await press('Xoá kho'); await gone(); await until(async () => !(await store('kho-ba'))); assert.ok(await store('hai'));
});

test('thùng rác và bản cũ', opt, async () => {
  await open('mot', 'cu/'); await say('bam', 'Bản cũ của file...', 'cu/a.txt'); await box(/Bản cũ của a\.txt[^]*Đang dùng/); await say('dong-chon', '#1'); if (pic) await say('chup', path.join(pic, 'ban-cu')); await press('Tải bản này về'); await box(/Đã lưu/);
  const f = fs.readdirSync(path.join(run, 've')).find((n) => n.startsWith('a ')); assert.equal(fs.readFileSync(path.join(run, 've', f), 'utf8'), 'bản 1'); await press('Lấy lại bản này'); await until(async () => (await text('mot', 'cu/a.txt')) === 'bản 1'); await box(/- [^]*- [^]*- /); await press('Đóng'); await gone();
  await open('mot'); await say('xoa', 'hong.png', 'hinh.png'); await until(async () => !(await bytes('mot', 'hong.png'))); assert.match(news(), /menu Kho, mục Thùng rác/);
  await until(async () => !(await list()).includes('F hinh.png')); await say('bam', 'Thùng rác...'); await box(/hinh\.png/); if (pic) await say('chup', path.join(pic, 'thung-rac')); assert.equal(await say('nut', 'Lấy lại'), 'tat'); await say('dong-chon', 'hinh.png'); await press('Lấy lại'); await until(() => bytes('mot', 'hinh.png'));
  await box(/hong\.png/); await say('dong-chon', 'hong.png'); await press('Xoá hẳn'); await box(/Thùng rác trống|- (?!hong)/); assert.ok(!(await u.ok('GET', '/buckets/mot/trash')).some((x) => x.key === 'hong.png')); assert.ok(await bytes('mot', 'hinh.png')); await press('Đóng'); await gone();
});

test('link chia sẻ, link trực tiếp, thông tin file, nhập từ web', opt, async () => {
  await open('mot'); await until(async () => (await list()).includes('F hinh.png')); await say('bam', 'Lấy link chia sẻ...', 'hinh.png'); await box(/Lấy link/); await press('Tạo và chép link'); await until(async () => (await u.ok('GET', '/shares')).length === 1); await press('Đóng'); await gone();
  await say('bam', 'Link đã tạo...'); await box(/- hinh\.png \| mot/); await say('dong-chon', 'hinh.png'); if (pic) await say('chup', path.join(pic, 'link')); await press('Chép link'); await until(() => /CHEP http.*\/s\//.test(news())); await press('Mã QR'); await box(/Quét bằng camera/); await press('Đóng'); await box(/hinh\.png \|/); await press('Gỡ link'); await box(/Chưa có link nào/); assert.equal((await u.ok('GET', '/shares')).length, 0); await press('Đóng'); await gone();
  await say('bam', 'Tạo link tải trực tiếp...', 'hinh.png', 'ghi chú.txt'); await box(/2 file/); await press('Tạo và chép link'); const r = await box(/X-Amz/); const urls = r.match(/https?:\/\/\S+/g); assert.equal(urls.length, 2); for (const x of urls) assert.equal((await fetch(x)).status, 200); await press('Đóng'); await gone();
  await say('phim', 'Enter, Alt'); await new Promise((r) => setTimeout(r, 300)); assert.equal(await say('hop'), 'khong'); await say('bam', 'Thông tin file...', 'hinh.png'); await box(/mot\/hinh\.png/); if (pic) await say('chup', path.join(pic, 'thong-tin')); await press('Đóng'); await gone();
  await say('bam', 'Nhập file từ đường dẫn web...'); await box(/Nhập file/); await say('nhap', 'Đường dẫn', 'abc'); await press('Nhập'); await until(() => /Đường dẫn phải bắt đầu/.test(news())); await say('nhap', 'Đường dẫn', 'http://127.0.0.1:1/x.txt'); await press('Nhập'); await gone(); await until(() => /Không nhập được|không được phép|Không tải được|nội bộ/i.test(news()));
});

test('mở để sửa: bấm lưu là lên kho, hỏi khi nơi khác đã sửa, không mở file chạy được', opt, async () => {
  await u.upload('mot', 'cai.bat', 'x'); await u.upload('mot', 'thu.txt', 'gốc'); await say('mo', 'mot', ''); await say('phim', 'F5'); await until(async () => (await list()).includes('F thu.txt'));
  await say('bam', 'Mở để sửa', 'cai.bat'); await until(() => /có thể tự chạy/.test(news())); assert.ok(!/MO .*cai\.bat/.test(news()));
  await say('bam', 'Mở để sửa', 'thu.txt'); const f = (await until(() => /^MO (.*thu\.txt)$/m.exec(news())))[1]; const dir = path.dirname(f); assert.equal(fs.readFileSync(f, 'utf8'), 'gốc');
  try {
    fs.writeFileSync(f, 'sửa một'); await until(async () => (await text('mot', 'thu.txt')) === 'sửa một', 15000);
    fs.writeFileSync(f + '.tmp', 'sửa hai'); fs.rmSync(f); fs.renameSync(f + '.tmp', f); await until(async () => (await text('mot', 'thu.txt')) === 'sửa hai', 15000); assert.doesNotMatch(news(), /vừa bị người khác/);
    // lưu tiếp ngay khi bản trước vừa tới kho: đó vẫn là bản của mình, không được hỏi
    for (let i = 0; i < 5; i++) { fs.writeFileSync(f, `dồn ${i}`); const end = Date.now() + 12000; while ((await text('mot', 'thu.txt')) !== `dồn ${i}`) assert.ok(Date.now() < end, `dồn ${i} ${news().slice(-300)}`); }
    assert.doesNotMatch(news(), /vừa bị người khác/); await new Promise((r) => setTimeout(r, 2500));
    await u.upload('mot', 'thu.txt', 'người khác sửa'); await say('tra-loi', 'khong'); fs.writeFileSync(f, 'sửa ba'); await until(async () => (await text('mot', 'thu (bản của tôi).txt')) === 'sửa ba', 15000); assert.match(news(), /vừa bị người khác/); assert.equal(await text('mot', 'thu.txt'), 'người khác sửa');
    await say('tra-loi', 'co'); await new Promise((r) => setTimeout(r, 1500)); await say('thoat').catch(() => {}); await until(() => app.exitCode !== null, 8000); assert.match(news(), /mở 1 file để sửa/); assert.ok(!fs.existsSync(dir)); assert.doesNotMatch(news(), /LOI (LUONG|CHET)/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
