import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { client, startStack, until } from './helpers.js';

/* Cài đặt nâng cao của kho: nhãn, công khai theo thư mục, chặn công khai, khoá, tự sao, chia sẻ cho tài khoản khác, trang web, nhật ký. */
let s, a, b, c;
before(async () => {
  s = await startStack({ env: { MIRROR_SECONDS: '2' } });
  const who = async (n) => { const u = client(s.url); await u.ok('POST', '/register', { email: `${n}@test.local`, name: n.toUpperCase(), password: 'matkhau-dai-1' }); return u; };
  [a, b, c] = [await who('a'), await who('b'), await who('c')];
  s.sql("UPDATE plans SET max_buckets=20"); await a.ok('POST', '/buckets', { name: 'nha-a', versioning: true }); await b.ok('POST', '/buckets', { name: 'nha-b' });
});
after(() => s?.stop());
const no = async (u, code, re, ...x) => { const r = await u(...x); assert.equal(r.status, code, JSON.stringify(r.body)); if (re) assert.match(r.body.error, re); };
const get = (p, o) => fetch(p, { redirect: 'manual', ...o });
const one = async (u, n) => (await u.ok('GET', '/buckets?shared=1')).find((x) => x.name === n);
const text = async (u, k, key) => { const r = await u('GET', `/buckets/${k}/info?key=${key}`); if (r.status !== 200) return null; return (await get((await u.ok('GET', `/buckets/${k}/url?key=${key}`)).url)).text(); };

test('nhãn, công khai theo thư mục, chặn công khai', async () => {
  await a.ok('PATCH', '/buckets/nha-a', { tags: ['Ảnh', 'khách ', 'Ảnh'] }); assert.deepEqual((await one(a, 'nha-a')).tags, ['Ảnh', 'khách']); await no(a, 400, /10 nhãn/, 'PATCH', '/buckets/nha-a', { tags: Array(11).fill('x') });
  await a.upload('nha-a', 'mo/x.txt', 'mở'); await a.upload('nha-a', 'mo-rong/x.txt', 'kín'); await a.upload('nha-a', 'kin.txt', 'kín'); await a.ok('PATCH', '/buckets/nha-a', { publicPaths: ['/mo/'] });
  const at = (k) => get(`${s.s3Url}/nha-a/${k}`); assert.equal(await (await at('mo/x.txt')).text(), 'mở'); assert.equal((await at('mo-rong/x.txt')).status, 403); assert.equal((await at('kin.txt')).status, 403); assert.ok((await a.ok('GET', '/buckets/nha-a/info?key=mo/x.txt')).url); assert.equal((await a.ok('GET', '/buckets/nha-a/info?key=kin.txt')).url, null);
  for (const p of ['*', 'a?', '${aws:username}', '..', '']) await no(a, 400, null, 'PATCH', '/buckets/nha-a', { publicPaths: [p] });
  await a.ok('PATCH', '/buckets/nha-a', { noPublic: true }); assert.equal((await at('mo/x.txt')).status, 403); await no(a, 403, /chặn công khai/, 'PATCH', '/buckets/nha-a', { public: true }); await no(a, 403, /chặn công khai/, 'PATCH', '/buckets/nha-a', { publicPaths: ['mo'] });
  await a.ok('PATCH', '/buckets/nha-a', { noPublic: false }); assert.equal((await at('mo/x.txt')).status, 403);
});

test('khoá kho: không ai sửa được, kể cả access key; mở ra thì như cũ', async () => {
  const k = await a.ok('POST', '/keys', { name: 'k', perm: 'rw' }); const s3 = new S3Client({ endpoint: s.s3Url, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: k.accessKey, secretAccessKey: k.secretKey } }); const put = (Key) => s3.send(new PutObjectCommand({ Bucket: 'nha-a', Key, Body: 'x' }));
  await put('key1.txt'); await a.ok('PATCH', '/buckets/nha-a', { frozen: true }); await assert.rejects(put('key2.txt'));
  for (const [p, x] of [['uploads', { key: 'n.txt', size: 1 }], ['folders', { path: 'n' }], ['delete', { keys: ['kin.txt'] }], ['transfer', { mode: 'rename', keys: ['kin.txt'], name: 'z.txt' }], ['transfer', { mode: 'copy', keys: ['kin.txt'], to: 'mo' }], ['purge', {}], ['restore', { key: 'kin.txt', version: 'x' }]]) await no(a, 403, /đang khoá/, 'POST', `/buckets/nha-a/${p}`, x);
  await no(a, 403, /đang khoá/, 'DELETE', '/buckets/nha-a', { confirm: 'nha-a' }); await no(a, 403, /đang khoá/, 'POST', '/imports', { bucket: 'nha-a', prefix: '', url: 'http://example.com/x' }); assert.equal(await text(a, 'nha-a', 'kin.txt'), 'kín');
  await a.ok('PATCH', '/buckets/nha-a', { frozen: false }); await put('key2.txt'); await a.upload('nha-a', 'sau.txt', '1');
});

