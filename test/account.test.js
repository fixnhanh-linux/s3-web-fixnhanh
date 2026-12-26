import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { client, startStack, until } from './helpers.js';
import { totp } from '../server/util.js';

let S;
before(async () => { S = await startStack({ smtp: true, scan: 1 }); });
after(() => S?.stop());
const link = (type) => until(() => S.mails.map((m) => m.match(new RegExp(`/${type}/([\\w-]+)`))?.[1]).filter(Boolean).at(-1));

test('đăng ký qua email, 2FA, quên mật khẩu', async () => {
  const u = client(S.url);
  assert.ok((await u.ok('POST', '/register', { email: 'U@Test.local', name: 'U', password: 'password-u' })).needVerify);
  assert.equal((await u('POST', '/login', { email: 'u@test.local', password: 'password-u' })).status, 403);
  await until(() => S.mails.length >= 2);
  const token = await link('verify');
  await u.ok('POST', '/verify', { token });
  assert.equal((await u('POST', '/verify', { token })).status, 400);
  await u.ok('POST', '/login', { email: 'u@test.local', password: 'password-u' });

  const { secret } = await u.ok('POST', '/me/2fa/setup');
  assert.equal((await u('POST', '/me/2fa/enable', { code: '000' })).status, 400);
  await u.ok('POST', '/me/2fa/enable', { code: totp(secret) });
  const v = client(S.url);
  assert.ok((await v.ok('POST', '/login', { email: 'u@test.local', password: 'password-u' })).need2fa);
  assert.equal((await v.ok('GET', '/me')).user, null);
  assert.equal((await v('POST', '/login', { email: 'u@test.local', password: 'password-u', code: 'abcdef' })).status, 401);
  await v.ok('POST', '/login', { email: 'u@test.local', password: 'password-u', code: totp(secret) });
  assert.equal((await v.ok('GET', '/me/sessions')).length, 2);

  await v.ok('POST', '/forgot', { email: 'u@test.local' });
  await v.ok('POST', '/forgot', { email: 'khong-co@test.local' });
  await v.ok('POST', '/reset', { token: await link('reset'), password: 'password-moi' });
  assert.equal((await u.ok('GET', '/me')).user, null);
  await u.ok('POST', '/login', { email: 'u@test.local', password: 'password-moi', code: totp(secret) });
  assert.equal((await u('POST', '/me/delete', { password: 'sai' })).status, 403);
  await u.ok('POST', '/me/delete', { password: 'password-moi' });
  assert.equal((await u('POST', '/login', { email: 'u@test.local', password: 'password-moi' })).status, 401);
});

test('phân quyền, CSRF, giới hạn thử mật khẩu, đóng đăng ký', async () => {
  const guest = client(S.url), admin = client(S.url);
  assert.equal((await guest('GET', '/buckets')).status, 401);
  assert.equal((await guest('GET', '/admin/users')).status, 401);
  await admin.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
  assert.equal((await admin('POST', '/logout', {}, { 'x-requested-with': '' })).status, 403);
  await admin.ok('PUT', '/admin/settings', { site_name: 'Kho thử', registration: false, announcement: 'Xin chào', color: 'do' });
  assert.equal((await admin('PUT', '/admin/settings', { site_name: 'x', color: 'constructor' })).status, 400);
  assert.equal((await guest.ok('GET', '/config')).color.name, 'Đỏ');
  assert.match(await (await fetch(`${S.url}/icon.svg`)).text(), /#a81c2b/);
  assert.equal((await guest.ok('GET', '/config')).siteName, 'Kho thử');
  assert.equal((await guest('POST', '/register', { email: 'z@test.local', name: 'Z', password: 'password-z' })).status, 403);
  await admin.ok('GET', '/admin/stats'); await admin.ok('GET', '/admin/logs'); await admin.ok('GET', '/admin/buckets');
  // Hai cổng đăng nhập: khách không vào được cổng quản trị, sai mật khẩu thì không lộ quyền.
  await admin.ok('PUT', '/admin/settings', { site_name: 'Kho thử', registration: true });
  await guest.ok('POST', '/register', { email: 'khach@test.local', name: 'K', password: 'password-k' });
  const id = (await admin.ok('GET', '/admin/users?q=khach')).users[0].id;
  await admin.ok('PATCH', `/admin/users/${id}`, { verified: true });
  const k = client(S.url), at = (email, password, portal) => k('POST', '/login', { email, password, portal });
  assert.equal((await at('khach@test.local', 'sai', 'admin')).status, 401);
  assert.equal((await at('khach@test.local', 'password-k', 'admin')).status, 403);
  assert.equal((await k.ok('GET', '/me')).user, null);
  assert.equal((await at('khach@test.local', 'password-k', 'user')).body.role, 'user');
  assert.equal((await k('GET', '/admin/stats')).status, 403);
  assert.equal((await client(S.url)('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1', portal: 'admin' })).body.role, 'admin');
  // Nhập từ URL phải chặn mọi địa chỉ nội bộ.
  await admin.ok('POST', '/buckets', { name: 'kho-admin' });
  for (const url of ['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://169.254.169.254/latest', 'http://10.0.0.5/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://example.com:9000/', 'file:///etc/passwd', 'http://a:b@example.com/', 'linh tinh'])
    assert.equal((await admin('POST', '/imports', { bucket: 'kho-admin', url })).status, 400, url);
  const j = await admin.ok('POST', '/imports', { bucket: 'kho-admin', url: 'http://localhost/x' });
  assert.match(await until(async () => (await admin.ok('GET', '/imports')).find((x) => x.id === j.id).error), /không được phép/);
  let last;
  // localhost có lúc là IPv4, có lúc là IPv6; mỗi địa chỉ được sai 10 lần.
  for (let i = 0; i < 22 && last?.status !== 429; i++) last = await guest('POST', '/login', { email: 'admin@test.local', password: 'sai' });
  assert.equal(last.status, 429);
});

