import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { client, freePort, startStack, until } from './helpers.js';

/* Chống phá: gửi dồn dập từ nhiều địa chỉ giả (X-Forwarded-For, như Cloudflare gửi tới) và xem trang chặn đúng ai. */
let st, ad, hub, dir; const sent = [];
const from = (ip, p = '/api/config', h = {}) => fetch(st.url + p, { headers: { 'x-forwarded-for': ip, ...h } }).then(async (r) => { const t = await r.text(); return { status: r.status, text: t, retry: r.headers.get('retry-after') }; });
const many = async (n, fn) => { const out = []; for (let i = 0; i < n; i += 25) out.push(...await Promise.all(Array.from({ length: Math.min(25, n - i) }, (_, j) => fn(i + j)))); return out; };
const G = (q = '') => ad.ok('GET', `/admin/guard${q}`), set = (o) => ad.ok('PUT', '/admin/guard', { mode: 'block', max: 100, bad: 30, total: 100000, safe: '', ...o });
before(async () => {
  hub = http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)).on('end', () => { sent.push(JSON.parse(b).message); r.setHeader('content-type', 'application/json'); r.end('{}'); }); }); await new Promise((r) => hub.listen(0, r)); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-chan-')); fs.chmodSync(dir, 0o777);
  st = await startStack({ env: { TRUST_PROXY: '1', GUARD_TICK_MS: '500', GUARD_CALM_MS: '1500', GUARD_DIR: dir, NTFY_URL: `http://127.0.0.1:${hub.address().port}` } }); ad = client(st.url); await ad.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
});
after(async () => { hub?.close(); await st?.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('địa chỉ gửi dồn dập bị chặn, địa chỉ khác vẫn vào được; bỏ chặn được', async () => {
  await set({}); const l = await many(200, () => from('203.0.113.9', '/api/config', { 'cf-ipcountry': 'VN' })); assert.equal(l[0].status, 200); const no = l.at(-1); assert.equal(no.status, 403); assert.match(no.text, /tạm bị chặn/); assert.ok(Number(no.retry) > 800 && Number(no.retry) <= 900); assert.equal((await from('203.0.113.9', '/')).status, 403); assert.equal((await from('203.0.113.10')).status, 200);
  const g = await until(async () => { const x = await G(); return x.day.blocked > 0 && x; }); assert.deepEqual([g.blocks.length, g.blocks[0].ip, g.blocks[0].auto, g.blocks[0].times], [1, '203.0.113.9', 1, 1]); assert.equal(g.top.find((x) => x.ip === '203.0.113.9').cc, 'VN'); assert.ok(g.events.some((e) => e.kind === 'chan' && e.ip === '203.0.113.9')); assert.equal(g.attack, null); assert.ok(g.series.length === 60 && g.series.at(-1)[1] + g.series.at(-2)[1] >= 200);
  await ad.ok('POST', '/admin/guard/unblock', { ip: '203.0.113.9' }); assert.equal((await from('203.0.113.9')).status, 200); await many(200, () => from('203.0.113.9')); const b = (await G()).blocks[0]; assert.equal(b.ip, '203.0.113.9');
});
test('tái phạm bị chặn lâu hơn', async () => { st.sql('UPDATE guard_blocks SET until=1'); await until(async () => (await from('203.0.113.9')).status === 200); await new Promise((r) => setTimeout(r, 600)); await many(250, () => from('203.0.113.9')); const b = (await G()).blocks[0]; assert.equal(b.times, 2); assert.ok(b.until - Date.now() > 59 * 60000); });
test('dò đường dẫn, dò mật khẩu bị chặn sớm; IPv6 tính theo dải', async () => {
  await many(60, (i) => from('198.51.100.7', `/api/khong-co-${i}`)); assert.equal((await from('198.51.100.7')).status, 403);
  await many(60, (i) => from(`2001:db8:1:2::${(i + 1).toString(16)}`, '/api/khong-co')); assert.equal((await from('2001:db8:1:2:ffff::1')).status, 403); assert.equal((await from('2001:db8:1:3::1')).status, 200); assert.ok(fs.readdirSync(path.join(dir, 'chan')).includes('198.51.100.7'));
});
test('không tự chặn: mạng nội bộ, quản trị viên, danh sách miễn; khách đăng nhập được tính nhẹ', async () => {
  await many(200, () => from('192.168.1.5')); assert.equal((await from('192.168.1.5')).status, 200);
  await set({ safe: '203.0.113.50' }); await many(200, () => from('203.0.113.50')); assert.equal((await from('203.0.113.50')).status, 200);
  const h = { 'x-forwarded-for': '203.0.113.60' }, a2 = client(st.url); await a2('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' }, h); await a2('GET', '/admin/guard', null, h); await many(200, () => from('203.0.113.60')); assert.equal((await from('203.0.113.60')).status, 200);
  const u = client(st.url), k = { 'x-forwarded-for': '203.0.113.61' }; await u('POST', '/register', { email: 'khach@test.local', name: 'Khách', password: 'matkhau-dai-1' }, k); const l = await many(250, () => u('GET', '/me', null, k)); assert.ok(l.every((x) => x.status === 200)); assert.equal((await u('GET', '/admin/guard', null, k)).status, 403); assert.equal((await from('203.0.113.70', '/api/admin/guard')).status, 401);
});
test('chặn tay: đúng địa chỉ, không chặn nhầm mình hay mạng nội bộ', async () => {
  const me = { 'x-forwarded-for': '203.0.113.80' }; for (const [b, h] of [[{ ip: 'abc', hours: 1 }], [{ ip: '1.2.3.4; rm', hours: 1 }], [{ ip: '../../a', hours: 1 }], [{ ip: ['1.2.3.4'], hours: 5 }], [{ ip: '10.0.0.1', hours: 1 }], [{ ip: '::1', hours: 1 }], [{ ip: '127.0.0.1', hours: 0 }], [{ ip: '203.0.113.80', hours: 1 }, me]]) assert.equal((await ad('POST', '/admin/guard/block', b, h)).status, 400, JSON.stringify(b));
  await ad.ok('POST', '/admin/guard/block', { ip: '203.0.113.90', hours: 0 }); assert.equal((await from('203.0.113.90')).status, 403); assert.equal((await from('203.0.113.90')).retry, null); assert.equal((await ad.ok('POST', '/admin/guard/block', { ip: '2001:DB8:9:0:1::5', hours: 24 })).ip, '2001:db8:9:0::/64'); await ad.ok('POST', '/admin/guard/unblock', { ip: '2001:db8:9:0::/64' });
  await ad.ok('PUT', '/admin/guard', { mode: 'off', max: 100, bad: 30, total: 100000, safe: '' }); assert.equal((await from('203.0.113.90')).status, 403); await many(200, () => from('203.0.113.91')); assert.equal((await from('203.0.113.91')).status, 200); await set({ mode: 'watch' }); await many(200, () => from('203.0.113.92')); assert.equal((await from('203.0.113.92')).status, 200); assert.ok((await G()).events.some((e) => e.kind === 'cao' && e.ip === '203.0.113.92'));
  const csv = await ad('GET', '/admin/guard/export'); assert.match(csv.body.toString(), /203\.0\.113\.90/); for (const o of [{ mode: 'la' }, { mode: ['off'] }, { max: 1 }, { safe: 'abc' }]) assert.equal((await ad('PUT', '/admin/guard', { mode: 'block', max: 100, bad: 30, total: 100000, safe: '', ...o })).status, 400, JSON.stringify(o));
});
test('nhiều địa chỉ cùng gửi: nhận ra đợt tấn công, siết chặt, báo điện thoại, tự hết', async () => {
  await ad.ok('POST', '/admin/push/ntfy'); await set({ total: 1200 }); const one = (i) => from(`198.18.${i % 100}.7`); const end = Date.now() + 6000; let i = 0, a = null; while (Date.now() < end && !a) { await many(100, () => one(i++)); a = (await G()).attack; } assert.ok(a, 'phải nhận ra đợt'); assert.equal((await G()).tight, true);
  await until(async () => (await G()).attack === null, 20000); const x = (await G()).attacks[0]; assert.ok(x.ended && x.peak > 1200 && x.ips > 50 && x.top.length); await until(() => sent.some((t) => /đã dừng/.test(t))); assert.ok(sent.some((t) => /đang bị gửi dồn dập/.test(t))); assert.equal((await G()).tight, false);
  await ad.ok('POST', '/admin/guard/tight', { on: true }); await many(40, () => from('203.0.113.99')); assert.equal((await from('203.0.113.99')).status, 403); await ad.ok('POST', '/admin/guard/tight', { on: false });
});
test('đường dẫn lưu lại không lộ mã liên kết', async () => { await from('203.0.113.77', `/s/${'a'.repeat(24)}?mk=bi-mat`); const t = JSON.stringify(await G()); assert.ok(!t.includes('a'.repeat(24)) && !t.includes('bi-mat')); assert.match(t, /\/s\/aaaa…/); });
test('cổng S3: Caddy ghi nhật ký, trang đọc và chặn được mà không phải khởi động lại', async () => {
  await set({}); const port = await freePort(), name = `fn-chan-${process.pid}`, file = path.join(dir, 'Caddyfile'); fs.writeFileSync(file, fs.readFileSync('deploy/Caddyfile.tunnel', 'utf8').replaceAll('minio:9000', `host.docker.internal:${new URL(st.s3Url).port}`));
  const id = execFileSync('docker', ['create', '--name', name, '--add-host', 'host.docker.internal:host-gateway', '-p', `127.0.0.1:${port}:8080`, '-v', `${dir}:/nhatky`, 'caddy:2-alpine']).toString().trim();
  try {
    execFileSync('docker', ['cp', file, `${id}:/etc/caddy/Caddyfile`], { stdio: 'ignore' }); execFileSync('docker', ['start', id]); const get = (ip, p = '/kho-la/a.txt?X-Amz-Signature=bimat') => fetch(`http://127.0.0.1:${port}${p}`, { headers: { 'cf-connecting-ip': ip } }).then(async (r) => [r.status, await r.text()]);
    await until(() => get('203.0.113.200').then(() => true, () => false)); await until(async () => (await G()).recent.some((x) => x.ip === '203.0.113.200' && x.web === 0)); await many(60, () => get('203.0.113.201')); await until(async () => (await G()).blocks.some((b) => b.ip === '203.0.113.201')); await until(async () => /tam bi chan/.test((await get('203.0.113.201'))[1])); assert.doesNotMatch((await get('203.0.113.200'))[1], /tam bi chan/); assert.equal((await from('203.0.113.201')).status, 403);
    assert.doesNotMatch(fs.readFileSync(path.join(dir, 's3.log'), 'utf8'), /bimat|Signature/); const g = await G(); assert.equal(g.s3on, true); await until(async () => (await G()).day.s3 > 50); await ad.ok('POST', '/admin/guard/unblock', { ip: '203.0.113.201' }); await until(async () => !/tam bi chan/.test((await get('203.0.113.201'))[1]));
  } finally { execFileSync('docker', ['rm', '-f', '-v', id], { stdio: 'ignore' }); }
});
