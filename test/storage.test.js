import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { S3Client, GetObjectCommand, PutObjectCommand, ListBucketsCommand, ListObjectsV2Command, DeleteObjectCommand, CreateBucketCommand } from '@aws-sdk/client-s3';
import { client, startStack, until } from './helpers.js';

let S, a, b, admin;
const s3 = (k) => new S3Client({ endpoint: S.s3Url, region: 'us-east-1', forcePathStyle: true, maxAttempts: 1, credentials: { accessKeyId: k.accessKey, secretAccessKey: k.secretKey } });
const denied = (p) => assert.rejects(p, (e) => /AccessDenied|InvalidAccessKeyId|Forbidden/.test(e.name) || e.$metadata?.httpStatusCode === 403);
const text = async (c, Bucket, Key) => (await c.send(new GetObjectCommand({ Bucket, Key }))).Body.transformToString();

before(async () => {
  S = await startStack();
  a = client(S.url); b = client(S.url); admin = client(S.url);
  await a.ok('POST', '/register', { email: 'a@test.local', name: 'A', password: 'password-a' });
  await b.ok('POST', '/register', { email: 'b@test.local', name: 'B', password: 'password-b' });
  await admin.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
});
after(() => S?.stop());

test('bucket: tạo, trùng tên, tên sai, giới hạn gói', async () => {
  await a.ok('POST', '/buckets', { name: 'a-files' });
  await b.ok('POST', '/buckets', { name: 'b-files' });
  assert.equal((await b('POST', '/buckets', { name: 'a-files' })).status, 409);
  for (const n of ['Ab', 'x', '-abc', 'a_b_c', '../x']) assert.equal((await a('POST', '/buckets', { name: n })).status, 400, n);
  await a.ok('POST', '/buckets', { name: 'a-two' }); await a.ok('POST', '/buckets', { name: 'a-three' });
  assert.equal((await a('POST', '/buckets', { name: 'a-four' })).status, 403);
});

test('tải lên thường và chia phần, tên tiếng Việt, liệt kê, tìm kiếm', async () => {
  await a.upload('a-files', 'thư mục/tài liệu (1) & #2.txt', 'nội dung');
  await a.upload('a-files', 'rong.txt', '');
  const big = Buffer.alloc(35 * 1024 * 1024, 7);
  assert.equal((await a.upload('a-files', 'big.bin', big)).parts, 3);
  const l = await a.ok('GET', '/buckets/a-files/objects');
  assert.deepEqual(l.folders, ['thư mục/']);
  assert.equal(l.files.find((f) => f.key === 'big.bin').size, big.length);
  const s = await a.ok('GET', `/buckets/a-files/objects?q=${encodeURIComponent('TÀI')}`);
  assert.equal(s.files.length, 1);
  const { url } = await a.ok('GET', `/buckets/a-files/url?key=${encodeURIComponent(s.files[0].key)}`);
  const r = await fetch(url);
  assert.equal(await r.text(), 'nội dung');
  assert.match(r.headers.get('content-disposition'), /^attachment/);
  await until(async () => (await a.ok('GET', '/me')).usage.bytes === big.length + Buffer.byteLength('nội dung'));
});

test('URL tải lên bị khoá đúng kích thước đã khai', async () => {
  const u = await a.ok('POST', '/buckets/a-files/uploads', { key: 'cheat', size: 5 });
  assert.equal((await fetch(u.url, { method: 'PUT', body: 'dài hơn năm byte' })).status, 403);
  await a.ok('DELETE', `/uploads/${u.id}`);
});

