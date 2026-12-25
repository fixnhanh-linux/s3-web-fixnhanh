import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { client, fakeClamd, startStack, until } from './helpers.js';

let S, C, admin, k, guest, box;
before(async () => {
  C = await fakeClamd();
  S = await startStack({ scan: 1, env: C.env });
  [admin, k, guest] = [1, 2, 3].map(() => client(S.url));
  await admin.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
  await k.ok('POST', '/register', { email: 'nam@test.local', name: 'Nam', password: 'password-n' });
  await k.ok('POST', '/buckets', { name: 'kho-nam' });
  box = await mk({ title: 'Nộp bài', prefix: 'nop' });
});
after(async () => { await S?.stop(); C?.close(); });
const mk = async (o) => (await k.ok('POST', '/boxes', { bucket: 'kho-nam', ...o })).url.split('/').pop();
async function send(token, name, body, finish = true) {
  body = Buffer.from(body);
  const u = await guest.ok('POST', `/public/boxes/${token}/uploads`, { name, size: body.length, type: 'text/plain' });
  if (u.url) await fetch(u.url, { method: 'PUT', body, headers: { 'content-type': 'text/plain' } });
  else for (let n = 1; n <= u.parts; n++) await fetch((await guest.ok('GET', `/public/box-uploads/${u.id}/part/${n}`)).url, { method: 'PUT', body: body.subarray((n - 1) * u.partSize, n * u.partSize) });
  if (finish) await guest.ok('POST', `/public/box-uploads/${u.id}/complete`);
  return u;
}
const files = async (p = 'nop/') => (await k.ok('GET', `/buckets/kho-nam/objects?prefix=${encodeURIComponent(p)}`)).files.map((f) => f.key);
const held = (scan) => k.ok('GET', '/box-files').then((l) => l.filter((f) => f.scan === scan));
const idle = () => until(async () => !(await held('wait')).length);
const received = async (title) => (await k.ok('GET', '/boxes')).find((b) => b.title === title).received;
const scanSet = (scan) => admin.ok('PUT', '/admin/drops/settings', { mode: 'all', maxMb: 500, totalGb: 1, days: 7, perDay: 100, scan });

test('file chỉ vào kho sau khi quét sạch, vẫn giữ chỗ dung lượng', async () => {
  C.delay = 1200;
  const u = await send(box, 'bai.txt', 'bài làm');
  assert.deepEqual(await files(), []);
  assert.equal((await held('wait')).length, 1);
  assert.equal((await k.ok('GET', '/me')).usage.pending, Buffer.byteLength('bài làm'));
  // Tráo bằng nội dung khác cùng độ dài: MinIO nhận, nhưng kho của khách phải giữ bản đã quét.
  assert.equal((await fetch(u.url, { method: 'PUT', body: 'x'.repeat(Buffer.byteLength('bài làm')) })).status, 200);
  await idle(); C.delay = 0;
  const [key] = await files();
  assert.match(key, /^nop\/bai-.+\.txt$/);
  const { url } = await k.ok('GET', `/buckets/kho-nam/url?key=${encodeURIComponent(key)}`);
  assert.equal(await (await fetch(url)).text(), 'bài làm');
  assert.ok((await k.ok('GET', '/notifications')).some((n) => /có file mới/.test(n.title)));
  assert.equal(await received('Nộp bài'), 1);
  assert.equal((await k.ok('GET', '/me')).usage.pending, 0);
});

test('file có virus không vào kho, chủ hộp và quản trị thấy, cho qua khi báo nhầm', async () => {
  await send(box, 'xau.exe', 'VIRUS-THU');
  await send(box, 'lon.bin', Buffer.concat([Buffer.alloc(33 * 1024 ** 2, 1), Buffer.from('VIRUS-THU')]));
  await idle();
  assert.equal((await files()).length, 1);
  const bad = await held('bad');
  assert.equal(bad.length, 2);
  assert.equal(await received('Nộp bài'), 1);
  assert.equal((await k.ok('GET', '/me')).usage.pending, 0);
  for (const c of [k, admin]) assert.ok((await c.ok('GET', '/notifications')).some((n) => /Đã chặn file gửi vào hộp/.test(n.title)));
  const small = bad.find((f) => f.name.startsWith('xau'));
  for (const [m, p] of [['GET', ''], ['POST', `/${small.id}`], ['DELETE', `/${small.id}`]]) {
    const b = m === 'GET' ? undefined : { allow: true };
    assert.equal((await k(m, `/admin/box-files${p}`, b)).status, 403);
    assert.equal((await guest(m, `/admin/box-files${p}`, b)).status, 401);
  }
  assert.equal((await guest('GET', '/box-files')).status, 401);
  assert.equal((await admin('DELETE', `/box-files/${small.id}`)).status, 404);
  await admin.ok('POST', `/admin/box-files/${small.id}`, {});
  await idle();
  assert.equal((await held('bad')).length, 2);
  await admin.ok('POST', `/admin/box-files/${small.id}`, { allow: true });
  assert.ok((await files()).some((f) => f.includes('xau-')));
  await k.ok('DELETE', `/box-files/${(await held('bad'))[0].id}`);
  assert.equal((await k.ok('GET', '/box-files')).length, 0);
});

test('ClamAV tắt thì chờ; xoá hộp giữa chừng không mất file đã gửi', async () => {
  C.on = false;
  const t = await mk({ title: 'Tạm', prefix: 'tam', maxFiles: 1 });
  await send(t, 'a.txt', 'aaa');
  assert.equal((await guest('POST', `/public/boxes/${t}/uploads`, { name: 'b', size: 1 })).status, 410);
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal((await held('wait')).length, 1);
  await k.ok('DELETE', `/boxes/${(await k.ok('GET', '/boxes')).find((b) => b.title === 'Tạm').id}`);
  C.on = true; await idle();
  assert.equal((await files('tam/')).length, 1);
});

test('tắt quét: file đang chờ được chuyển, file mới vào thẳng; khách tự tải lên không bị quét', async () => {
  C.on = false;
  await send(box, 'cho.txt', 'x');
  await scanSet(false); await idle();
  await send(box, 'thang.txt', 'x');
  assert.equal((await files()).filter((f) => /cho-|thang-/.test(f)).length, 2);
  C.on = true; await scanSet(true);
  const seen = C.seen;
  await k.upload('kho-nam', 'tu-tai.txt', 'VIRUS-THU');
  assert.ok((await files('')).includes('tu-tai.txt'));
  assert.equal(C.seen, seen);
});

test('xoá bucket và tài khoản dọn luôn khu cách ly', async () => {
  await send(box, 'xau.exe', 'VIRUS-THU'); await idle();
  assert.equal((await held('bad')).length, 1);
  await k.ok('DELETE', '/buckets/kho-nam', { confirm: 'kho-nam' });
  assert.equal((await k.ok('GET', '/box-files')).length, 0);
  assert.deepEqual(await admin.ok('GET', '/admin/box-files'), []);
  assert.equal(/TypeError|SqliteError|ERR_/.test(S.output()), false, S.output());
});