test('trang web mở được ở mọi đường dẫn', async () => {
  for (const p of ['/', '/login', '/b/ten-bucket', '/s/abc', '/admin/users']) {
    const r = await fetch(S.url + p);
    assert.equal(r.status, 200, p);
    assert.match(await r.text(), /<div id="app">/);
  }
  assert.equal((await fetch(`${S.url}/api/khong-co`, { headers: { cookie: '' } })).status, 401);
});

test('cài được thành app: manifest, icon PNG, service worker', async () => {
  const get = (p) => fetch(S.url + p);
  const m = await (await get('/manifest.webmanifest')).json();
  assert.equal(m.display, 'standalone');
  for (const i of m.icons.filter((x) => x.type === 'image/png')) {
    const b = Buffer.from(await (await get(i.src)).arrayBuffer());
    assert.equal(b.toString('latin1', 1, 4), 'PNG');
    assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes);
  }
  assert.equal((await get('/icon-full-180.png')).status, 200);
  const f = await get('/tai/iphone.mobileconfig'), x = await f.text(); assert.match(f.headers.get('content-type'), /^application\/x-apple-aspen-config/); assert.equal(f.headers.get('content-disposition'), null);
  assert.match(x, /<key>PayloadType<\/key><string>com\.apple\.webClip\.managed<\/string>/); assert.ok(x.includes(`<key>URL</key><string>${S.url}/</string>`)); assert.equal(Buffer.from(/<data>(.*?)<\/data>/s.exec(x)[1], 'base64').toString('latin1', 1, 4), 'PNG');
  const ids = [...x.matchAll(/PayloadUUID<\/key><string>([^<]+)/g)].map((m) => m[1]); assert.equal(new Set(ids).size, 2); assert.ok(ids.every((i) => /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(i))); assert.equal(await (await get('/tai/iphone.mobileconfig')).text(), x);
  S.sql("INSERT OR REPLACE INTO settings(k,v) VALUES('site_name','A & <B>')"); const y = await (await get('/tai/iphone.mobileconfig')).text(); assert.ok(y.includes('A &amp; &lt;B&gt;') && !y.includes('<B>'));
  const src = await (await get('/tai/iphone.json')).json(), v = src.apps[0].versions[0], ipa = await get('/tai/fixnhanh-s3.ipa'), body = Buffer.from(await ipa.arrayBuffer());
  assert.equal(src.apps[0].bundleIdentifier, 'vn.fixnhanh.s3'); assert.match(v.version, /^\d+(\.\d+)+$/); assert.equal(v.downloadURL, `${S.url}/tai/fixnhanh-s3.ipa`); assert.equal(v.size, body.length); assert.equal(body.toString('latin1', 0, 2), 'PK');
  const sw = await (await get('/sw.js')).text();
  for (const f of JSON.parse(/SHELL = (\[.*?\])/s.exec(sw)[1].replaceAll("'", '"'))) assert.ok((await get(f)).ok && (f === '/' || !(await get(f)).headers.get('content-type').includes('html')), `${f} phải tồn tại để lưu sẵn`);
});