test('đổi tên, sao chép, di chuyển, ZIP, xoá thư mục', async () => {
  await a.upload('a-two', 'd/x.txt', 'x'); await a.upload('a-two', 'd/e/y.txt', 'y');
  await a.ok('POST', '/buckets/a-two/transfer', { mode: 'rename', keys: ['d/'], name: 'đ mới' });
  await a.ok('POST', '/buckets/a-two/transfer', { mode: 'copy', keys: ['đ mới/'], toBucket: 'a-three', to: 'sao' });
  await a.ok('POST', '/buckets/a-two/transfer', { mode: 'move', keys: ['đ mới/x.txt'], to: '' });
  assert.equal((await a('POST', '/buckets/a-two/transfer', { mode: 'move', keys: ['x.txt'], toBucket: 'b-files' })).status, 404);
  assert.equal((await a('POST', '/buckets/a-two/transfer', { mode: 'move', keys: ['đ mới/'], to: 'đ mới/e' })).status, 400);
  assert.deepEqual((await a.ok('GET', '/buckets/a-two/objects?q=.txt')).files.map((f) => f.key), ['x.txt', 'đ mới/e/y.txt']);
  assert.deepEqual((await a.ok('GET', '/buckets/a-three/objects?q=.txt')).files.map((f) => f.key), ['sao/đ mới/e/y.txt', 'sao/đ mới/x.txt']);
  const { url } = await a.ok('POST', '/buckets/a-three/zip', { keys: ['sao/'] });
  // Liên kết thường phải có phiên đăng nhập; liên kết "loose" cho app trên iPhone thì không.
  assert.equal((await fetch(S.url + url)).status, 401);
  assert.equal((await fetch(S.url + url.replace('/api/zip/', '/api/public/zip/'))).status, 404);
  const loose = await a.ok('POST', '/buckets/a-three/zip', { keys: ['sao/'], loose: true });
  const apart = await fetch(S.url + loose.url);
  assert.equal(apart.status, 200); assert.equal(apart.headers.get('content-type'), 'application/zip'); await apart.arrayBuffer();
  assert.equal((await b('POST', '/buckets/a-three/zip', { keys: ['sao/'], loose: true })).status, 404);
  const z = await a('GET', url.replace('/api', ''));
  assert.equal(z.body.subarray(0, 2).toString(), 'PK');
  assert.ok(z.body.includes(Buffer.from('sao/đ mới/x.txt')));
  assert.equal((await b('GET', url.replace('/api', ''))).status, 404);
  await a.ok('POST', '/buckets/a-three/delete', { keys: ['sao/'] });
  assert.equal((await a.ok('GET', '/buckets/a-three/objects')).folders.length, 0);
});

test('phiên bản: khôi phục bản cũ, thùng rác, dọn sạch', async () => {
  await a.ok('PATCH', '/buckets/a-three', { versioning: true, expireDays: 30, noncurrentDays: 5 });
  await a.upload('a-three', 'v.txt', 'một'); await a.upload('a-three', 'v.txt', 'hai');
  const v = await a.ok('GET', '/buckets/a-three/versions?key=v.txt');
  assert.equal(v.length, 2);
  await a.ok('POST', '/buckets/a-three/restore', { key: 'v.txt', version: v.find((x) => !x.latest).id });
  const get = async () => (await fetch((await a.ok('GET', '/buckets/a-three/url?key=v.txt')).url)).text();
  assert.equal(await get(), 'một');
  await a.ok('POST', '/buckets/a-three/delete', { keys: ['v.txt'] });
  const [t] = await a.ok('GET', '/buckets/a-three/trash');
  assert.equal((await a('POST', '/buckets/a-three/restore', { key: 'v.txt', marker: v[0].id })).status, 404);
  await a.ok('POST', '/buckets/a-three/restore', t);
  assert.equal(await get(), 'một');
  await a.upload('a-three', 'giu.txt', 'giữ');
  await a.ok('POST', '/buckets/a-three/delete', { keys: ['v.txt'] });
  await a.ok('POST', '/buckets/a-three/purge', {});
  assert.equal((await a.ok('GET', '/buckets/a-three/trash')).length, 0);
  assert.deepEqual((await a.ok('GET', '/buckets/a-three/objects')).files.map((f) => f.key), ['giu.txt']);
});