test('chia sẻ kho cho tài khoản khác: đúng quyền, đúng người trả dung lượng, gỡ là mất', async () => {
  await no(a, 404, /Chưa có tài khoản/, 'POST', '/buckets/nha-a/members', { email: 'la@test.local' }); await no(a, 400, null, 'POST', '/buckets/nha-a/members', { email: 'a@test.local' }); await no(b, 404, null, 'POST', '/buckets/nha-a/members', { email: 'c@test.local' });
  await a.ok('POST', '/buckets/nha-a/members', { email: 'B@test.local' }); await no(b, 404, null, 'GET', '/buckets/nha-a/objects'); assert.equal((await b.ok('GET', '/shared'))[0].accepted, false); await no(c, 404, null, 'POST', '/shared/nha-a'); await b.ok('POST', '/shared/nha-a');
  assert.equal((await b.ok('GET', '/buckets')).length, 1); const v = await one(b, 'nha-a'); assert.equal(v.owner, 'a@test.local'); assert.equal(v.canWrite, false); assert.deepEqual(v.tags, []);
  assert.equal(await text(b, 'nha-a', 'kin.txt'), 'kín'); await no(c, 404, null, 'GET', '/buckets/nha-a/objects');
  for (const [m, p, x] of [['POST', '/uploads', { key: 'x', size: 1 }], ['POST', '/delete', { keys: ['kin.txt'] }], ['POST', '/folders', { path: 'x' }], ['POST', '/transfer', { mode: 'move', keys: ['kin.txt'], toBucket: 'nha-b' }], ['POST', '/transfer', { mode: 'copy', keys: ['kin.txt'], to: 'mo' }], ['PATCH', '', { public: true }], ['DELETE', '', { confirm: 'nha-a' }], ['GET', '/trash'], ['POST', '/purge', {}], ['POST', '/restore', { key: 'kin.txt', version: 'x' }]]) await no(b, 403, null, m, `/buckets/nha-a${p}`, x);
  for (const [m, p] of [['GET', '/members'], ['GET', '/log'], ['POST', '/mirror']]) await no(b, 404, null, m, `/buckets/nha-a${p}`); await no(b, 404, null, 'POST', '/shares', { bucket: 'nha-a', key: 'kin.txt' });
  await b.ok('POST', '/buckets/nha-a/transfer', { mode: 'copy', keys: ['kin.txt'], toBucket: 'nha-b' }); assert.equal(await text(b, 'nha-b', 'kin.txt'), 'kín');
  await a.ok('POST', '/buckets/nha-a/members', { email: 'b@test.local', canWrite: true }); await b.upload('nha-a', 'cua-b.txt', 'từ b'); assert.equal(await text(a, 'nha-a', 'cua-b.txt'), 'từ b');
  s.sql("UPDATE users SET quota_override=1 WHERE email='a@test.local'"); await no(b, 413, null, 'POST', '/buckets/nha-a/uploads', { key: 'x', size: 5 }); await no(b, 413, null, 'POST', '/buckets/nha-b/transfer', { mode: 'move', keys: ['kin.txt'], toBucket: 'nha-a', to: 'mo' }); s.sql("UPDATE users SET quota_override=NULL");
  const { url } = await a.ok('POST', '/shares', { bucket: 'nha-a', key: 'cua-b.txt', hours: 0 }); await b.ok('POST', '/buckets/nha-a/transfer', { mode: 'move', keys: ['cua-b.txt'], toBucket: 'nha-b' }); assert.equal((await get(`${s.url}/api/public/shares/${url.split('/').pop()}`)).status, 404); // link của A không được trỏ sang kho của B
  await a.ok('PATCH', '/buckets/nha-a', { frozen: true }); await no(b, 403, /đang khoá/, 'POST', '/buckets/nha-a/uploads', { key: 'x', size: 1 }); await a.ok('PATCH', '/buckets/nha-a', { frozen: false });
  const l = await a.ok('GET', '/buckets/nha-a/log'); assert.ok(l.some((x) => x.email === 'b@test.local' && x.action === 'file.upload')); assert.ok(l.some((x) => /khoá kho/.test(x.detail))); assert.ok(!l.some((x) => 'ip' in x));
  const up = await b.ok('POST', '/buckets/nha-a/uploads', { key: 'do.txt', size: 1 }); const [m] = await a.ok('GET', '/buckets/nha-a/members'); await a.ok('DELETE', `/buckets/nha-a/members/${m.id}`); await no(b, 404, null, 'POST', `/uploads/${up.id}/complete`); await no(b, 404, null, 'GET', '/buckets/nha-a/objects'); assert.equal(await one(b, 'nha-a'), undefined);
});

