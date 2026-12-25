import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import { S3Client, CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';
import { client, startStack, until } from './helpers.js';

/* Nối kho với S3 của nơi khác. "Nơi khác" là máy chủ MinIO của một bộ thử thứ hai. */
let s, far, u, v, away; const cred = { accessKey: 'testroot', secretKey: 'test-root-password' };
const put = (Key, Body) => away.send(new PutObjectCommand({ Bucket: 'kho-xa', Key, Body })), read = async (Key) => (await away.send(new GetObjectCommand({ Bucket: 'kho-xa', Key }))).Body.transformToByteArray().then(Buffer.from);
const keys = async () => ((await away.send(new ListObjectsV2Command({ Bucket: 'kho-xa' }))).Contents || []).map((o) => o.Key);
const no = async (c, code, re, ...x) => { const r = await c(...x); assert.equal(r.status, code, JSON.stringify(r.body)); if (re) assert.match(r.body.error, re); };
const add = (o = {}) => ({ name: 'Xa', endpoint: far.s3Url, bucket: 'kho-xa', prefix: '', ...cred, ...o });
const done = (b, k) => until(async () => { const { job } = await u.ok('GET', `/buckets/${b}/${k}`); return job && job.status !== 'running' && job; }, 40000);
before(async () => {
  [s, far] = await Promise.all([startStack({ env: { IMPORT_ALLOW_PRIVATE: '1', BACKUP_SECONDS: '3' } }), startStack()]); [u, v] = [client(s.url), client(s.url)];
  await u.ok('POST', '/register', { email: 'xa@test.local', name: 'X', password: 'matkhau-dai-1' }); await v.ok('POST', '/register', { email: 'la@test.local', name: 'L', password: 'matkhau-dai-1' });
  away = new S3Client({ endpoint: far.s3Url, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: cred.accessKey, secretAccessKey: cred.secretKey } }); await away.send(new CreateBucketCommand({ Bucket: 'kho-xa' })); await u.ok('POST', '/buckets', { name: 'goc' });
});
after(() => Promise.all([s?.stop(), far?.stop()]));

let id;
test('kết nối: thử trước khi lưu, báo lỗi dễ hiểu, không trả khoá ra, không ai khác dùng được', async () => {
  await no(u, 400, /Khoá truy cập không đúng/, 'POST', '/remotes', add({ secretKey: 'sai-mat-khau' })); await no(u, 400, /Không có bucket này/, 'POST', '/remotes', add({ bucket: 'khong-co' })); await no(u, 400, /Không kết nối được/, 'POST', '/remotes', add({ endpoint: 'http://127.0.0.1:1' })); await no(u, 400, /chỉ gồm tên máy chủ/, 'POST', '/remotes', add({ endpoint: `${far.s3Url}/xa` }));
  assert.equal((await u.ok('GET', '/remotes')).length, 0); ({ id } = await u.ok('POST', '/remotes', add({ prefix: '/luu/' }))); const [r] = await u.ok('GET', '/remotes'); assert.equal(r.prefix, 'luu/'); assert.ok(!JSON.stringify(r).includes(cred.secretKey));
  assert.deepEqual(await v.ok('GET', '/remotes'), []); await no(v, 404, null, 'DELETE', `/remotes/${id}`); await v.ok('POST', '/buckets', { name: 'cua-la' }); await no(v, 404, null, 'PUT', '/buckets/cua-la/backup', { remote: id }); await no(v, 404, null, 'POST', '/buckets/cua-la/pull', { remote: id }); await no(v, 404, null, 'GET', '/buckets/goc/backup');
});

test('sao lưu ra ngoài: đủ file, kể cả file lớn và tên lạ; tự chạy; không xoá ở bên kia', async () => {
  const big = crypto.randomBytes(40 << 20); await u.upload('goc', 'lớn.bin', big, 'video/mp4'); await u.upload('goc', 'thư mục/a b+c#1.txt', 'một'); await u.ok('POST', '/buckets/goc/folders', { path: 'trống' });
  await no(u, 400, /chưa chọn/, 'POST', '/buckets/goc/backup'); await u.ok('PUT', '/buckets/goc/backup', { remote: id }); await until(async () => (await u.ok('GET', '/buckets/goc/backup')).at, 40000); assert.deepEqual((await keys()).sort(), ['luu/goc/lớn.bin', 'luu/goc/thư mục/a b+c#1.txt', 'luu/goc/trống/']); assert.ok((await read('luu/goc/lớn.bin')).equals(big));
  await new Promise((r) => setTimeout(r, 1100)); await u.upload('goc', 'thư mục/a b+c#1.txt', 'hai'); await until(async () => (await read('luu/goc/thư mục/a b+c#1.txt')).toString() === 'hai', 20000); await u.ok('POST', '/buckets/goc/delete', { keys: ['lớn.bin'] }); await new Promise((r) => setTimeout(r, 4000)); assert.ok((await keys()).includes('luu/goc/lớn.bin')); const st = await u.ok('GET', '/buckets/goc/backup'); assert.equal(st.note, ''); assert.equal(st.job.copied, 0);
  assert.equal((await u.ok('GET', '/remotes'))[0].usedBy[0], 'goc'); await u.ok('PUT', '/buckets/goc/backup', { remote: null }); await u.upload('goc', 'sau.txt', 'x'); await new Promise((r) => setTimeout(r, 4000)); assert.ok(!(await keys()).includes('luu/goc/sau.txt'));
});