test('access key: đúng phạm vi, cách ly giữa các tài khoản', async () => {
  const rw = await a.ok('POST', '/keys', { name: 'rw', perm: 'rw' });
  const ro = await a.ok('POST', '/keys', { name: 'ro', perm: 'ro', buckets: ['a-two'] });
  const w = s3(rw), r = s3(ro);
  await w.send(new PutObjectCommand({ Bucket: 'a-files', Key: 'sdk.txt', Body: 'từ sdk' }));
  assert.equal(await text(w, 'a-files', 'sdk.txt'), 'từ sdk');
  assert.deepEqual((await w.send(new ListBucketsCommand({}))).Buckets.map((x) => x.Name).sort(), ['a-files', 'a-three', 'a-two']);
  await denied(w.send(new ListObjectsV2Command({ Bucket: 'b-files' })));
  await denied(w.send(new PutObjectCommand({ Bucket: 'b-files', Key: 'x', Body: 'x' })));
  await denied(w.send(new CreateBucketCommand({ Bucket: 'lau-lau' })));
  assert.equal(await text(r, 'a-two', 'x.txt'), 'x');
  await denied(r.send(new PutObjectCommand({ Bucket: 'a-two', Key: 'n', Body: 'n' })));
  await denied(r.send(new DeleteObjectCommand({ Bucket: 'a-two', Key: 'x.txt' })));
  await denied(r.send(new ListObjectsV2Command({ Bucket: 'a-files' })));
  await a.ok('PATCH', `/keys/${rw.accessKey}`, { enabled: false });
  await denied(text(w, 'a-files', 'sdk.txt'));
  await a.ok('PATCH', `/keys/${rw.accessKey}`, { enabled: true });
  assert.equal(await text(w, 'a-files', 'sdk.txt'), 'từ sdk');
  await a.ok('DELETE', `/keys/${ro.accessKey}`);
  await denied(text(r, 'a-two', 'x.txt'));
  assert.equal((await b('DELETE', `/keys/${rw.accessKey}`)).status, 404);
  assert.equal((await a('POST', '/keys', { name: 'x', buckets: ['b-files'] })).status, 404);
});

test('API web: không đọc được bucket người khác', async () => {
  for (const [m, p, body] of [['GET', '/objects'], ['GET', '/url?key=big.bin'], ['PATCH', '', { public: true }], ['DELETE', '', { confirm: 'a-files' }], ['POST', '/uploads', { key: 'k', size: 1 }], ['POST', '/delete', { keys: ['big.bin'] }], ['POST', '/zip', { keys: ['big.bin'] }]])
    assert.equal((await b(m, `/buckets/a-files${p}`, body)).status, 404, `${m} ${p}`);
  assert.equal((await b('POST', '/shares', { bucket: 'a-files', key: 'big.bin' })).status, 404);
});

test('công khai / riêng tư', async () => {
  const get = () => fetch(`${S.s3Url}/a-two/x.txt`).then((r) => r.status);
  assert.equal(await get(), 403);
  await a.ok('PATCH', '/buckets/a-two', { public: true });
  assert.equal(await get(), 200);
  assert.equal((await fetch(`${S.s3Url}/a-two/`)).status, 403);
  await a.ok('PATCH', '/buckets/a-two', { public: false });
  assert.equal(await get(), 403);
});

test('chia sẻ: mật khẩu, lượt tải, báo cáo', async () => {
  const guest = client(S.url);
  const { url } = await a.ok('POST', '/shares', { bucket: 'a-two', key: 'x.txt', password: 'mo-ra', maxDownloads: 1, hours: 1 });
  const p = `/public/shares/${url.split('/').pop()}`;
  const i = await guest.ok('GET', p);
  assert.ok(i.needPassword && !i.name);
  assert.equal((await guest('POST', `${p}/download`, { password: 'sai' })).status, 403);
  await guest.ok('POST', `${p}/report`, { reason: 'nội dung xấu' });
  const d = await guest.ok('POST', `${p}/download`, { password: 'mo-ra' });
  assert.equal(await (await fetch(d.url)).text(), 'x');
  assert.equal((await guest('POST', `${p}/download`, { password: 'mo-ra' })).status, 410);
  const [rep] = await admin.ok('GET', '/admin/reports');
  await admin.ok('POST', `/admin/reports/${rep.id}`, { removeShare: true });
  assert.equal((await guest('GET', p)).status, 404);
});

