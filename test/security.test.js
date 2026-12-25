import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { client, fakeClamd, startStack, until } from './helpers.js';

let st, av;
const from = (ip) => { const c = client(st.url); const f = (m, p, b) => c(m, p, b, { 'x-forwarded-for': ip }); f.ok = async (...a) => { const r = await f(...a); assert.equal(r.status, 200, `${a[1]} ${JSON.stringify(r.body)}`); return r.body; }; return f; };
const after_ = (ms, fn) => new Promise((r) => setTimeout(r, ms)).then(fn);
async function send(c, text, extra = {}) {
  const d = await c.ok('POST', '/public/drops', { files: [{ name: 'thu.txt', size: text.length }], ...extra });
  const u = await c.ok('POST', `/public/drop-uploads/${d.files[0]}/begin`, { type: 'text/plain' });
  const put = (t) => fetch(u.url, { method: 'PUT', body: t, headers: { 'content-type': 'text/plain' } });
  await put(text);
  return { ...d, id: d.files[0], put };
}
before(async () => { av = await fakeClamd(); st = await startStack({ env: { ...av.env, TRUST_PROXY: '1' } }); });
after(async () => { await st?.stop(); av?.close(); });

test('không chiếm được kho hệ thống trong lúc xin tạo bucket trùng tên', async () => {
  const d = await send(from('1.1.1.1'), 'rieng tu', { password: 'mat-khau' });
  await from('1.1.1.1').ok('POST', `/public/drop-uploads/${d.id}/complete`);
  const x = from('1.1.1.2');
  await x.ok('POST', '/register', { email: 'x@test.local', name: 'X', password: 'matkhau-dai-1' });
  for (let i = 0; i < 10; i++) {
    const [made, ...got] = await Promise.all([x('POST', '/buckets', { name: ' he-thong-gui-nhanh ' }), ...Array.from({ length: 24 }, (_, n) => after_(n / 2, () => x('GET', `/buckets/he-thong-gui-nhanh/url?key=${d.token}/thu.txt`)))]);
    assert.equal(made.status, 409);
    assert.ok(got.every((r) => r.status === 404));
  }
  // Xin nhiều bucket cùng lúc không vượt được giới hạn gói, và chỉ một người được tên trùng.
  const max = (await x.ok('GET', '/me')).plan.max_buckets;
  const many = await Promise.all(Array.from({ length: max + 4 }, (_, i) => x('POST', '/buckets', { name: `song-song-${i}` })));
  assert.equal(many.filter((r) => r.status === 200).length, max);
});

test('đổi địa chỉ IPv6 trong cùng mạng hay gửi dồn cũng không đoán được nhiều mật khẩu hơn', async () => {
  const s = from('1.1.1.3'), d = await send(s, 'abc', { password: 'dung-roi' });
  await s.ok('POST', `/public/drop-uploads/${d.id}/complete`);
  const guess = (ip, password) => from(ip)('POST', `/public/drops/${d.token}/open`, { password });
  const v6 = [];
  for (let i = 1; i <= 15; i++) v6.push((await guess(`2001:db8:1:2::${i}`, 'sai')).status);
  assert.equal(v6.filter((x) => x === 403).length, 10);
  const all = await Promise.all(Array.from({ length: 40 }, () => guess('1.1.1.4', 'sai')));
  assert.equal(all.filter((r) => r.status === 403).length, 10);
  for (let i = 0; i < 12; i++) assert.equal((await guess('1.1.1.5', 'dung-roi')).status, 200);
});

test('báo xong nhiều lần cùng lúc không tráo được file sau khi quét', async () => {
  const good = 'A'.repeat(20) + 'sach     ', bad = 'A'.repeat(20) + 'VIRUS-THU';
  for (let n = 0; n < 12; n++) {
    const c = from(`1.2.${n}.1`), d = await send(c, good);
    await Promise.all([...Array.from({ length: 6 }, (_, i) => after_(i * 3, () => c('POST', `/public/drop-uploads/${d.id}/complete`))), ...Array.from({ length: 8 }, (_, i) => after_(i * 3, () => d.put(bad)))]);
    const v = await until(async () => { const r = await c.ok('GET', `/public/drops/${d.token}/scan`); return r.total && !r.waiting && r; });
    if (!v.clean) continue;
    const { files } = await c.ok('GET', `/public/drops/${d.token}`);
    const { url } = await c.ok('POST', `/public/drops/${d.token}/download`, { file: files[0].id });
    assert.equal(await (await fetch(url)).text(), good);
  }
});

test('người lạ nhập sai liên tục không khoá được đăng nhập của chủ tài khoản', async () => {
  const login = (ip, password) => from(ip)('POST', '/login', { email: 'admin@test.local', password });
  assert.equal((await login('1.3.1.1', 'admin-pass-1')).status, 200);
  const bad = [];
  for (let i = 0; i < 12; i++) bad.push((await login('1.3.1.2', 'sai')).status);
  assert.deepEqual(bad.slice(-2), [429, 429]);
  assert.equal((await login('1.3.1.1', 'admin-pass-1')).status, 200);
  assert.equal((await login('1.3.1.3', 'admin-pass-1')).status, 429);
});

test('trang https: phiên đăng nhập có tiền tố __Host- và bắt buộc HTTPS', async () => {
  const s = await startStack({ env: { APP_URL: 'https://kho.test' } });
  try {
    const r = await fetch(`${s.url}/api/login`, { method: 'POST', headers: { 'x-requested-with': 'app', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@test.local', password: 'admin-pass-1' }) });
    const set = r.headers.get('set-cookie'), pair = set.split(';')[0], token = pair.split('=')[1];
    assert.match(set, /^__Host-sid=.*Path=\/;.*HttpOnly; Secure/);
    assert.ok(r.headers.get('strict-transport-security'));
    const me = async (cookie) => (await (await fetch(`${s.url}/api/me`, { headers: { cookie } })).json()).user;
    assert.ok(await me(pair));
    assert.ok(await me(`sid=${token}; ${pair}`), 'app Windows gửi cả hai tên');
    assert.equal(await me(`sid=${token}`), null);
  } finally { await s.stop(); }
});