test('lấy về: bỏ qua trùng tên và tên xấu, đúng hạn mức, chạy lại thì lấy tiếp', async () => {
  for (const [k, t] of [['a.txt', 'xa'], ['b/c.txt', 'bc'], ['trung.txt', 'bên xa'], ['x\\y.txt', 'xấu']]) await put(k, t); const { id: all } = await u.ok('POST', '/remotes', add({ name: 'Tất cả' })); await u.ok('POST', '/buckets', { name: 'lay-ve' }); await u.upload('lay-ve', 'moi/trung.txt', 'của tôi');
  await u.ok('POST', '/buckets/lay-ve/pull', { remote: all, prefix: 'moi' }); await no(u, 409, /lượt sao khác/, 'POST', '/buckets/lay-ve/pull', { remote: all }); const j = await done('lay-ve', 'pull'); assert.equal(j.status, 'done', j.note); assert.match(j.note, /tên không hợp lệ/); assert.equal(j.skipped, 2);
  const t = async (k) => (await fetch((await u.ok('GET', `/buckets/lay-ve/url?key=${encodeURIComponent(k)}`)).url)).text(); assert.equal(await t('moi/b/c.txt'), 'bc'); assert.equal(await t('moi/trung.txt'), 'của tôi');
  await put('z.bin', 'z'.repeat(5000)); await until(async () => (await u.ok('GET', '/me')).usage.pending === 0); const { usage } = await u.ok('GET', '/me'); s.sql('UPDATE users SET quota_override=? WHERE email=?', usage.bytes + 100, 'xa@test.local'); await u.ok('POST', '/buckets/lay-ve/pull', { remote: all, prefix: 'moi' }); assert.match((await done('lay-ve', 'pull')).note, /hết dung lượng/); s.sql('UPDATE users SET quota_override=NULL'); await u.ok('POST', '/buckets/lay-ve/pull', { remote: all, prefix: 'moi' }); assert.equal((await done('lay-ve', 'pull')).copied, 1); assert.equal((await t('moi/z.bin')).length, 5000);
  await u.ok('PATCH', '/buckets/lay-ve', { frozen: true }); await no(u, 403, /đang khoá/, 'POST', '/buckets/lay-ve/pull', { remote: all }); await u.ok('PATCH', '/buckets/lay-ve', { frozen: false }); assert.ok((await u.ok('GET', '/buckets/lay-ve/log')).some((l) => l.action === 'file.pull'));
});

test('bên kia hỏng thì báo một lần; xoá kết nối thì dừng', async () => {
  const { id: hu } = await u.ok('POST', '/remotes', add({ name: 'Hư' })); s.sql("UPDATE remotes SET bucket='mat-roi' WHERE id=?", hu); await u.ok('PUT', '/buckets/goc/backup', { remote: hu }); await until(async () => /Không có bucket này/.test((await u.ok('GET', '/buckets/goc/backup')).note), 20000); await new Promise((r) => setTimeout(r, 4000));
  const n = (await u.ok('GET', '/notifications')); assert.equal((n.items || n.list || n).filter((x) => /sao lưu xong kho goc/.test(x.title)).length, 1); await u.ok('DELETE', `/remotes/${hu}`); assert.equal((await u.ok('GET', '/buckets/goc/backup')).remote, null);
});

test('không cho nối vào địa chỉ nội bộ', async () => {
  const c = client(far.url); await c.ok('POST', '/register', { email: 'n@test.local', name: 'N', password: 'matkhau-dai-1' });
  for (const e of ['http://example.com', 'https://127.0.0.1', 'https://[::1]:9000', 'https://169.254.169.254', 'https://10.0.0.1:9000', 'https://example.com:22', 'https://2130706433']) await no(c, 400, /không được phép|phải là https/, 'POST', '/remotes', add({ endpoint: e }));
  await no(c, 400, /không được phép/, 'POST', '/remotes', add({ endpoint: 'https://localhost:9000' }));
});
