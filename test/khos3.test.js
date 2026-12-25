import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { S3Client, CreateBucketCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, ListMultipartUploadsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { client, startStack, until } from './helpers.js';

/* Đăng nhập bằng địa chỉ S3 và Access key: app nói chuyện thẳng với kho S3, không qua trang web. */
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

let root, key, ro, one;
const start = async (web) => { fs.rmSync(path.join(run, 'tra-loi.txt'), { force: true }); app = spawn(exe, [run, web, 's3@test.local', 'matkhau-dai-1'], { stdio: 'ignore' }); };
before(async () => {
  if (opt.skip) return;
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe, 'kho'], { stdio: 'ignore' }); st = await startStack();
  st.sql('UPDATE plans SET max_keys=20');
  u = client(st.url); await u.ok('POST', '/register', { email: 's3@test.local', name: 'S', password: 'matkhau-dai-1' }); for (const n of ['kho-mot', 'kho-hai']) await u.ok('POST', '/buckets', { name: n });
  key = await u.ok('POST', '/keys', { name: 'app', perm: 'rw' }); ro = await u.ok('POST', '/keys', { name: 'xem', perm: 'ro', buckets: ['kho-hai'] }); await u.upload('kho-hai', 'có sẵn.txt', 'chào');
  root = new S3Client({ endpoint: st.s3Url, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: 'testroot', secretAccessKey: 'test-root-password' } });
  fs.mkdirSync(run, { recursive: true }); await start(st.url);
});
after(async () => { if (app?.exitCode === null) await quit().catch(() => app.kill()); // thoát hẳn để app tự gỡ ổ đĩa
  await st?.stop(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const shot = async (n) => { if (pic) await say('chup', path.join(pic, n)); };
const ask = (name, re, ...pick) => until(async () => { // app đang bận lưu thì bỏ qua cú bấm, nên bấm lại
  if ((await say('hop')) === 'khong') await say('bam', name, ...pick);
  for (let i = 0; i < 8; i++) { const r = await say('hop'); if (r !== 'khong') return box(re); await new Promise((x) => setTimeout(x, 100)); }
});

const names = async (Bucket, Prefix) => ((await root.send(new ListObjectsV2Command({ Bucket, Prefix }))).Contents || []).map((o) => o.Key);
const read = async (Bucket, Key) => { try { return Buffer.from(await (await root.send(new GetObjectCommand({ Bucket, Key }))).Body.transformToByteArray()); } catch (e) { if (e.name === 'NoSuchKey') return null; throw e; } };
const jobs = () => until(async () => { const l = (await say('viec')).split('\n|')[0].split('\n').filter(Boolean); assert.ok(!l.some((x) => x.startsWith('Fail')), l.join()); return l.every((x) => x.startsWith('Done')); }, 40000);
const fill = async (o) => { for (const [k, v] of Object.entries(o)) await say('nhap', k, v); };
const wait = (Bucket, f) => until(async () => f(await names(Bucket))).catch(async (e) => { throw new Error(`${e.message} ${await names(Bucket)} hop=${await say('hop')}\n${news()}`); });
const quit = async () => { await say('thoat').catch((e) => { if (app.exitCode === null) throw e; }); await until(() => app.exitCode !== null); };
const odd = "lạ a+b %20 #?&='()*!~;,@$ đ.txt";

test('đăng nhập bằng khoá: báo đúng chỗ sai, chỉ thấy kho của khoá', opt, async () => {
  await until(async () => (await say('ten-kho')).includes('kho-mot')); await say('ra'); await until(async () => (await say('cua')).startsWith('True')); if (pic) await say('cua', path.join(pic, 's3-cua'), '1333', '832'); await until(async () => { if ((await say('hop')) !== 'khong') return true; await say('bam-dang-nhap'); return false; });
  await press('Khoá S3'); await box(/Secret key/); await shot('s3-dn'); assert.equal(await say('sach', 'abc.r2.cloudflarestorage.com/anh'), 'https://abc.r2.cloudflarestorage.com|anh'); assert.equal(await say('sach', 'https://anh.s3.ap-southeast-1.amazonaws.com/'), 'https://s3.ap-southeast-1.amazonaws.com|anh'); assert.equal(await say('sach', 'localhost:9000'), 'http://localhost:9000|'); assert.equal(await say('sach', 'https://x.supabase.co/storage/v1/s3'), 'https://x.supabase.co/storage/v1/s3|'); assert.equal(await say('sach', 'ftp://x'), '|');
  await fill({ 'Địa chỉ S3': st.s3Url, 'Access key': key.accessKey, 'Secret key': 'sai' }); await press('Đăng nhập'); await box(/Secret key không đúng/); await say('nhap', 'Access key', 'KHONGCO'); await press('Đăng nhập'); await box(/Access key không đúng/); await say('nhap', 'Địa chỉ S3', st.url); await press('Đăng nhập'); await box(/không phải kho S3/);
  await fill({ 'Địa chỉ S3': st.s3Url, 'Access key': key.accessKey, 'Secret key': key.secretKey, 'Tên kho (không bắt buộc)': 'khong-co-kho' }); await press('Đăng nhập'); await box(/Không có kho tên|không có quyền xem kho/); await say('nhap', 'Tên kho (không bắt buộc)', ''); await press('Đăng nhập'); await gone(); await until(async () => (await say('ten-kho')) === 'kho-hai\nkho-mot');
  const cfg = fs.readFileSync(path.join(run, 'cfg', 'cau-hinh.json'), 'utf8').replace(/^\ufeff/, ''); assert.ok(!cfg.includes(key.secretKey)); assert.equal(JSON.parse(cfg).Session, 's3');
  const m = await say('menu-hien'); assert.match(m, /Thùng rác/); assert.match(m, /Gắn thành ổ đĩa/); assert.doesNotMatch(m, /Công khai kho|Nhật ký|Link đã tạo|Mở trang web|--\n(--|==)|^--/);
});

test('mở lại app khi trang web đã tắt: gửi, tải, thư mục, tên lạ, file lớn', opt, async () => {
  await quit(); await start('http://127.0.0.1:9'); await until(async () => (await say('ten-kho').catch(() => '')) === 'kho-hai\nkho-mot', 30000); await say('nho');
  const dir = path.join(base, 'may'); fs.mkdirSync(path.join(dir, 'bộ', 'nhánh'), { recursive: true }); fs.writeFileSync(path.join(dir, 'bộ', 'a.txt'), 'một'); fs.writeFileSync(path.join(dir, 'bộ', 'nhánh', 'b.txt'), 'hai'); const big = Buffer.alloc(13 << 20, 'abcdefg1'); fs.writeFileSync(path.join(dir, 'lớn.bin'), big); fs.writeFileSync(path.join(dir, 'rỗng.txt'), '');
  await open('kho-mot'); await say('len', 'kho-mot', '', path.join(dir, 'bộ'), path.join(dir, 'lớn.bin'), path.join(dir, 'rỗng.txt')); await until(async () => (await say('viec')).split('\n').length >= 5); await jobs(); assert.deepEqual((await names('kho-mot')).sort(), ['bộ/a.txt', 'bộ/nhánh/b.txt', 'lớn.bin', 'rỗng.txt'].sort()); assert.ok((await read('kho-mot', 'lớn.bin')).equals(big)); assert.match((await root.send(new HeadObjectCommand({ Bucket: 'kho-mot', Key: 'lớn.bin' }))).ETag, /-3"$/); assert.equal((await root.send(new ListMultipartUploadsCommand({ Bucket: 'kho-mot' }))).Uploads, undefined);
  await root.send(new PutObjectCommand({ Bucket: 'kho-mot', Key: odd, Body: 'tên lạ' })); await say('phim', 'F5'); await until(async () => (await list()).includes(`F ${odd}`)); const ve = path.join(base, 've'); await say('ve', ve, odd, 'lớn.bin', 'bộ/'); await until(() => fs.existsSync(path.join(ve, 'bộ', 'nhánh', 'b.txt')) && fs.existsSync(path.join(ve, 'lớn.bin'))); await jobs(); assert.ok(fs.readFileSync(path.join(ve, 'lớn.bin')).equals(big)); assert.equal(fs.readFileSync(path.join(ve, fs.readdirSync(ve).find((x) => x.startsWith('lạ'))), 'utf8'), 'tên lạ');
  await say('bam', 'Tạo link tải trực tiếp...', odd); await box(/Link tải trực tiếp/); await press('Tạo và chép link'); await box(/Đã chép/); const url = news().match(/CHEP (http\S+)/)[1]; assert.equal(await (await fetch(url)).text(), 'tên lạ'); assert.equal((await fetch(url.replace(/.$/, (c) => (c === '0' ? '1' : '0')))).status, 403); await press('Đóng'); await gone(); await say('phim', 'F5'); if (pic) await say('anh', path.join(pic, 's3-kho'), '1500', '900', odd);
});

test('đổi tên, chép, chuyển, xoá, tìm, ghim, dung lượng', opt, async () => {
  await open('kho-mot'); await ask('Đổi tên...', /Đổi tên/, 'lớn.bin'); await say('nhap', 'Tên mới', 'to hơn + mới.bin'); await press('Đổi tên'); await gone(); await wait('kho-mot', (k) => k.includes('to hơn + mới.bin') && !k.includes('lớn.bin')); assert.equal((await read('kho-mot', 'to hơn + mới.bin')).length, 13 << 20); // chép từng phần
  await until(async () => (await list()).includes('D bộ/')); await ask('Đổi tên...', /Đổi tên/, 'bộ/'); await say('nhap', 'Tên mới', 'rỗng.txt'); await press('Đổi tên'); await gone(); await until(() => /Đã có file tên rỗng\.txt/.test(news())); assert.ok((await names('kho-mot')).includes('bộ/nhánh/b.txt')); // trùng tên với một file thì từ chối, không giấu mất file bên trong
  await until(async () => (await list()).includes('D bộ/')); await ask('Đổi tên...', /Đổi tên/, 'bộ/'); await say('nhap', 'Tên mới', 'mới'); await press('Đổi tên'); await gone(); await wait('kho-mot', (k) => k.includes('mới/nhánh/b.txt') && !k.some((x) => x.startsWith('bộ/')));
  await until(async () => (await list()).includes('D mới/')); await say('chuyen', 'kho-hai', '', 'mới/', odd); await wait('kho-hai', (k) => k.includes('mới/a.txt') && k.includes(odd)); await wait('kho-mot', (k) => k.length === 2); assert.equal((await read('kho-hai', odd)).toString(), 'tên lạ');
  await open('kho-hai'); await until(async () => { await say('bam', 'Ghim vào cột trái', 'mới/'); return until(async () => (await say('ghim')) === 'kho-hai/mới/', 1500).catch(() => false); }); await ask('Dung lượng và file trùng...', /có sẵn\.txt \|/); await press('Đóng'); await gone();
  await until(async () => (await list()).includes(`F ${odd}`)); await say('xoa', odd, 'mới/'); await wait('kho-hai', (k) => k.length === 1 && k[0] === 'có sẵn.txt'); await until(async () => (await say('ghim')).trim() === '');
});

test('giữ bản cũ, thùng rác, xoá kho còn file thì từ chối', opt, async () => {
  await quit(); const f = path.join(run, 'cfg', 'cau-hinh.json'), c = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\ufeff/, '')); c.Session = ''; fs.writeFileSync(f, JSON.stringify(c)); await start(st.url); await until(async () => (await say('ten-kho').catch(() => '')).includes('kho-mot'), 30000); await say('ra'); await until(async () => (await say('cua')).startsWith('True')); await until(async () => { if ((await say('hop')) !== 'khong') return true; await say('bam-dang-nhap'); return false; }); // mở lại vẫn nhớ kiểu đăng nhập trước
  await box(/Access key/); await fill({ 'Địa chỉ S3': st.s3Url, 'Access key': 'testroot', 'Secret key': 'test-root-password' }); await press('Đăng nhập'); await gone(); await until(async () => (await say('ten-kho')).includes('kho-mot')); await until(async () => { if ((await say('hop')) === 'khong') await say('bam', 'Tạo kho...'); return /Tạo kho/.test(await say('hop')); }); await say('nhap', 'Tên kho', 'kho-moi'); await press('Tạo kho'); await gone(); await until(async () => (await say('ten-kho')).includes('kho-moi'));
  for (const t of ['bản 1', 'bản 2']) await root.send(new PutObjectCommand({ Bucket: 'kho-moi', Key: 'x.txt', Body: t })); await open('kho-moi'); await until(async () => { await say('phim', 'F5'); return (await list()).includes('F x.txt'); }); await ask('Bản cũ của file...', /Đang dùng/, 'x.txt'); assert.equal(await say('dong-chon', '#1'), '1'); await press('Lấy lại bản này'); await until(async () => (await read('kho-moi', 'x.txt')).toString() === 'bản 1'); await press('Đóng'); await gone();
  await say('xoa', 'x.txt'); assert.ok(await until(async () => (await read('kho-moi', 'x.txt')) === null)); assert.match(news(), /Có thể lấy lại ở menu Kho/); await ask('Thùng rác...', /x\.txt/); assert.equal(await say('dong-chon', 'x.txt'), '1'); await press('Lấy lại'); await until(async () => (await read('kho-moi', 'x.txt'))?.toString() === 'bản 1'); await box(/Thùng rác trống/); await press('Đóng'); await gone();
  await ask('Xoá kho...', /Chỉ xoá được kho đang trống/); await say('nhap', 'Gõ lại tên kho', 'kho-moi'); await press('Xoá kho'); await until(() => /Kho còn file hoặc bản cũ/.test(news())); assert.equal((await read('kho-moi', 'x.txt')).toString(), 'bản 1');
});

test('gắn ổ đĩa bằng khoá; khoá chỉ xem và khoá bị xoá thì báo rõ', opt, async () => {
  await say('o-dia', 'kho-hai'); const m = await until(() => news().match(/GAN True (\w:) (\d+) (\w+)/)); const dav = (method, p, body) => fetch(`http://localhost:${m[2]}/${m[3]}/kho-hai/${p}`, { method, body }); assert.equal(await (await dav('GET', encodeURIComponent('có sẵn.txt'))).text(), 'chào'); assert.ok((await dav('PUT', 'o.txt', 'từ ổ đĩa')).ok); await until(async () => (await read('kho-hai', 'o.txt'))?.toString() === 'từ ổ đĩa'); await say('o-go'); await until(() => /GO True/.test(news()));
  await say('ra'); await until(async () => (await say('cua')).startsWith('True')); await say('bam-dang-nhap'); await box(/Access key/); await fill({ 'Access key': ro.accessKey, 'Secret key': ro.secretKey }); await press('Đăng nhập'); await gone(); await until(async () => (await say('ten-kho')) === 'kho-hai'); await open('kho-hai'); await until(async () => (await list()).includes('F o.txt')); await say('xoa', 'o.txt'); await until(() => /không có quyền làm việc đó/.test(news())); assert.ok(await read('kho-hai', 'o.txt'));
  await u.ok('DELETE', `/keys/${ro.accessKey}`); await until(async () => { await say('phim', 'F5'); return /Access key/.test(await say('hop')); }); assert.equal(JSON.parse(fs.readFileSync(path.join(run, 'cfg', 'cau-hinh.json'), 'utf8').replace(/^\ufeff/, '')).S3Secret, ''); assert.doesNotMatch(news(), /LOI (LUONG|CHET)/);
});

test('kho nằm ở vùng khác: tự dò đúng vùng rồi mới gửi', opt, async () => {
  const seen = [], far = http.createServer((q, s) => { // nơi lưu trữ giả, chỉ nhận chữ ký của ap-southeast-1
    const reg = /Credential=[^/]+\/\d+\/([^/]+)\//.exec(q.headers.authorization)?.[1]; seen.push(reg); s.setHeader('content-type', 'application/xml');
    if (reg !== 'ap-southeast-1') { s.statusCode = 400; return s.end('<?xml version="1.0"?><Error><Code>AuthorizationHeaderMalformed</Code><Message>sai vùng</Message><Region>ap-southeast-1</Region></Error>'); }
    if (q.url.includes('versioning')) return s.end('<VersioningConfiguration/>'); s.end('<?xml version="1.0"?><ListBucketResult><EncodingType>url</EncodingType><IsTruncated>false</IsTruncated><Contents><Key>%E1%BA%A3nh+1.txt</Key><Size>3</Size><LastModified>2026-01-02T03:04:05.000Z</LastModified><ETag>"ab"</ETag></Contents></ListBucketResult>');
  }); await new Promise((ok) => far.listen(0, '127.0.0.1', ok));
  try { await box(/Access key/); await fill({ 'Địa chỉ S3': `http://127.0.0.1:${far.address().port}/kho-xa`, 'Access key': 'AK', 'Secret key': 'SK' }); await press('Đăng nhập'); await gone(); await until(async () => (await say('ten-kho')) === 'kho-xa'); await open('kho-xa'); await until(async () => (await list()).includes('F ảnh 1.txt')); assert.equal(seen[0], 'us-east-1'); assert.ok(seen.includes('ap-southeast-1')); await quit(); } finally { far.closeAllConnections(); far.close(); }
});

test('mở app khi chưa đăng nhập rồi mới đăng nhập: các khung không đè lên nhau', opt, async () => {
  if (app.exitCode === null) { await say('ten-kho'); await quit(); }
  const f = path.join(run, 'cfg', 'cau-hinh.json'), c = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\ufeff/, '')); Object.assign(c, { Session: '', S3Last: true, S3Bucket: '' }); fs.writeFileSync(f, JSON.stringify(c)); fs.rmSync(path.join(run, 'tra-loi.txt'), { force: true });
  app = spawn(exe, [run, st.url, 's3@test.local', 'matkhau-dai-1', 'ngoai'], { stdio: 'ignore' }); await until(async () => /Access key/.test(await say('hop').catch(() => ''))); await fill({ 'Địa chỉ S3': st.s3Url, 'Access key': key.accessKey, 'Secret key': key.secretKey }); await press('Đăng nhập'); await gone(); await until(async () => (await say('ten-kho')).includes('kho-mot'));
  const first = await say('xep'); if (pic) await say('anh', path.join(pic, 'xep'), '1500', '900'); assert.equal(first, 'dung'); // rồi ra vào thêm vài lần
  for (let i = 0; i < 2; i++) { await say('ra'); await until(async () => (await say('cua')).startsWith('True')); await say('bam-dang-nhap'); await box(/Access key/); await say('nhap', 'Secret key', key.secretKey); await press('Đăng nhập'); await gone(); await until(async () => (await say('ten-kho')).includes('kho-mot')); assert.equal(await say('xep'), 'dung'); }
});

