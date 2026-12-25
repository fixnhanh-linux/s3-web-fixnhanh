import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { client, startStack, until } from './helpers.js';

let S, admin, user, guest;
before(async () => {
  S = await startStack({ scan: 1 });
  [admin, user, guest] = [1, 2, 3].map(() => client(S.url));
  await admin.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
  await user.ok('POST', '/register', { email: 'nam@test.local', name: 'Nam', password: 'password-n' });
});
after(() => S?.stop());
const cfg = (o = {}) => admin.ok('PUT', '/admin/drops/settings', { mode: 'all', maxMb: 100, totalGb: 1, days: 7, perDay: 100, ...o });
async function send(c, files, opts = {}) {
  const d = await c.ok('POST', '/public/drops', { files: files.map(([name, body]) => ({ name, size: Buffer.byteLength(body) })), ...opts });
  for (const [i, [, body]] of files.entries()) {
    const u = await c.ok('POST', `/public/drop-uploads/${d.files[i]}/begin`, { type: 'text/plain' });
    if (u.url) assert.equal((await fetch(u.url, { method: 'PUT', body, headers: { 'Content-Type': u.type } })).status, 200);
    else for (let n = 1; n <= u.parts; n++) assert.equal((await fetch((await c.ok('GET', `/public/drop-uploads/${u.id}/part/${n}`)).url, { method: 'PUT', body: body.subarray((n - 1) * u.partSize, n * u.partSize) })).status, 200);
    await c.ok('POST', `/public/drop-uploads/${u.id}/complete`);
  }
  return d;
}
const text = async (url) => (await fetch(new URL(url, S.url))).text();

test('khách gửi không cần tài khoản, người nhận tải từng file và ZIP', async () => {
  const d = await send(guest, [['báo cáo.txt', 'một'], ['báo cáo.txt', 'hai'], ['../x/trang.html', '<script>1</script>']], { note: 'Gửi bạn' });
  assert.equal(d.url, `${S.url}/g/${d.token}`);
  const v = await user.ok('GET', `/public/drops/${d.token}`);
  assert.deepEqual(v.files.map((f) => f.name), ['báo cáo.txt', 'báo cáo (2).txt', 'trang.html']);
  assert.equal(v.note, 'Gửi bạn');
  assert.equal(JSON.stringify(v).includes('127.0.0.1'), false);
  const got = async (body) => (await user.ok('POST', `/public/drops/${d.token}/download`, body)).url;
  assert.equal(await text(await got({ file: v.files[1].id })), 'hai');
  const html = await fetch(await got({ file: v.files[2].id }));
  assert.match(html.headers.get('content-disposition'), /^attachment/);
  const zip = Buffer.from(await (await fetch(new URL(await got({ zip: true }), S.url))).arrayBuffer());
  assert.equal(zip.subarray(0, 2).toString(), 'PK');
  assert.ok(zip.includes(Buffer.from('trang.html')));
});

test('file lớn chia phần', async () => {
  const big = Buffer.alloc(34 * 1024 ** 2, 7);
  const d = await send(guest, [['to.bin', big]]);
  const v = await guest.ok('GET', `/public/drops/${d.token}`);
  const { url } = await guest.ok('POST', `/public/drops/${d.token}/download`, { file: v.files[0].id });
  assert.ok(Buffer.from(await (await fetch(url)).arrayBuffer()).equals(big));
});

test('mật khẩu, giới hạn lượt tải, chưa tải xong', async () => {
  const d = await send(guest, [['mat.txt', 'bí mật']], { password: 'mo-ra', maxDownloads: 1 });
  assert.deepEqual(await user.ok('GET', `/public/drops/${d.token}`), { needPassword: true });
  assert.equal((await user('POST', `/public/drops/${d.token}/download`, { zip: true })).status, 403);
  const v = await user.ok('POST', `/public/drops/${d.token}/open`, { password: 'mo-ra' });
  const body = { password: 'mo-ra', file: v.files[0].id };
  assert.equal(await text((await user.ok('POST', `/public/drops/${d.token}/download`, body)).url), 'bí mật');
  assert.equal((await user('POST', `/public/drops/${d.token}/download`, body)).status, 410);
  const half = await guest.ok('POST', '/public/drops', { files: [{ name: 'a', size: 5 }] });
  assert.equal((await user('GET', `/public/drops/${half.token}`)).status, 404);
  const u = await guest.ok('POST', `/public/drop-uploads/${half.files[0]}/begin`, {});
  assert.notEqual((await fetch(u.url, { method: 'PUT', body: 'dài hơn đã khai' })).status, 200);
  assert.equal((await guest('POST', `/public/drop-uploads/${half.files[0]}/complete`)).status, 409);
});

