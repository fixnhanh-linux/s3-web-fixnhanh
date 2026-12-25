import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { client, fakeClamd, startStack, until } from './helpers.js';

let S, C, admin, guest, user;
before(async () => {
  C = await fakeClamd();
  S = await startStack({ scan: 1, env: C.env });
  [admin, guest, user] = [1, 2, 3].map(() => client(S.url));
  await admin.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
  await user.ok('POST', '/register', { email: 'nam@test.local', name: 'Nam', password: 'password-n' });
});
after(async () => { await S?.stop(); C?.close(); });
async function send(c, files, opts = {}) {
  const d = await c.ok('POST', '/public/drops', { files: files.map(([name, b]) => ({ name, size: Buffer.byteLength(b) })), ...opts });
  d.urls = [];
  for (const [i, [, body]] of files.entries()) {
    const u = await c.ok('POST', `/public/drop-uploads/${d.files[i]}/begin`, {});
    if (u.url) await fetch(u.url, { method: 'PUT', body });
    else for (let n = 1; n <= u.parts; n++) await fetch((await c.ok('GET', `/public/drop-uploads/${u.id}/part/${n}`)).url, { method: 'PUT', body: body.subarray((n - 1) * u.partSize, n * u.partSize) });
    d.urls.push(u.url);
    await c.ok('POST', `/public/drop-uploads/${u.id}/complete`);
  }
  return d;
}
const status = (d) => guest.ok('GET', `/public/drops/${d.token}/scan`);
const settled = (d) => until(async () => { const s = await status(d); return !s.waiting && s; });
const down = (d, body) => guest('POST', `/public/drops/${d.token}/download`, body);
const set = (o) => admin.ok('PUT', '/admin/drops/settings', { mode: 'all', maxMb: 500, totalGb: 1, days: 7, perDay: 100, ...o });

test('đang quét thì chưa tải được, sạch thì tải được', async () => {
  C.delay = 1200;
  const d = await send(guest, [['a.txt', 'sạch']]);
  const v = await guest.ok('GET', `/public/drops/${d.token}`);
  assert.equal(v.files[0].scan, 'wait');
  for (const b of [{ file: v.files[0].id }, { zip: true }]) assert.equal((await down(d, b)).status, 409);
  C.delay = 0;
  assert.deepEqual(await settled(d), { total: 1, waiting: 0, bad: 0, clean: 1 });
  assert.equal(await (await fetch((await down(d, { file: v.files[0].id })).body.url)).text(), 'sạch');
});

test('file có virus bị chặn, ZIP chỉ gồm file sạch, báo quản trị và người gửi', async () => {
  const big = Buffer.concat([Buffer.alloc(33 * 1024 ** 2, 1), Buffer.from('VIRUS-THU')]);
  const d = await send(user, [['sach.txt', 'ok'], ['xau.png', 'VIRUS-THU'], ['lon.bin', big], ['nen.zip', 'QUA-LON']]);
  assert.equal((await settled(d)).bad, 3);
  const { files } = await guest.ok('GET', `/public/drops/${d.token}`);
  assert.deepEqual(files.map((f) => f.scan), ['clean', 'bad', 'bad', 'bad']);
  assert.equal(files[1].thumb, undefined);
  for (const f of files.slice(1)) assert.equal((await down(d, { file: f.id })).status, 403);
  const zip = Buffer.from(await (await fetch(S.url + (await down(d, { zip: true })).body.url)).arrayBuffer());
  assert.ok(zip.includes(Buffer.from('sach.txt')));
  for (const n of ['xau.png', 'lon.bin', 'nen.zip']) assert.equal(zip.includes(Buffer.from(n)), false, n);
  assert.ok((await admin.ok('GET', '/notifications')).some((n) => /Đã chặn/.test(n.title)));
  assert.ok((await user.ok('GET', '/notifications')).some((n) => /bị chặn/.test(n.title)));

  const { list: [x], bad } = await admin.ok('GET', '/admin/drops?scan=bad');
  assert.equal(bad, 3); assert.equal(x.bad, 3);
  assert.equal((await admin('POST', `/admin/drops/${x.id}/open`, { file: files[1].id })).status, 409);
  assert.equal((await user('POST', `/admin/drops/${x.id}/scan`, { file: files[1].id, allow: true })).status, 403);
  await admin.ok('POST', `/admin/drops/${x.id}/scan`, { file: files[1].id, allow: true });
  assert.equal((await down(d, { file: files[1].id })).status, 200);
  await admin.ok('POST', `/admin/drops/${x.id}/scan`, { file: files[1].id });
  assert.equal((await settled(d)).bad, 3);
});

test('không tráo được file sau khi đã quét', async () => {
  const d = await send(guest, [['a.txt', 'an toàn!!']]);
  await settled(d);
  await fetch(d.urls[0], { method: 'PUT', body: 'VIRUS-THUxx'.slice(0, Buffer.byteLength('an toàn!!')) });
  const [f] = (await guest.ok('GET', `/public/drops/${d.token}`)).files;
  assert.equal(await (await fetch((await down(d, { file: f.id })).body.url)).text(), 'an toàn!!');
});

test('ClamAV tắt thì file chờ, bật lại thì quét tiếp', async () => {
  C.on = false;
  const d = await send(guest, [['a.txt', 'chờ']]);
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal((await status(d)).waiting, 1);
  assert.equal((await admin.ok('GET', '/admin/drops')).scan.info, null);
  C.on = true;
  assert.equal((await settled(d)).clean, 1);
  assert.equal((await admin.ok('GET', '/admin/drops')).scan.info.version, '1.5.5');
});

test('tắt quét thì tải ngay, bật lại thì quét file cũ', async () => {
  await set({ scan: false });
  assert.equal((await guest.ok('GET', '/config')).drops.scan, false);
  const d = await send(guest, [['a.txt', 'VIRUS-THU']]);
  assert.equal((await down(d, { file: d.files[0] })).status, 200);
  await set({ scan: true });
  assert.equal((await settled(d)).bad, 1);
  assert.equal((await down(d, { file: d.files[0] })).status, 403);
  await set({ maxMb: 5000, totalGb: 100 });
  assert.equal((await guest('POST', '/public/drops', { files: [{ name: 'to', size: 2001 * 1024 ** 2 }] })).status, 413);
});