test('nhớ nhiều khoá, chuyển qua lại, khoá hỏng thì ở lại, quên khoá', opt, async () => {
  const cfg = () => JSON.parse(fs.readFileSync(path.join(run, 'cfg', 'cau-hinh.json'), 'utf8').replace(/^\ufeff/, '')); if ((await say('cua')).startsWith('True')) throw new Error('Chưa đăng nhập'); const at = (n) => until(async () => (await say('ten-kho')) === n);
  const hai = await u.ok('POST', '/keys', { name: 'hai', perm: 'rw', buckets: ['kho-hai'] }), mot = await u.ok('POST', '/keys', { name: 'mot', perm: 'rw', buckets: ['kho-mot'] }), add = async (k) => { await say('rang', 'Thêm khoá S3'); const r = await box(/Mở kho khác bằng khoá S3/); assert.doesNotMatch(r, /Tài khoản/); await fill({ 'Địa chỉ S3': st.s3Url, 'Access key': k.accessKey, 'Secret key': k.secretKey, 'Nhớ khoá này trên máy': 'co' }); if (pic) await shot('s3-them'); await press('Đăng nhập'); await gone(); };
  await add(hai); await at('kho-hai'); await add(mot); await at('kho-mot'); assert.equal(cfg().S3Saved.length, 2); assert.ok(!JSON.stringify(cfg()).includes(hai.secretKey)); const name = `Chuyển sang localhost, khoá ${hai.accessKey.slice(0, 4)}...${hai.accessKey.slice(-4)}`; assert.ok((await say('rang')).includes(name)); assert.match(await say('rang'), /Đang mở localhost/);
  await say('rang', name); await at('kho-hai'); assert.equal(await say('xep'), 'dung'); const f = path.join(base, 'dung-kho.txt'); fs.writeFileSync(f, 'đúng kho'); await open('kho-hai'); await say('len', 'kho-hai', '', f); await until(async () => (await read('kho-hai', 'dung-kho.txt'))?.toString() === 'đúng kho'); await jobs();
  await u.ok('DELETE', `/keys/${mot.accessKey}`); await say('rang', 'Chuyển sang'); await until(() => /Access key không đúng hoặc đã bị xoá/.test(news())); assert.equal(await say('ten-kho'), 'kho-hai'); assert.equal((await list()).includes('F dung-kho.txt'), true); // khoá kia hỏng thì vẫn ở kho đang mở
  await say('ra'); await until(async () => (await say('cua')).startsWith('True')); assert.equal(cfg().S3Secret, ''); assert.equal(cfg().S3Saved.length, 2); await say('bam-dang-nhap'); await box(/Khoá đã lưu/); await shot('s3-luu'); const pick = `localhost, khoá ${mot.accessKey.slice(0, 4)}...${mot.accessKey.slice(-4)}`; await say('nhap', 'Khoá đã lưu', pick); await press('Quên khoá này'); await until(() => cfg().S3Saved.length === 1); await say('nhap', 'Khoá đã lưu', name.slice('Chuyển sang '.length)); await press('Đăng nhập'); await gone(); await at('kho-hai');
  await say('ra'); await until(async () => (await say('cua')).startsWith('True')); await say('bam-dang-nhap'); await box(/Khoá đã lưu/); await say('nhap', 'Nhớ khoá này trên máy', 'khong'); await press('Đăng nhập'); await gone(); await at('kho-hai'); assert.equal(cfg().S3Saved.length, 0); assert.doesNotMatch(news(), /LOI (LUONG|CHET)/);
});