test('chỉ người gửi mới gỡ được', async () => {
  const d = await send(guest, [['g.txt', 'x']]);
  assert.equal((await user('DELETE', `/public/drops/${d.token}`, {})).status, 403);
  await guest.ok('DELETE', `/public/drops/${d.token}`, { manage: d.manage });
  assert.equal((await user('GET', `/public/drops/${d.token}`)).status, 404);
  const mine = await send(user, [['u.txt', 'x']]);
  assert.equal((await user.ok('GET', '/drops'))[0].token, mine.token);
  assert.equal((await guest('GET', '/drops')).status, 401);
  assert.equal((await user.ok('GET', '/me')).usage.bytes, 0);
  await user.ok('DELETE', `/public/drops/${mine.token}`, {});
  assert.equal((await user('POST', '/buckets', { name: 'he-thong-gui-nhanh' })).status, 409);
});

test('quản trị: phân quyền, tìm, mở, chặn IP, giới hạn, báo cáo, xoá', async () => {
  const d = await send(guest, [['hoa-don.pdf', '%PDF']]);
  const { list, used } = await admin.ok('GET', '/admin/drops?q=hoa-don');
  assert.equal(list.length, 1); assert.ok(used > 0);
  const id = list[0].id;
  for (const [m, p, b] of [['GET', ''], ['GET', `/${id}`], ['PUT', '/settings', {}], ['POST', '/remove', { ids: [id] }], ['POST', `/${id}/open`, {}], ['POST', `/${id}/block`, { on: true }]]) {
    assert.equal((await user(m, `/admin/drops${p}`, b)).status, 403, `${m} ${p}`);
    assert.equal((await guest(m, `/admin/drops${p}`, b)).status, 401, `${m} ${p}`);
  }
  const { files } = await admin.ok('GET', `/admin/drops/${id}`);
  assert.equal(await text((await admin.ok('POST', `/admin/drops/${id}/open`, { file: files[0].id })).url), '%PDF');

  const small = { files: [{ name: 'a', size: 1 }] };
  await admin.ok('POST', `/admin/drops/${id}/block`, { on: true });
  assert.equal((await guest('POST', '/public/drops', small)).status, 403);
  await admin.ok('POST', `/admin/drops/${id}/block`, { on: false });
  await cfg({ maxMb: 1 });
  assert.equal((await guest('POST', '/public/drops', { files: [{ name: 'a', size: 600000 }, { name: 'b', size: 600000 }] })).status, 413);
  await cfg({ days: 1 });
  assert.equal((await guest('POST', '/public/drops', { ...small, hours: 48 })).status, 400);
  await cfg({ mode: 'users' });
  assert.equal((await guest('POST', '/public/drops', small)).status, 401);
  assert.equal((await user('POST', '/public/drops', small)).status, 200);
  await cfg({ mode: 'off' });
  assert.equal((await user('POST', '/public/drops', small)).status, 403);
  await cfg({ perDay: 1 });
  assert.equal((await guest('POST', '/public/drops', small)).status, 429);
  await cfg();

  await user.ok('POST', `/public/drops/${d.token}/report`, { reason: 'File lừa đảo' });
  const [rep] = await admin.ok('GET', '/admin/reports');
  assert.ok(rep.is_drop && rep.live);
  await admin.ok('POST', `/admin/reports/${rep.id}`, { removeShare: true });
  assert.equal((await user('GET', `/public/drops/${d.token}`)).status, 404);
  const all = await admin.ok('GET', '/admin/drops');
  await admin.ok('POST', '/admin/drops/remove', { ids: all.list.map((x) => x.id) });
  assert.equal((await admin.ok('GET', '/admin/drops')).used, 0);
});

test('hết hạn thì không mở được và file bị xoá thật', async () => {
  const d = await send(guest, [['cu.txt', 'x']]);
  const v = await guest.ok('GET', `/public/drops/${d.token}`);
  const { url } = await guest.ok('POST', `/public/drops/${d.token}/download`, { file: v.files[0].id });
  S.sql('UPDATE drops SET expires_at=1 WHERE token=?', d.token);
  assert.notEqual((await guest('GET', `/public/drops/${d.token}`)).status, 200);
  await until(async () => (await fetch(url)).status === 404);
  assert.equal(/drop.*(Error|error)/.test(S.output()), false, S.output());
});