test('hạn mức: chặn tải lên, key mất quyền ghi, nâng gói thì mở lại', async () => {
  const k = await b.ok('POST', '/keys', { name: 'k' });
  const c = s3(k);
  await admin.ok('POST', '/admin/plans', { name: 'Tí hon', quota_bytes: 100, max_file_bytes: 80, max_buckets: 2, max_keys: 2, requestable: true });
  const cfg = await b.ok('GET', '/config');
  const tiny = cfg.plans.find((p) => p.name === 'Tí hon'), plus = cfg.plans.find((p) => p.name === 'Plus');
  const uid = (await admin.ok('GET', '/admin/users?q=b@test')).users[0].id;
  await admin.ok('PATCH', `/admin/users/${uid}`, { planId: tiny.id });
  assert.equal((await b('POST', '/buckets/b-files/uploads', { key: 'k', size: 90 })).status, 413);
  await b.upload('b-files', '1', Buffer.alloc(60));
  assert.equal((await b('POST', '/buckets/b-files/uploads', { key: 'k', size: 60 })).status, 413);
  await b.upload('b-files', '2', Buffer.alloc(40));
  await until(async () => (await b.ok('GET', '/me')).user.overQuota);
  await until(() => c.send(new PutObjectCommand({ Bucket: 'b-files', Key: '3', Body: 'x' })).then(() => false, () => true));
  assert.equal((await text(c, 'b-files', '1')).length, 60);
  await b.ok('POST', '/plan-requests', { planId: plus.id, reason: 'cần thêm chỗ chứa' });
  assert.equal((await b('POST', '/plan-requests', { planId: plus.id, reason: 'cần thêm chỗ chứa' })).status, 409);
  const [q] = await admin.ok('GET', '/admin/requests');
  await admin.ok('POST', `/admin/requests/${q.id}`, { approve: true });
  await c.send(new PutObjectCommand({ Bucket: 'b-files', Key: '3', Body: 'x' }));

  // Khoá tài khoản: đăng xuất, key và bucket công khai ngừng, mở lại thì như cũ.
  await b.ok('PATCH', '/buckets/b-files', { public: true });
  await admin.ok('PATCH', `/admin/users/${uid}`, { status: 'banned' });
  assert.equal((await b('GET', '/buckets')).status, 401);
  await denied(text(c, 'b-files', '1'));
  assert.equal((await fetch(`${S.s3Url}/b-files/1`)).status, 403);
  await admin.ok('PATCH', `/admin/users/${uid}`, { status: 'active' });
  assert.equal((await text(c, 'b-files', '1')).length, 60);
  assert.equal((await fetch(`${S.s3Url}/b-files/1`)).status, 200);

  await admin.ok('DELETE', `/admin/users/${uid}`, { confirm: 'b@test.local' });
  await denied(text(c, 'b-files', '1'));
  await a.ok('DELETE', '/buckets/a-three', { confirm: 'a-three' });
  await a.ok('POST', '/buckets', { name: 'b-files' });
  assert.equal((await a.ok('GET', '/buckets/b-files/objects')).files.length, 0);
});

test('xoá bucket cần xác nhận', async () => {
  assert.equal((await a('DELETE', '/buckets/a-two', { confirm: 'nham' })).status, 400);
  await a.ok('DELETE', '/buckets/a-two', { confirm: 'a-two' });
  assert.equal((await a('GET', '/buckets/a-two/objects')).status, 404);
  assert.doesNotMatch(S.output(), /Error|scan |sweep /);
});

test('file và thư mục không được trùng tên, vì kho sẽ giấu file bên trong', async () => {
  const c = client(S.url); await c.ok('POST', '/register', { email: 'trung-ten@test.local', name: 'T', password: 'matkhau-dai-1' }); await c.ok('POST', '/buckets', { name: 'trung-ten' });
  await c.upload('trung-ten', 'x', 'file'); await c.upload('trung-ten', 'd/a.txt', 'trong'); const at = '/buckets/trung-ten';
  for (const [p, b] of [['transfer', { mode: 'rename', keys: ['d/'], name: 'x' }], ['transfer', { mode: 'rename', keys: ['x'], name: 'd' }], ['transfer', { mode: 'move', keys: ['x'], to: 'x' }], ['folders', { path: 'x' }], ['folders', { path: 'x/y' }], ['uploads', { key: 'x/b.txt', size: 1 }], ['uploads', { key: 'd', size: 1 }]]) assert.equal((await c('POST', `${at}/${p}`, b)).status, 409, JSON.stringify(b));
  const l = await c.ok('GET', `${at}/objects?prefix=`); assert.deepEqual([l.folders, l.files.map((f) => f.key)], [['d/'], ['x']]); assert.equal((await c.ok('GET', '/me')).usage.pending, 0);
  await c.ok('POST', `${at}/transfer`, { mode: 'rename', keys: ['d/'], name: 'xy' }); await c.upload('trung-ten', 'xy/b.txt', '1'); await c.upload('trung-ten', 'x', 'mới');
});
