import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { client, freePort, startStack, until } from './helpers.js';

const TOKEN = `123456789:${'A'.repeat(35)}`;
const got = [], updates = [];
let api, st, ad, broken = 0;
before(async () => {
  api = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c; const body = JSON.parse(b || '{}');
    const say = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/ntfy') { got.push({ ntfy: true, ...body }); return say(200, {}); }
    if (!req.url.startsWith(`/bot${TOKEN}/`)) return say(401, { ok: false });
    if (broken-- > 0) return say(429, { ok: false, parameters: { retry_after: 1 } });
    const m = req.url.split('/').pop();
    if (m === 'getMe') return say(200, { result: { username: 'thu_bot' } });
    if (m === 'getUpdates') return say(200, { result: updates });
    got.push(body); say(200, { result: {} });
  });
  const port = await freePort(); await new Promise((r) => api.listen(port, '127.0.0.1', r));
  st = await startStack({ scan: 1, env: { TELEGRAM_API: `http://127.0.0.1:${port}`, NTFY_URL: `http://127.0.0.1:${port}/ntfy`, TRUST_PROXY: '1' } });
  ad = client(st.url); await ad.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
});
after(async () => { await st?.stop(); api?.close(); });

test('nối Telegram: sai mã bị từ chối, chỉ nhận đúng người có mã, không lộ mã bot', async () => {
  assert.equal((await ad('POST', '/admin/push/test')).status, 400);
  assert.equal((await ad('PUT', '/admin/push/telegram', { token: 'abc' })).status, 400);
  assert.equal((await ad('PUT', '/admin/push/telegram', { token: `1234567:${'B'.repeat(35)}` })).status, 400);
  await ad.ok('PUT', '/admin/push/telegram', { token: TOKEN });
  const { telegram: t } = await ad.ok('GET', '/admin/push');
  updates.push({ message: { chat: { id: 666, first_name: 'Nguoi la' }, text: '/start' } });
  assert.equal((await ad('POST', '/admin/push/telegram/link')).status, 409);
  updates.push({ message: { chat: { id: 42, first_name: 'Chu' }, text: `/start ${t.code}` } });
  await ad.ok('POST', '/admin/push/telegram/link');
  assert.equal(String(got.at(-1).chat_id), '42');
  for (const p of ['/admin/push', '/admin/settings', '/config', '/admin/logs']) assert.ok(!JSON.stringify(await ad.ok('GET', p)).includes(TOKEN), p);
  const u = client(st.url); await u.ok('POST', '/register', { email: 'khachmoi@test.local', name: 'K', password: 'matkhau-dai-1' });
  assert.equal((await u('GET', '/admin/push')).status, 403);
  assert.equal((await client(st.url)('POST', '/admin/push/ntfy')).status, 401);
  const m = await until(() => got.find((x) => x.text?.includes('Có khách mới')));
  assert.equal(m.chat_id, '42'); assert.ok(m.text.includes('kh***') && !m.text.includes('khachmoi'));
});

test('gộp tin, thử lại khi bị giới hạn, tắt từng loại, báo cáo vi phạm, đăng nhập lạ', async () => {
  got.length = 0; broken = 1;
  for (let i = 0; i < 9; i++) await client(st.url).ok('POST', '/register', { email: `n${i}@test.local`, name: 'N', password: 'matkhau-dai-1' });
  await until(() => got.length);
  assert.ok(got[0].text.split('Có khách mới').length > 5);
  await until(() => got.reduce((n, g) => n + g.text.split('Có khách mới').length - 1, 0) === 9);
  await ad.ok('PUT', '/admin/push/events', { on: ['login', 'report'] });
  got.length = 0;
  await client(st.url)('POST', '/register', { email: 'im@test.local', name: 'N', password: 'matkhau-dai-1' }, { 'x-forwarded-for': '9.9.9.8' });
  await client(st.url)('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' }, { 'x-forwarded-for': '9.9.9.9' });
  await ad.ok('POST', '/buckets', { name: 'bao-cao' }); await ad.upload('bao-cao', 'a.txt', 'x');
  const s = await ad.ok('POST', '/shares', { bucket: 'bao-cao', key: 'a.txt' });
  await ad.ok('POST', `/public/shares/${s.url.split('/').pop()}/report`, { reason: 'lừa đảo người khác' });
  const all = () => got.map((g) => g.text).join('\n');
  await until(() => all().includes('lừa đảo') && all().includes('9.9.9.9'));
  assert.ok(!all().includes('Có khách mới'));
  assert.ok((await ad.ok('GET', '/notifications')).some((n) => n.title === 'Có báo cáo vi phạm mới'));
});

test('ntfy chạy cùng lúc, gỡ Telegram thì ngừng gửi', async () => {
  await ad.ok('POST', '/admin/push/ntfy');
  const { ntfy } = await ad.ok('GET', '/admin/push');
  got.length = 0; await ad.ok('POST', '/admin/push/test');
  assert.equal(got.length, 2); assert.equal(got.find((g) => g.ntfy).topic, ntfy.topic);
  await ad.ok('DELETE', '/admin/push/telegram');
  got.length = 0; await ad.ok('POST', '/admin/push/test'); assert.equal(got.length, 1);
});

