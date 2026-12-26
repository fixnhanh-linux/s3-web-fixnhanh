import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { client, startStack } from './helpers.js';
import http from 'node:http';

let S, a, b, admin, link;
const jpg = (when, tail) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), Buffer.from(`..Exif..${when}\0`), Buffer.from(tail)]);
const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic....mif1heic'), Buffer.from('anh heic')]);
const send = (body, url = link.url, headers = {}) => fetch(S.url + new URL(url).pathname, { method: 'POST', body, headers });
const keys = async (c = a) => { const l = []; const walk = async (p) => { const d = await c.ok('GET', `/buckets/anh-a/objects?prefix=${encodeURIComponent(p)}`); l.push(...d.files.map((f) => f.key)); for (const x of d.folders) await walk(x); }; await walk(''); return l; };
const now = async () => (await a.ok('GET', '/photo-link')).link;

before(async () => {
  S = await startStack();
  a = client(S.url); b = client(S.url); admin = client(S.url);
  await a.ok('POST', '/register', { email: 'a@test.local', name: 'A', password: 'password-a' });
  await b.ok('POST', '/register', { email: 'b@test.local', name: 'B', password: 'password-b' });
  await admin.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
  await a.ok('POST', '/buckets', { name: 'anh-a' });
});
after(() => S?.stop());

test('bật liên kết nhận ảnh: đúng chủ kho mới bật được', async () => {
  assert.equal((await client(S.url)('GET', '/photo-link')).status, 401);
  assert.equal(await now(), null);
  assert.equal((await b('POST', '/photo-link', { bucket: 'anh-a' })).status, 404);
  link = (await a.ok('POST', '/photo-link', { bucket: 'anh-a' })).link;
  assert.match(link.url, /\/anh\/[\w-]{32}$/);
  assert.equal((await a.ok('POST', '/photo-link', { bucket: 'anh-a' })).link.url, link.url); // bấm lại không đổi liên kết
});

test('nhận ảnh: xếp theo ngày chụp, bỏ ảnh trùng, tính dung lượng', async () => {
  const one = jpg('2025:03:09 07:08:09', 'mot'), before = (await a.ok('GET', '/me')).usage.bytes;
  const r = await send(one); assert.equal(r.status, 200);
  assert.match((await r.json()).name, /^2025-03-09 07\.08\.09 [0-9a-f]{8}\.jpg$/);
  assert.equal((await (await send(one)).json()).duplicate, true);
  assert.equal((await send(heic, link.url, { 'Content-Type': 'application/json' })).status, 200); // khai sai kiểu vẫn nhận
  const l = await keys();
  assert.equal(l.length, 2); assert.ok(l.some((k) => k.startsWith('Ảnh iPhone/2025/03/'))); assert.ok(l.some((k) => /^Ảnh iPhone\/\d{4}\/\d{2}\/.*\.heic$/.test(k)));
  assert.equal((await a.ok('GET', '/me')).usage.bytes - before, one.length + heic.length);
  const v = await now(); assert.equal(v.received, 2); assert.ok(v.lastAt); assert.equal(v.error, '');
  // Hai lượt giống hệt chạy cùng lúc chỉ lưu một bản.
  const two = jpg('2025:03:10 07:08:09', 'hai'), rs = await Promise.all([send(two), send(two)]);
  assert.deepEqual(rs.map((x) => x.status), [200, 200]); assert.equal((await keys()).length, 3); assert.equal((await now()).received, 3);
});

test('không khai kích thước vẫn nhận; video lớn gửi nhiều phần', async () => {
  const whole = await new Promise((ok, no) => { const u = new URL(S.url + new URL(link.url).pathname); const q = http.request(u, { method: 'POST' }, (x) => { x.resume(); ok(x.statusCode); }); q.on('error', no); q.write(jpg('2025:04:01 01:02:03', 'dau')); q.end('cuoi'); });
  assert.equal(whole, 200);
  const mov = Buffer.alloc(40 << 20, 5); Buffer.from([0, 0, 0, 20]).copy(mov); mov.write('ftypqt  ', 4, 'latin1');
  assert.match((await (await send(mov)).json()).name, /\.mov$/);
  const f = (await keys()).find((k) => k.endsWith('.mov')); assert.equal((await a.ok('GET', `/buckets/anh-a/info?key=${encodeURIComponent(f)}`)).size, mov.length);
});

test('gửi sai thì báo rõ, không để lại gì', async () => {
  const n = (await keys()).length;
  for (const body of ['{}', '', '--ranh gioi multipart\r\n', '<html>khong phai anh</html>']) assert.equal((await send(body)).status, 415, body);
  assert.match((await now()).error, /Mục lặp lại/);
  assert.equal((await send(heic, `${S.url}/anh/khong-co-lien-ket-nay`)).status, 404);
  assert.equal((await fetch(S.url + new URL(link.url).pathname)).status, 200); // mở bằng trình duyệt chỉ thấy lời nhắn
  await a.ok('PATCH', '/buckets/anh-a', { frozen: true }); assert.equal((await send(jpg('2025:05:01 01:02:03', 'khoa'))).status, 403); await a.ok('PATCH', '/buckets/anh-a', { frozen: false });
  // Ngắt giữa chừng: không lưu, trả lại chỗ đã giữ.
  await new Promise((ok) => { const u = new URL(S.url + new URL(link.url).pathname); const q = http.request(u, { method: 'POST', headers: { 'Content-Length': 9e6 } }); q.on('error', ok); q.write(jpg('2025:06:01 01:02:03', 'dut')); setTimeout(() => q.destroy(new Error('dut')), 400); });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal((await keys()).length, n); assert.equal((await a.ok('GET', '/me')).usage.pending, 0);
  assert.equal((await send(jpg('2025:05:01 01:02:03', 'khoa'))).status, 200); assert.equal((await now()).error, ''); // gửi được thì hết báo lỗi
});

test('đổi liên kết, tắt, xoá kho', async () => {
  const old = link.url; link = (await a.ok('POST', '/photo-link', { bucket: 'anh-a', renew: true })).link;
  assert.notEqual(link.url, old); assert.equal((await send(heic, old)).status, 404); assert.equal((await send(heic)).status, 200);
  await a.ok('DELETE', '/photo-link'); assert.equal((await send(heic)).status, 404); assert.equal(await now(), null);
});
