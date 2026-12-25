import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { client, startStack, until } from './helpers.js';

let S, a, b, guest, admin, src, srcUrl;
before(async () => {
  S = await startStack({ env: { IMPORT_ALLOW_PRIVATE: '1' } });
  [a, b, guest, admin] = [1, 2, 3, 4].map(() => client(S.url));
  await a.ok('POST', '/register', { email: 'a@test.local', name: 'A', password: 'password-a' });
  await b.ok('POST', '/register', { email: 'b@test.local', name: 'B', password: 'password-b' });
  await admin.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
  await a.ok('POST', '/buckets', { name: 'kho-a' });
  await b.ok('POST', '/buckets', { name: 'kho-b' });
  src = http.createServer((q, r) => {
    if (q.url === '/di') return r.writeHead(302, { location: '/that.bin' }).end();
    if (q.url === '/that.bin') return r.writeHead(200, { 'content-type': 'image/png', 'content-length': 20e6 }).end(Buffer.alloc(20e6, 1));
    if (q.url === '/vo-han') { r.writeHead(200); const t = setInterval(() => r.write(Buffer.alloc(65536)), 1); r.on('close', () => clearInterval(t)); r.on('error', () => {}); return; }
    if (q.url === '/dut') { r.writeHead(200, { 'content-length': 1000 }); r.write('nua'); return setTimeout(() => r.destroy(), 100); }
    r.writeHead(404).end();
  }).listen(0);
  await new Promise((r) => src.once('listening', r));
  srcUrl = `http://localhost:${src.address().port}`;
});
after(async () => { src?.close(); src?.closeAllConnections(); await S?.stop(); });
const job = async (c, id) => until(async () => { const j = (await c.ok('GET', '/imports')).find((x) => x.id === id); return j.status !== 'running' && j; });

test('hộp nhận file: mật khẩu, giới hạn, không ghi đè, thông báo', async () => {
  await a.upload('kho-a', 'nop/bai.txt', 'bản của chủ');
  const { url } = await a.ok('POST', '/boxes', { bucket: 'kho-a', prefix: 'nop', title: 'Nộp bài', password: 'lop-12', maxFiles: 2, hours: 1 });
  assert.equal((await b('POST', '/boxes', { bucket: 'kho-a', title: 'x' })).status, 404);
  const p = `/public/boxes/${url.split('/').pop()}`;
  assert.equal((await guest.ok('GET', p)).title, 'Nộp bài');
  assert.equal((await guest('POST', `${p}/uploads`, { name: 'bai.txt', size: 3 })).status, 403);
  const send = async (name, data) => {
    const u = await guest.ok('POST', `${p}/uploads`, { name, size: data.length, password: 'lop-12' });
    if (u.url) assert.equal((await fetch(u.url, { method: 'PUT', body: data })).status, 200);
    else for (let n = 1; n <= u.parts; n++) assert.equal((await fetch((await guest.ok('GET', `/public/box-uploads/${u.id}/part/${n}`)).url, { method: 'PUT', body: data.subarray((n - 1) * u.partSize, n * u.partSize) })).status, 200);
    // Lượt của hộp không dùng lẫn được với API của chủ.
    assert.equal((await a('POST', `/uploads/${u.id}/complete`)).status, 404);
    await guest.ok('POST', `/public/box-uploads/${u.id}/complete`);
  };
  await send('../../bai.txt', Buffer.from('bài nộp'));
  await send('to.bin', Buffer.alloc(33 * 1048576));
  assert.equal((await guest('POST', `${p}/uploads`, { name: 'n3', size: 1, password: 'lop-12' })).status, 410);
  const l = (await a.ok('GET', '/buckets/kho-a/objects?prefix=nop/')).files.map((f) => f.key);
  assert.equal(l.length, 3);
  assert.ok(l.includes('nop/bai.txt') && l.some((k) => /^nop\/bai-[\w-]{6}\.txt$/.test(k)));
  const [n] = await a.ok('GET', '/notifications');
  assert.equal(n.n, 2);
  assert.equal((await a.ok('GET', '/me')).unread, 1);
  await a.ok('POST', '/notifications/read');
  assert.equal((await a.ok('GET', '/me')).unread, 0);
  const [box] = await a.ok('GET', '/boxes');
  assert.equal(box.received, 2);
  await a.ok('POST', '/buckets/kho-a/transfer', { mode: 'rename', keys: ['nop/'], name: 'đã nộp' });
  assert.equal((await a.ok('GET', '/boxes'))[0].prefix, 'đã nộp/');
  assert.equal((await b('DELETE', `/boxes/${box.id}`)).status, 404);
  await a.ok('DELETE', `/boxes/${box.id}`);
  assert.equal((await guest('GET', p)).status, 404);
});

