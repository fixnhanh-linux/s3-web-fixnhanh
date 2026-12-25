import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { S3Client, CreateBucketCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { client, startStack, until } from './helpers.js';

/* Mục cài đặt nâng cao trong menu Kho: bấm trong app thật rồi xem kết quả trên máy chủ thử. */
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
const store = async (n) => (await u.ok('GET', '/buckets')).find((b) => b.name === n);

before(async () => {
  if (opt.skip) return;
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe, 'kho'], { stdio: 'ignore' }); st = await startStack({ env: { IMPORT_ALLOW_PRIVATE: '1' } }); st.sql('UPDATE plans SET max_buckets=20');
  u = client(st.url); await u.ok('POST', '/register', { email: 'them@test.local', name: 'T', password: 'matkhau-dai-1' }); b = client(st.url); await b.ok('POST', '/register', { email: 'ban@test.local', name: 'Bạn', password: 'matkhau-dai-1' });
  for (const n of ['chinh', 'nhan-sao']) await u.ok('POST', '/buckets', { name: n }); await b.ok('POST', '/buckets', { name: 'cua-ban' }); await u.upload('chinh', 'index.html', '<h1>Chào</h1>', 'text/html'); await u.upload('chinh', 'anh/a.txt', '1'); await u.upload('chinh', 'anh/=1+1.txt', '2'); await b.upload('cua-ban', 'doc.txt', 'của bạn');
  fs.mkdirSync(run, { recursive: true }); app = spawn(exe, [run, st.url, 'them@test.local', 'matkhau-dai-1'], { stdio: 'ignore' });
});
after(async () => { app?.kill(); await st?.stop(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const shot = async (n) => { if (pic) await say('chup', path.join(pic, n)); };
const is = (f) => until(async () => f(await store('chinh'))).catch(async (e) => { throw new Error(`${f} ${JSON.stringify(await store('chinh'))} hop=${await say('hop')} menu=${(await say('menu')).split('\n').length} ds=${await say('ds')}\n${news()}`); });
/** Đợi app thấy cài đặt mới, vì menu làm theo những gì app đang nhớ. */
const flip = (name, f) => until(async () => { await say('bam', name); return until(async () => f(await store('chinh')), 2000).catch(() => false); });
const ask = (name, re, ...pick) => until(async () => { // app đang bận lưu thì bỏ qua cú bấm, nên bấm lại
  if ((await say('hop')) === 'khong') await say('bam', name, ...pick);
  for (let i = 0; i < 8; i++) { const r = await say('hop'); if (r !== 'khong') return box(re); await new Promise((x) => setTimeout(x, 100)); }
});
const seen = (re) => until(async () => { const r = await ask('Thông tin kho...', /Thông tin kho/); await say('nut', 'Đóng'); await gone(); return re.test(r); });

test('nhãn, công khai theo thư mục, chặn công khai, trang web', opt, async () => {
  await open('chinh'); const m = (await say('menu')).split('\n'); const keys = m.map((x) => x.split(' | ')[1]).filter(Boolean); assert.equal(new Set(keys).size, keys.length, keys.join()); if (pic) await say('anh-menu', path.join(pic, 'menu-moi'));
  await ask('Nhãn của kho...', /Nhãn của kho chinh/); await say('nhap', 'Nhãn', 'khách hàng, 2026,'); await shot('nhan'); await press('Lưu'); await gone(); await is((x) => x.tags.join() === 'khách hàng,2026'); await seen(/khách hàng, 2026/);
  await ask('Công khai theo thư mục...', /anh\//, 'anh/'); await shot('thu-muc'); await press('Lưu'); await gone(); await is((x) => x.publicPaths.join() === 'anh/'); await seen(/Thư mục công khai/);
  await flip('block', (x) => x.noPublic && !x.publicPaths.length); await seen(/Chặn công khai/); await flip('block', (x) => !x.noPublic); await list();
  const w = await ask('Trang web của kho...', /\/w\/chinh\//); await shot('trang-web'); assert.equal(await (await fetch(`${st.url}/w/chinh/`)).text(), '<h1>Chào</h1>'); await press('Mở trang'); await until(() => /MO http.*\/w\/chinh\//.test(news())); await press('Tắt trang web'); await gone(); await is((x) => !x.site && x.public); assert.ok(w);
});

test('khoá kho, tự sao, nhật ký, danh sách file', opt, async () => {
  await open('chinh'); await ask('Tự sao sang kho khác...', /Tự sao kho chinh/); await say('nhap', 'Sao sang', 'nhan-sao'); await press('Lưu'); await gone(); await is((x) => x.mirrorTo === 'nhan-sao'); await seen(/nhan-sao/); await ask('Tự sao sang kho khác...', /Sao ngay/); await press('Sao ngay'); await box(/Đã sao \d+ file/); await shot('tu-sao'); await press('Huỷ'); await gone(); assert.equal(await text('nhan-sao', 'anh/a.txt'), '1');
  await flip('freeze', (x) => x.frozen); await until(async () => (await say('ten-kho')).includes('chinh (khoá)')); await open('chinh'); await say('bam', 'Xoá...', 'index.html'); await new Promise((r) => setTimeout(r, 500)); assert.ok(await bytes('chinh', 'index.html')); await say('xoa', 'index.html'); await until(() => /đang khoá/.test(news())); assert.ok(await bytes('chinh', 'index.html'));
  await flip('freeze', (x) => !x.frozen); await until(async () => !(await say('ten-kho')).includes('khoá')); await list();
  await ask('Nhật ký kho...', /Đổi cài đặt \| chinh: khoá kho/); await shot('nhat-ky'); await press('Lưu thành file Excel'); await until(() => /MO .*nhat-ky-chinh\.csv/.test(news())); await press('Đóng'); await gone();
  await say('bam', 'Lưu danh sách file ra Excel...'); await until(() => /MO .*danh-sach-chinh\.csv/.test(news())); const c = fs.readFileSync(path.join(run, 'chon/danh-sach-chinh.csv'), 'utf8'); assert.ok(c.startsWith('\ufeff"File"')); assert.match(c, /"anh\/=1\+1\.txt","1"/); assert.match(c, /"index\.html","\d+","20[^"]*","http/);
});

test('nối S3 khác: thêm kết nối, sao lưu ra, lấy về', opt, async () => {
  const away = new S3Client({ endpoint: st.s3Url, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: 'testroot', secretAccessKey: 'test-root-password' } }); await away.send(new CreateBucketCommand({ Bucket: 'ben-kia' }));
  await open('chinh'); await ask('Sao lưu ra S3 khác...', /Thêm kết nối S3/); assert.match(news(), /chưa có kết nối S3 nào/); await say('nhap', 'Nhà cung cấp', 'Cloudflare R2'); await shot('them-s3'); await press('Thử và lưu'); await box(/Thay phần trong dấu/); await say('nhap', 'Nhà cung cấp', 'Nơi khác');
  for (const [k, x] of [['Tên gợi nhớ', 'Bên kia'], ['Địa chỉ S3', st.s3Url], ['Bucket bên kia', 'ben-kia'], ['Access key', 'testroot'], ['Secret key', 'sai']]) await say('nhap', k, x); await press('Thử và lưu'); await box(/Khoá truy cập không đúng/); await say('nhap', 'Secret key', 'test-root-password'); await press('Thử và lưu');
  await box(/Sao lưu kho chinh ra nơi khác[^]*chưa sao lưu ra ngoài/); await say('nhap', 'Sao lưu ra', 'Bên kia'); await press('Lưu'); await gone(); await ask('Sao lưu ra S3 khác...', /Chưa sao lưu lần nào|Xong, đã chép/); await press('Sao lưu ngay'); await box(/Xong, đã chép [^]*Lần cuối lúc/); await shot('sao-luu'); await press('Đóng'); await gone();
  assert.equal(await (await away.send(new GetObjectCommand({ Bucket: 'ben-kia', Key: 'chinh/anh/a.txt' }))).Body.transformToString(), '1'); await open('chinh'); await ask('Lấy file từ S3 khác về...', /Lấy file về kho chinh/); await say('nhap', 'Vào thư mục', 've'); await press('Bắt đầu lấy'); await box(/Xong, đã chép 3 file/); await shot('lay-ve'); await press('Đóng'); await gone(); assert.equal(await text('chinh', 've/chinh/anh/a.txt'), '1');
  await ask('Kết nối S3 khác...', /Bên kia \| .*ben-kia\/ \| chinh/); await shot('ket-noi'); await say('dong-chon', 'Bên kia'); await press('Xoá kết nối'); await box(/Chưa có kết nối nào/); await press('Đóng'); await gone();
});

test('chia sẻ kho và nhận kho của người khác', opt, async () => {
  await open('chinh'); await ask('Chia sẻ kho cho người khác...', /Chưa chia sẻ cho ai/); await press('Thêm người...'); await box(/Người nhận phải có tài khoản/); await say('nhap', 'Email', 'la@test.local'); await press('Chia sẻ'); await box(/Chưa có tài khoản nào/);
  await press('Thêm người...'); await box(/Người nhận phải có tài khoản/); await say('nhap', 'Email', 'ban@test.local'); await press('Chia sẻ'); await box(/ban@test\.local \| Bạn \| Chỉ xem \| Chưa nhận/); await shot('nguoi-dung'); await say('dong-chon', 'ban@test.local'); await press('Đổi quyền'); await box(/Xem và sửa/); await say('dong-chon', 'ban@test.local'); await press('Gỡ'); await box(/Chưa chia sẻ cho ai/); await press('Đóng'); await gone();
  await b.ok('POST', '/buckets/cua-ban/members', { email: 'them@test.local' }); await ask('Kho được chia sẻ cho bạn...', /cua-ban \| ban@test\.local \| Chỉ xem \| Đang mời/); await say('dong-chon', 'cua-ban'); await press('Nhận kho'); await box(/Đã nhận/); await shot('duoc-chia-se'); await press('Đóng'); await gone();
  await until(async () => (await say('ten-kho')).includes('cua-ban (dùng chung)')); await open('cua-ban'); assert.ok((await list()).includes('F doc.txt')); await say('ve', path.join(run, 'tai'), 'doc.txt'); await until(() => { try { return fs.readFileSync(path.join(run, 'tai/doc.txt'), 'utf8') === 'của bạn'; } catch { return false; } });
  await say('bam', 'public'); await say('bam', 'Xoá kho...'); assert.equal(await say('hop'), 'khong'); await say('xoa', 'doc.txt'); await until(() => /chỉ cho bạn xem/.test(news()));
  const n = news().split('GAN ').length; await say('o-dia', ''); const g = await until(() => news().split('GAN ').length > n && /GAN (\w+) (\S*) \d+ \w+\s*$/.exec(news()), 30000); assert.equal(g[1], 'True', news()); const X = g[2] + '\\';
  try { assert.equal(fs.readFileSync(X + 'cua-ban\\doc.txt', 'utf8'), 'của bạn'); for (const f of [() => fs.writeFileSync(X + 'cua-ban\\moi.txt', 'x'), () => fs.unlinkSync(X + 'cua-ban\\doc.txt')]) try { f(); } catch { /* tuỳ phần mềm, Windows có thể không báo lỗi */ } await until(() => /BAO Kho cua-ban chỉ cho bạn xem, nên thay đổi với (moi|doc)\.txt chưa được lưu/.test(news())); assert.equal(await text('cua-ban', 'moi.txt'), undefined); assert.ok(await bytes('cua-ban', 'doc.txt')); fs.writeFileSync(X + 'chinh\\tu-o.txt', 'ổ'); await until(async () => (await text('chinh', 'tu-o.txt')) === 'ổ'); }
  finally { await say('o-go'); await until(() => /GO True\s*$/.test(news())); }
  assert.doesNotMatch(news(), /LOI (LUONG|CHET|O DIA)/);
});