test('tự sao sang kho khác, không xoá và không ghi đè bản mới hơn', async () => {
  await a.ok('POST', '/buckets', { name: 'ban-sao' }); await a.ok('POST', '/buckets', { name: 'co-do' }); await a.upload('co-do', 'x', '1'); await no(a, 409, /phải trống/, 'PATCH', '/buckets/nha-a', { mirrorTo: 'co-do' }); await no(a, 404, null, 'PATCH', '/buckets/nha-a', { mirrorTo: 'nha-b' }); await no(a, 400, null, 'PATCH', '/buckets/nha-a', { mirrorTo: 'nha-a' });
  await a.ok('PATCH', '/buckets/nha-a', { mirrorTo: 'ban-sao' }); await no(a, 400, /qua lại/, 'PATCH', '/buckets/ban-sao', { mirrorTo: 'co-do' }); await until(async () => (await text(a, 'ban-sao', 'mo/x.txt')) === 'mở');
  await a.upload('nha-a', 'kin.txt', 'sửa'); await until(async () => (await text(a, 'ban-sao', 'kin.txt')) === 'sửa'); await a.ok('POST', '/buckets/nha-a/delete', { keys: ['kin.txt'] }); await a.upload('ban-sao', 'sau.txt', 'mới hơn'); await new Promise((r) => setTimeout(r, 3000));
  assert.equal(await text(a, 'ban-sao', 'kin.txt'), 'sửa'); assert.equal(await text(a, 'ban-sao', 'sau.txt'), 'mới hơn'); const v = await one(a, 'nha-a'); assert.ok(v.mirrorAt); assert.equal(v.mirrorNote, '');
  await a.ok('PATCH', '/buckets/ban-sao', { frozen: true }); await until(async () => /đang khoá/.test((await one(a, 'nha-a')).mirrorNote)); await a.ok('PATCH', '/buckets/ban-sao', { frozen: false }); await a.ok('DELETE', '/buckets/ban-sao', { confirm: 'ban-sao' }); assert.equal((await one(a, 'nha-a')).mirrorTo, null);
});

test('trang web tĩnh: chạy được nhưng tách khỏi tài khoản người xem', async () => {
  const w = `${s.url}/w/web-a`; await a.ok('POST', '/buckets', { name: 'web-a' }); await a.upload('web-a', 'index.html', '<h1>Chào</h1>', 'text/html'); await a.upload('web-a', 'bai/index.html', 'bài'); await a.upload('web-a', 'x.css', 'b{}', 'application/octet-stream');
  await no(a, 400, /công khai/, 'PATCH', '/buckets/web-a', { site: true }); assert.equal((await get(`${w}/`)).status, 404); await a.ok('PATCH', '/buckets/web-a', { public: true }); await a.ok('PATCH', '/buckets/web-a', { site: true });
  const r = await get(`${w}/`); assert.equal(await r.text(), '<h1>Chào</h1>'); const csp = r.headers.get('content-security-policy'); assert.match(csp, /^sandbox /); assert.doesNotMatch(csp, /same-origin|top-navigation/); assert.match(r.headers.get('content-type'), /^text\/html/); assert.equal((await get(`${w}/`, { headers: { 'if-none-match': r.headers.get('etag') } })).status, 304);
  assert.equal((await get(w)).headers.get('location'), '/w/web-a/'); assert.equal((await get(`${w}/bai`)).headers.get('location'), '/w/web-a/bai/'); assert.equal(await (await get(`${w}/bai/`)).text(), 'bài'); assert.match((await get(`${w}/x.css`)).headers.get('content-type'), /^text\/css/); assert.equal((await get(`${w}/x.css`, { headers: { range: 'bytes=0-0' } })).status, 206);
  const m = await get(`${w}/khong`); assert.equal(m.status, 404); assert.match(m.headers.get('content-security-policy'), /^sandbox /); await a.upload('web-a', '404.html', 'mất'); assert.equal(await (await get(`${w}/khong`)).text(), 'mất'); assert.equal((await get(`${s.url}/w/nha-a/mo/x.txt`)).status, 404);
  const admin = client(s.url); await admin.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' }); await admin.ok('PATCH', '/admin/buckets/web-a', { locked: true }); assert.equal((await get(`${w}/`)).status, 404); await no(a, 403, /khoá quyền/, 'PATCH', '/buckets/web-a', { publicPaths: ['bai'] });
});