test('hộp nhận: người lạ không chiếm hết chỗ, bỏ dở 30 phút thì trả lại', async () => {
  const u = client(st.url); await u('POST', '/register', { email: 'chuhop@test.local', name: 'C', password: 'matkhau-dai-1' }, { 'x-forwarded-for': '9.9.9.7' });
  await u.ok('POST', '/buckets', { name: 'cho-hop' });
  const b = (await u.ok('POST', '/boxes', { bucket: 'cho-hop', title: 'H' })).url.split('/').pop();
  const { plan } = await u.ok('GET', '/me'), GB = 1024 ** 3, half = Math.floor(plan.quota_bytes / 2 / GB);
  const put = () => client(st.url)('POST', `/public/boxes/${b}/uploads`, { name: 'x.bin', size: GB });
  for (let i = 0; i < half; i++) assert.equal((await put()).status, 200);
  assert.equal((await put()).status, 413);
  await u.upload('cho-hop', 'cua-toi.txt', 'van tai duoc');
  assert.ok((await u.ok('GET', '/me')).usage.pending >= half * GB);
  st.sql('UPDATE uploads SET created_at=created_at-31*60000 WHERE box_id IS NOT NULL');
  await until(async () => (await u.ok('GET', '/me')).usage.pending === 0);
  assert.equal((await put()).status, 200);
});

test('proxy S3: trang web chỉ tải về, ảnh và chữ vẫn mở được', async () => {
  const port = await freePort(), name = `fn-caddy-${process.pid}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-caddy-')), file = path.join(dir, 'Caddyfile');
  fs.writeFileSync(file, fs.readFileSync('deploy/Caddyfile.tunnel', 'utf8').replaceAll('minio:9000', `host.docker.internal:${new URL(st.s3Url).port}`));
  const id = execFileSync('docker', ['create', '--name', name, '--add-host', 'host.docker.internal:host-gateway', '-p', `127.0.0.1:${port}:8080`, 'caddy:2-alpine']).toString().trim();
  try {
    execFileSync('docker', ['cp', file, `${id}:/etc/caddy/Caddyfile`], { stdio: 'ignore' });
    execFileSync('docker', ['start', id]);
    await ad.ok('PATCH', '/buckets/bao-cao', { public: true });
    const { S3Client, PutObjectCommand, GetObjectCommand } = await import('@aws-sdk/client-s3');
    const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
    const s3 = new S3Client({ endpoint: st.s3Url, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: 'testroot', secretAccessKey: 'test-root-password' } });
    const base = `http://127.0.0.1:${port}/bao-cao/`;
    await until(() => fetch(base).then(() => true, () => false));
    const big = Buffer.alloc(3 << 20, 7);
    for (const [key, type, open] of [['a.html', 'text/html', false], ['b', 'TEXT/HTML; charset=utf-8', false], ['c.svg', 'image/svg+xml', false], ['d', 'image/png,text/html', false], ['e', 'text/plain; charset=x,text/html', false], ['f.xml', 'application/xhtml+xml', false], ['g.png', 'image/png', true], ['h.txt', 'text/plain', true], ['i.pdf', 'application/pdf', true]]) {
      await s3.send(new PutObjectCommand({ Bucket: 'bao-cao', Key: key, Body: big, ContentType: type, ...(open ? {} : { ContentDisposition: 'inline' }) }));
      const r = await fetch(base + key);
      assert.equal((r.headers.get('content-disposition') || '').startsWith('attachment'), !open, `${key} ${type}`);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(Buffer.from(await r.arrayBuffer()).equals(big), key);
      const part = await fetch(base + key, { headers: { range: 'bytes=5-9' } }); assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 5);
      const h = await fetch(base + key, { method: 'HEAD' }); assert.equal(h.headers.get('content-length'), String(big.length));
    }
    // Tên file khi tải xuống qua web được giữ nguyên; ép kiểu bằng link đã ký cũng không mở được trang.
    const via = async (cmd) => { const s = new S3Client({ endpoint: `http://127.0.0.1:${port}`, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: 'testroot', secretAccessKey: 'test-root-password' } }); const r = await fetch(await getSignedUrl(s, cmd)); return [r.status, r.headers.get('content-disposition')]; };
    assert.deepEqual(await via(new GetObjectCommand({ Bucket: 'bao-cao', Key: 'a.html', ResponseContentDisposition: 'attachment; filename="ten.html"' })), [200, 'attachment; filename="ten.html"']);
    assert.deepEqual(await via(new GetObjectCommand({ Bucket: 'bao-cao', Key: 'h.txt', ResponseContentType: 'text/html', ResponseContentDisposition: 'inline' })), [200, 'attachment']);
    // Ứng dụng S3 vẫn chạy bình thường qua proxy: tải lên chia phần, liệt kê, tải xuống.
    const { Upload } = await import('@aws-sdk/lib-storage'), { ListObjectsV2Command } = await import('@aws-sdk/client-s3');
    const cli = new S3Client({ endpoint: `http://127.0.0.1:${port}`, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: 'testroot', secretAccessKey: 'test-root-password' } });
    const huge = Buffer.alloc(12 << 20, 3);
    await new Upload({ client: cli, params: { Bucket: 'bao-cao', Key: 'to lớn.bin', Body: huge } }).done();
    assert.ok((await cli.send(new ListObjectsV2Command({ Bucket: 'bao-cao' }))).Contents.some((o) => o.Key === 'to lớn.bin' && o.Size === huge.length));
    assert.ok(Buffer.from(await (await cli.send(new GetObjectCommand({ Bucket: 'bao-cao', Key: 'to lớn.bin' }))).Body.transformToByteArray()).equals(huge));
    assert.equal((await fetch(`http://127.0.0.1:${port}/minio/health/live`)).status, 403);
    assert.equal((await fetch(base + 'khong-co')).status, 404);
  } finally { execFileSync('docker', ['rm', '-f', '-v', id], { stdio: 'ignore' }); fs.rmSync(dir, { recursive: true, force: true }); }
});