test('chia sẻ thư mục: duyệt, tải lẻ, ZIP, không ra khỏi thư mục', async () => {
  await a.upload('kho-a', 'album/1.png', 'ảnh', 'image/png');
  await a.upload('kho-a', 'album/con/2.txt', 'hai');
  await a.upload('kho-a', 'album-rieng.txt', 'bí mật');
  const r = await a.ok('POST', '/shares', { bucket: 'kho-a', key: 'album/', password: 'xem-anh' });
  assert.match(r.qr, /^data:image\/png/);
  const p = `/public/shares/${r.url.split('/').pop()}`, password = 'xem-anh';
  assert.deepEqual(await guest.ok('GET', p), { needPassword: true, folder: true, owner: 'A' });
  assert.equal((await guest('POST', `${p}/list`, {})).status, 403);
  const l = await guest.ok('POST', `${p}/list`, { password });
  assert.deepEqual([l.name, l.folders, l.files.map((f) => f.key)], ['album', ['con/'], ['1.png']]);
  assert.equal(await (await fetch(l.files[0].thumb)).text(), 'ảnh');
  assert.deepEqual((await guest.ok('POST', `${p}/list`, { password, path: 'con/' })).files.map((f) => f.key), ['con/2.txt']);
  const d = await guest.ok('POST', `${p}/download`, { password, key: 'con/2.txt' });
  assert.equal(await (await fetch(d.url)).text(), 'hai');
  for (const key of ['../album-rieng.txt', '/album-rieng.txt', '']) assert.equal((await guest('POST', `${p}/download`, { password, key })).status, 400, key);
  assert.equal((await guest('POST', `${p}/list`, { password, path: '../' })).status, 400);
  const z = await guest.ok('POST', `${p}/download`, { password, zip: true });
  const zip = (await guest('GET', z.url.replace('/api', ''))).body;
  assert.ok(zip.includes('album/con/2.txt') && !zip.includes('rieng'));
  for (let i = 0; i < 15; i++) await guest.ok('POST', `${p}/list`, { password }); // mở nhiều lần không bị tính là thử sai
  await a.ok('POST', '/favorites', { bucket: 'kho-a', key: 'album/', on: true });
  await a.ok('POST', '/buckets/kho-a/transfer', { mode: 'rename', keys: ['album/'], name: 'album 2' });
  assert.equal((await guest.ok('POST', `${p}/list`, { password })).name, 'album 2');
  assert.deepEqual(await a.ok('GET', '/favorites'), [{ bucket: 'kho-a', key: 'album 2/' }]);
  assert.equal((await b('POST', '/favorites', { bucket: 'kho-a', key: 'x', on: true })).status, 404);
  await a.ok('POST', '/buckets/kho-a/delete', { keys: ['album 2/'] });
  assert.equal((await a.ok('GET', '/favorites')).length, 0);
  assert.equal((await guest('GET', p)).status, 404);
});

test('nhập từ URL: chuyển hướng, huỷ, đứt giữa chừng, vượt hạn mức', async () => {
  const start = (path, c = b, name) => c.ok('POST', '/imports', { bucket: 'kho-b', prefix: 'tai', url: srcUrl + path, name });
  const j = await job(b, (await start('/di', b, 'that.bin')).id);
  assert.equal(j.status, 'done', j.error);
  assert.equal((await b.ok('GET', '/buckets/kho-b/info?key=tai/that.bin')).size, 20e6);
  assert.match((await job(b, (await start('/khong-co')).id)).error, /404/);
  assert.equal((await job(b, (await start('/dut')).id)).status, 'error');
  const inf = await start('/vo-han');
  await until(async () => (await b.ok('GET', '/imports')).find((x) => x.id === inf.id).loaded > 0);
  assert.equal((await a.ok('GET', '/imports')).length, 0);
  await b.ok('DELETE', `/imports/${inf.id}`);
  assert.equal((await job(b, inf.id)).error, 'Đã huỷ');
  await admin.ok('POST', '/admin/plans', { name: 'Nhỏ', quota_bytes: 40e6, max_file_bytes: 30e6, max_buckets: 2, max_keys: 2 });
  const id = (await b.ok('GET', '/config')).plans.find((p) => p.name === 'Nhỏ').id;
  await admin.ok('PATCH', `/admin/users/${(await admin.ok('GET', '/admin/users?q=b@test')).users[0].id}`, { planId: id });
  assert.match((await job(b, (await start('/vo-han')).id)).error, /giới hạn/);
  assert.equal((await b.ok('GET', '/me')).usage.pending, 0);
  assert.deepEqual((await b.ok('GET', '/buckets/kho-b/objects?prefix=tai/')).files.map((f) => f.key), ['tai/that.bin']);
  assert.equal((await b('POST', '/imports', { bucket: 'kho-a', url: srcUrl })).status, 404);
});

test('tìm mọi bucket, phân tích và file trùng', async () => {
  await a.upload('kho-a', 'x/Trùng 1.txt', 'y hệt nhau'); await a.upload('kho-a', 'x/trùng 2.txt', 'y hệt nhau');
  const r = await a.ok('GET', `/search?q=${encodeURIComponent('TRÙNG')}`);
  assert.equal(r.length, 2);
  assert.equal((await b.ok('GET', `/search?q=${encodeURIComponent('trùng')}`)).length, 0);
  const i = await a.ok('GET', '/insights');
  const g = i.dups.find((d) => d.files.some((f) => f.key === 'x/Trùng 1.txt'));
  assert.equal(g.files.length, 2);
  assert.equal(g.wasted, Buffer.byteLength('y hệt nhau'));
  assert.ok(i.kinds.some((k) => k.kind === 'Tài liệu'));
});

test('ứng dụng cài được, không có lỗi trong log', async () => {
  const m = await (await fetch(`${S.url}/manifest.webmanifest`)).json();
  assert.equal(m.name, 'FixNhanh S3');
  assert.doesNotMatch(S.output(), /Error|scan |sweep |zip /);
});
