import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { iconPng } from '../server/icon.js';
import { client, startStack, until } from './helpers.js';

/* Hàng thẻ dưới danh sách file: quyền, headers, thẻ, thông tin, xem trước, bản cũ, nhật ký. */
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

const tab = (...a) => say('the', ...a), see = (re) => until(async () => { const r = await tab(); return re.test(r) && !r.includes('Đang mở...') && r; }).catch(async (e) => { throw new Error(`${e.message} chờ ${re}, đang là: ${await tab()}\n${news()}`); });
const act = (...a) => until(async () => (await say('the-nut', ...a)) !== 'tat').catch(async (e) => { throw new Error(`${e.message} nút ${a}, đang là: ${await tab()}\n${news()}`); });
const fill = async (o) => { for (const [k, v] of Object.entries(o)) await say('nhap', k, v); };
const heads = (b, key) => u.ok('GET', `/buckets/${b}/headers?key=${encodeURIComponent(key)}`), tags = (b, key) => u.ok('GET', `/buckets/${b}/tags?key=${encodeURIComponent(key)}`);
const shot = async (n) => { if (pic) await say('cua', path.join(pic, n), '1100', '720'); };
const F = 'báo cáo a+b %.txt';
let proxy;

before(async () => {
  if (opt.skip) return;
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe, 'kho'], { stdio: 'ignore' }); st = await startStack(); st.sql('UPDATE plans SET max_keys=20');
  u = client(st.url); await u.ok('POST', '/register', { email: 'the@test.local', name: 'T', password: 'matkhau-dai-1' });
  await u.ok('POST', '/buckets', { name: 'mot', versioning: true }); await u.ok('POST', '/buckets', { name: 'hai' });
  await u.upload('mot', F, 'bản 1'); await u.upload('mot', F, 'bản hai'); await u.upload('mot', 'hinh.png', iconPng(256, { main: '#2563c4', mark: '#9bdcff' })); await u.upload('mot', 'tm/x.txt', 'x'); await u.upload('hai', 'b.txt', 'b');
  fs.mkdirSync(run, { recursive: true }); app = spawn(exe, [run, st.url, 'the@test.local', 'matkhau-dai-1'], { stdio: 'ignore' });
});
after(async () => { app?.kill(); proxy?.close(); await st?.stop(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

test('máy chủ: headers và thẻ của file, chặn giá trị sai, đúng quyền', opt, async () => {
  const post = (what, b) => u('POST', `/buckets/hai/${what}`, { key: 'b.txt', ...b }); await u.ok('POST', '/buckets/hai/tags', { key: 'b.txt', tags: [{ key: 'khach', value: 'Minh Anh' }] });
  const h = await heads('hai', 'b.txt'); await u.ok('POST', '/buckets/hai/headers', { key: 'b.txt', etag: h.etag, headers: { 'content-type': 'text/plain', 'cache-control': 'max-age=60' }, meta: { ma: 'A1' } });
  const n = await heads('hai', 'b.txt'); assert.deepEqual(n.headers, { 'content-type': 'text/plain', 'cache-control': 'max-age=60' }); assert.deepEqual(n.meta, { ma: 'A1' }); assert.equal(await text('hai', 'b.txt'), 'b'); assert.deepEqual(await tags('hai', 'b.txt'), [{ key: 'khach', value: 'Minh Anh' }]); // chép đè không làm mất thẻ và nội dung
  for (const [w, b, code] of [['tags', { tags: [{ key: 'khách', value: '' }] }, 400], ['headers', { headers: { host: 'x' } }, 400], ['headers', { headers: { 'cache-control': 'có dấu' } }, 400], ['headers', { headers: { 'cache-control': 'a\r\nx: y' } }, 400], ['headers', { headers: {}, meta: { 'a b': 'x' } }, 400], ['headers', { headers: {}, etag: 'cu' }, 409], ['tags', { tags: [{ key: 'a', value: '<b>' }] }, 400], ['tags', { tags: [{ key: 'a', value: '1' }, { key: 'a', value: '2' }] }, 400], ['tags', { tags: Array.from({ length: 11 }, (_, i) => ({ key: `k${i}`, value: '' })) }, 400]]) assert.equal((await post(w, b)).status, code, JSON.stringify([w, b]));
  assert.equal((await u('GET', '/buckets/hai/headers?key=khong-co')).status, 404);
  const g = client(st.url); await g.ok('POST', '/register', { email: 'khach@test.local', name: 'K', password: 'matkhau-dai-1' }); assert.ok([403, 404].includes((await g('GET', '/buckets/hai/tags?key=b.txt')).status)); await u.ok('POST', '/buckets/hai/members', { email: 'khach@test.local', canWrite: false }); await g.ok('POST', '/shared/hai');
  assert.equal((await g('GET', '/buckets/hai/tags?key=b.txt')).status, 200); assert.equal((await g('POST', '/buckets/hai/tags', { key: 'b.txt', tags: [] })).status, 403); assert.equal((await g('POST', '/buckets/hai/headers', { key: 'b.txt', headers: {} })).status, 403);
  await u.ok('PATCH', '/buckets/hai', { frozen: true }); assert.ok((await post('tags', { tags: [] })).status >= 400); assert.ok((await post('headers', { headers: {} })).status >= 400); await u.ok('PATCH', '/buckets/hai', { frozen: false });
});

test('thẻ Thông tin, Xem trước, Quyền; gọn ở cửa sổ nhỏ; gập lại và nhớ', opt, async () => {
  await open('mot'); await see(/^tin\nĐang chạy\|Quyền\|Headers\|Thẻ\|Thông tin\|Xem trước\|Bản cũ\|Nhật ký\nKho mot/); await say('chon', F); let r = await see(/ETag/); assert.match(r, /- Nằm ở \| mot\/báo cáo a\+b %\.txt/); assert.match(r, /- Loại \| text\/plain/); assert.match(r, /Không có, file đang riêng tư/); await shot('the-tin');
  await say('chon', F, 'hinh.png'); await see(/Đang chọn 2 mục/); await say('chon', 'tm/'); await see(/- Loại \| Thư mục/); await tab('Headers'); await see(/Chọn một file để xem headers\. \(gọn\)/);
  await tab('Thẻ'); let r0 = await see(/Kho mot chưa có nhãn[^\n]*\(gọn\)\nNhãn của kho\.\.\.\n/); await u.ok('PATCH', '/buckets/mot', { tags: ['khach-a'] }); await say('phim', 'F5'); r0 = await see(/- khach-a \| Nhãn của kho/); assert.doesNotMatch(r0, /gọn|Thêm/); await u.ok('PATCH', '/buckets/mot', { tags: [] }); await tab('Bản cũ'); await see(/Kho mot đang giữ bản cũ[^\n]*\nThùng rác\.\.\.\n/); await say('chon', F, 'hinh.png'); await see(/Đang chọn 2 mục\. Chọn một file để xem các bản cũ/);
  await tab('Xem trước'); await say('chon', 'hinh.png'); await until(async () => /^True\|True\|\{Width=256/.test(await say('xem'))); await shot('the-xem'); await tab('Quyền'); r = await see(/Người|Mọi người/); assert.match(r, /Mọi người có địa chỉ file \| Không xem được \| Kho đang riêng tư/); assert.match(r, /the@test\.local \(bạn\) \| Toàn quyền/); await until(async () => /^True\|True/.test(await say('xem'))); // khung bên phải trở lại
  await u.ok('POST', '/shares', { bucket: 'mot', key: 'hinh.png', hours: 24, password: 'mat-khau' }); await u.ok('POST', '/keys', { name: 'chỉ hai', perm: 'rw', buckets: ['hai'] }); await u.ok('POST', '/keys', { name: 'xem hết', perm: 'ro' }); await say('chon', F); await see(/báo cáo/); await say('chon', 'hinh.png'); r = await see(/link chia sẻ/); assert.match(r, /Cần mật khẩu, hết hạn/); assert.match(r, /Access key xem hết \| Chỉ xem/); assert.doesNotMatch(r, /chỉ hai/); await shot('the-quyen');
  await act('Công khai kho...'); await see(/Xem và tải về \| Kho đang công khai/); await act('Tắt công khai...'); await see(/Không xem được/);
  for (const [w, h] of [[760, 520], [1500, 900]]) { await say('co', String(w), String(h)); assert.match(await tab(), / vua$/, `${w}x${h}`); } if (pic) await say('cua', path.join(pic, 'the-nho'), '760', '520');
  await tab('Quyền'); assert.match(await tab(), /^\n/); assert.ok(+(await tab()).split('\n').at(-1).split(' ')[0] < 60); await say('bam', 'Khung chi tiết'); await see(/^quyen/); const cfg = JSON.parse(fs.readFileSync(path.join(run, 'cfg', 'cau-hinh.json'), 'utf8').replace(/^\ufeff/, '')); assert.equal(cfg.Tab, 'quyen'); assert.equal(await say('xep'), 'dung');
});

test('sửa headers và thẻ, lấy lại bản cũ, nhật ký, thẻ Đang chạy', opt, async () => {
  await say('co', '1100', '720'); await open('mot'); await say('chon', F); await tab('Thẻ'); await see(/chưa có thẻ nào/); await act('Thêm...'); await box(/Tên thẻ/); await fill({ 'Tên thẻ': 'khach hang', 'Giá trị': 'Minh Anh' }); await press('Lưu'); await gone(); await see(/- khach hang \| Minh Anh/); assert.deepEqual(await tags('mot', F), [{ key: 'khach hang', value: 'Minh Anh' }]);
  await act('Sửa...', 'khach hang'); await box(/Sửa thẻ/); await fill({ 'Giá trị': 'Lan' }); await press('Lưu'); await gone(); await see(/- khach hang \| Lan/); await shot('the-the');
  await tab('Headers'); let r = await see(/- content-type \| text\/plain/); assert.match(r, /- last-modified/); await act('Thêm...'); await box(/Thêm header/); await fill({ Header: 'cache-control', 'Giá trị': 'max-age=3600' }); if (pic) await say('chup', path.join(pic, 'the-hop')); await press('Lưu'); await gone(); await see(/- cache-control \| max-age=3600/);
  await act('Thêm...'); await box(/Thêm header/); await fill({ Header: 'Tự đặt tên', 'Tên riêng': 'Ma-Don', 'Giá trị': 'có dấu' }); await press('Lưu'); await until(() => /chỉ được dùng chữ không dấu/.test(news())); await fill({ 'Giá trị': 'DH 01' }); await press('Lưu'); await gone(); await see(/- x-amz-meta-ma-don \| DH 01/); await shot('the-headers');
  const h = await heads('mot', F); assert.equal(h.headers['cache-control'], 'max-age=3600'); assert.deepEqual(h.meta, { 'ma-don': 'DH 01' }); assert.equal(await text('mot', F), 'bản hai'); assert.equal((await tags('mot', F))[0].value, 'Lan'); await act('Xoá', 'cache-control'); await until(async () => !(await heads('mot', F)).headers['cache-control']); await see(/x-amz-meta-ma-don(?![^]*cache-control)/);
  await tab('Bản cũ'); r = await see(/Đang dùng/); const n = r.split('\n').filter((x) => x.startsWith('- ')).length; assert.equal(n, 5); await shot('the-cu'); await act('Tải bản này về', `#${n - 1}`); await see(/Đã lưu .*báo cáo/); const old = fs.readdirSync(path.join(run, 've')).find((x) => x.startsWith('báo cáo')); assert.equal(fs.readFileSync(path.join(run, 've', old), 'utf8'), 'bản 1'); await act('Lấy lại bản này', `#${n - 1}`); await until(async () => (await text('mot', F)) === 'bản 1');
  const f = path.join(base, 'gui.txt'); fs.writeFileSync(f, 'gửi'); await say('len', 'mot', '', f); await see(/^viec/); await until(async () => (await text('mot', 'gui.txt')) === 'gửi'); await until(async () => (await say('viec')).startsWith('Done')); await say('don'); await see(/^cu/); // dọn xong thì trở lại thẻ cũ
  await tab('Nhật ký'); r = await see(/Tải lên \| mot\/gui\.txt \| Xong/); for (const x of [/Sửa thẻ \| mot\/báo cáo/, /Sửa headers \| mot\/báo cáo/, /Lấy lại \| mot\/báo cáo/, /Đổi cài đặt kho \| mot \| Xong/, /Tải bản cũ/]) assert.match(r, x); assert.doesNotMatch(r, /matkhau|mat-khau/); await shot('the-nhat-ky'); assert.doesNotMatch(news(), /LOI (LUONG|CHET)/);
});

test('đăng nhập bằng khoá S3: headers, thẻ và quyền từng file, sửa headers không làm mất quyền', opt, async () => {
  // MinIO không có quyền riêng từng file, nên đặt một lớp ở giữa trả lời phần đó giống Amazon
  const acl = {}; let sent = null, policy, storeTags = null; const to = new URL(st.s3Url), all = 'http://acs.amazonaws.com/groups/global/AllUsers';
  proxy = http.createServer((q, a) => {
    const l = new URL(q.url, 'http://x'); if (l.searchParams.has('acl')) { if (q.method === 'PUT') { acl[l.pathname] = q.headers['x-amz-acl']; a.end(); return; }
      a.end(`<AccessControlPolicy xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Owner><ID>chu</ID></Owner><AccessControlList><Grant><Grantee><ID>chu</ID><DisplayName>Chủ</DisplayName></Grantee><Permission>FULL_CONTROL</Permission></Grant>${acl[l.pathname] === 'public-read' ? `<Grant><Grantee><URI>${all}</URI></Grantee><Permission>READ</Permission></Grant>` : ''}</AccessControlList></AccessControlPolicy>`); return; }
    if (l.searchParams.has('tagging') && /^\/mot\/?$/.test(l.pathname)) { // khoá của FixNhanh không được gắn thẻ cho kho, nên trả lời thay
      if (q.method === 'GET') { a.statusCode = storeTags ? 200 : 404; a.end(storeTags || '<Error><Code>NoSuchTagSet</Code></Error>'); return; } if (q.method === 'DELETE') { storeTags = null; a.statusCode = 204; a.end(); return; } let t = ''; q.on('data', (d) => { t += d; }).on('end', () => { storeTags = t; a.end(); }); return; }
    if (l.searchParams.has('policy') && policy !== undefined) { a.statusCode = policy ? 200 : 404; a.end(policy ? JSON.stringify({ Version: '2012-10-17', Statement: policy }) : '<Error><Code>NoSuchBucketPolicy</Code><Message>x</Message></Error>'); return; }
    if (q.headers['x-amz-metadata-directive']) sent = q.headers; const p = http.request({ host: to.hostname, port: to.port, method: q.method, path: q.url, headers: q.headers }, (z) => { a.writeHead(z.statusCode, z.headers); z.pipe(a); }); p.on('error', () => a.destroy()); q.pipe(p);
  }); await new Promise((ok) => proxy.listen(0, '127.0.0.1', ok));
  const k = await u.ok('POST', '/keys', { name: 'app', perm: 'rw' }); await say('ra'); await until(async () => (await say('cua')).startsWith('True')); await until(async () => { if ((await say('hop')) !== 'khong') return true; await say('bam-dang-nhap'); return false; }); await press('Khoá S3'); await fill({ 'Địa chỉ S3': `http://127.0.0.1:${proxy.address().port}`, 'Access key': k.accessKey, 'Secret key': k.secretKey }); await press('Đăng nhập'); await gone(); await until(async () => (await say('ten-kho')).includes('mot'));
  await open('mot'); await say('chon', F); await tab('Nhật ký'); await see(/Chưa có việc nào/); await tab('Quyền'); let r;
  await say('chon'); r = await see(/Kho mot\. Chọn một file/); assert.match(r, /- Mọi người \| Không rõ/); assert.match(r, /- Bucket policy \| Khoá này không được xem/); assert.match(r, /- Chủ kho \(Chủ\) \| Toàn quyền \| Chủ của kho/); assert.doesNotMatch(r, /mọi người xem/); await shot('the-s3-kho'); await say('chon', 'tm/'); await see(/Thư mục không có quyền riêng, đây là quyền của kho mot/);
  const all1 = { Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: 'arn:aws:s3:::mot/*' }, look = async (p, re) => { policy = p; await say('chon', F); await see(/Chủ file/); await say('chon'); return see(re); };
  await look(null, /- Mọi người \| Không mở ở mức kho[^\n]*\n- Chủ kho \(Chủ\)[^\n]*\n\d/); r = await look([all1], /- Mọi người \| Xem và tải mọi file \| Bucket policy của kho/); assert.doesNotMatch(r, /Không (mở|rõ)/); await look([{ ...all1, Principal: { AWS: ['*'] }, Action: ['s3:Get*', 's3:List*'], Resource: ['arn:aws:s3:::mot/web/*'] }], /Xem và tải một số thư mục, xem danh sách file/); await look([{ ...all1, Action: 's3:*' }], /ghi hoặc xoá file/);
  await look([{ ...all1, Condition: { IpAddress: { 'aws:SourceIp': '1.2.3.4' } } }], /- Mọi người \| Không rõ[^]*Bucket policy \| Có luật riêng/); await say('chon', F); r = await see(/Chủ file \(Chủ\) \| Toàn quyền/); assert.match(r, /\nCho mọi người xem\n/); await act('Cho mọi người xem'); r = await see(/Mọi người \| Xem và tải về/); assert.match(r, /\nChỉ mình tôi xem\n/); await shot('the-s3-quyen');
  await say('chon'); await tab('Headers'); r = await see(/Kho mot\. Chọn một file để xem headers của file đó\.\nChép giá trị/); assert.doesNotMatch(r, /Thêm|- content-type/); assert.match(r, /\n- server \| MinIO/i); assert.doesNotMatch(r, /authorization/i); await shot('kho-headers'); await say('chon', 'tm/'); await see(/Thư mục không có headers riêng, đây là headers của kho mot/); await say('chon');
  await tab('Thẻ'); await see(/Kho mot chưa có thẻ nào[^\n]*\(gọn\)\nThêm/); await act('Thêm...'); await box(/Thêm thẻ/); await fill({ 'Tên thẻ': 'phong', 'Giá trị': 'ke toan' }); await press('Lưu'); await gone(); r = await see(/- phong \| ke toan/); assert.match(storeTags, /<Key>phong<\/Key><Value>ke toan/); await shot('kho-the'); assert.ok(!(await tags('mot', F)).some((x) => x.key === 'phong')); await act('Xoá', 'phong'); await see(/chưa có thẻ nào/); assert.equal(storeTags, null); assert.match(news(), /Xoá thẻ phong của kho mot/);
  await tab('Bản cũ'); await see(/Kho mot đang giữ bản cũ/); await say('chon', F); await see(/Đang dùng/);
  await tab('Headers'); await see(/x-amz-meta-ma-don|content-type/); await act('Thêm...'); await box(/Thêm header/); await fill({ Header: 'cache-control', 'Giá trị': 'max-age=5,  public' }); await press('Lưu'); await gone(); await see(/- cache-control \| max-age=5/); assert.equal(sent['x-amz-grant-read'], `uri="${all}"`); assert.equal(sent['x-amz-grant-full-control'], 'id="chu"'); assert.equal((await heads('mot', F)).headers['content-type'].startsWith('text/plain'), true); assert.equal(await text('mot', F), 'bản 1');
  await tab('Thẻ'); await act('Thêm...'); await box(/Thêm thẻ/); await fill({ 'Tên thẻ': 'năm', 'Giá trị': '2026' }); await press('Lưu'); await gone(); await until(() => /không nhận thẻ đó/.test(news())); await act('Thêm...'); await box(/Thêm thẻ/); await fill({ 'Tên thẻ': 'nam', 'Giá trị': '2026' }); await press('Lưu'); await gone(); await see(/- nam \| 2026/); await act('Xoá', 'nam'); await until(async () => !(await tags('mot', F)).some((x) => x.key === 'nam')); await tab('Quyền'); await act('Chỉ mình tôi xem'); await see(/\nCho mọi người xem\n/); await tab('Bản cũ'); await see(/Đang dùng/); assert.doesNotMatch(news(), /LOI (LUONG|CHET)/);
});

test('thanh lọc việc: lỗi, dừng, chạy hết, huỷ hết; gọn ở cửa sổ nhỏ', opt, async () => {
  const loc = async (re, ...a) => until(async () => { const r = await say('loc', ...a); return re.test(r) && r; }, 40000).catch(async (e) => { throw new Error(`${e.message} chờ ${re}, đang là: ${await say('loc')}\n${news()}`); }), press1 = (t) => until(async () => (await say('loc', t)) !== 'tat');
  const file = (n, size) => { const f = path.join(base, n); fs.writeFileSync(f, Buffer.alloc(size, 7)); return f; }; const small = ['m1.bin', 'm2.bin'].map((n) => file(n, 3 << 20)), big = Array.from({ length: 60 }, (_, i) => file(`to${i}.bin`, 1 << 20));
  await say('don'); await say('co', '1100', '720'); await open('hai'); await tab('Đang chạy'); await loc(/^Đang chạy\|Đang chờ\|Đã dừng\|Lỗi\|Xong\|Tất cả\|Chạy hết \(tắt\)\|Dừng hết \(tắt\)\|Huỷ hết \(tắt\)\|Dọn danh sách \(tắt\)/);
  fs.rmSync(path.join(base, 'mat.bin'), { force: true }); const lost = file('mat.bin', 1 << 20); await say('len', 'hai', '', ...big, lost); await loc(/Tất cả \(61\)/); fs.rmSync(lost); await press1('Dừng hết'); await until(async () => !/Run|Wait/.test((await say('viec')).split('\n|')[0])); let r = await loc(/Đã dừng \(\d+\)/); assert.match(r, /\|Dừng hết \(tắt\)\|/); if (pic) await say('cua', path.join(pic, 'loc-dung'), '1100', '720');
  r = await loc(/Đã dừng/, 'Đã dừng'); const n = +r.match(/Đã dừng \((\d+)\)/)[1], rows = r.split('\n').filter((x) => x.startsWith('- ')); assert.equal(rows.length, n); assert.ok(rows.every((x) => x.endsWith('Đã dừng')), r);
  await press1('Chạy hết'); r = await loc(/Lỗi \(1\)\|Xong \(60\)\|Tất cả \(61\)/); r = await loc(/mat\.bin/, 'Lỗi'); assert.equal(r.split('\n').filter((x) => x.startsWith('- ')).length, 1); assert.match(r, /không còn ở chỗ cũ/); if (pic) await say('cua', path.join(pic, 'loc-loi'), '1100', '720');
  await say('co', '760', '520'); assert.match(await say('loc'), /\nvua$/); if (pic) await say('cua', path.join(pic, 'loc-nho'), '760', '520'); await say('co', '1100', '720'); assert.match(await say('loc'), /\nvua$/);
  file('mat.bin', 1 << 20); await press1('Chạy hết'); await loc(/Lỗi\|Xong \(61\)/); await press1('Dọn danh sách'); await say('len', 'mot', 'huy/', ...big); await press1('Huỷ hết'); await loc(/\|Tất cả\|/); assert.match(news(), /Huỷ \d+ việc chưa xong/); await say('loc', 'Tất cả');
  await say('len', 'mot', 'sau/', ...small); await loc(/Xong \(2\)/); await say('don'); assert.doesNotMatch(news(), /LOI (LUONG|CHET)/); // huỷ xong vẫn gửi tiếp được
});
