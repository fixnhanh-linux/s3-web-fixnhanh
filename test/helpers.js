import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** SMTP tối giản để đọc email mà web gửi ra. */
function fakeSmtp() {
  const mails = [];
  const srv = net.createServer((c) => {
    let data = null;
    c.write('220 test\r\n');
    c.on('error', () => {});
    let buf = '';
    c.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data !== null) { if (line === '.') { mails.push(data.replace(/=\n/g, '').replace(/=3D/g, '=')); data = null; c.write('250 ok\r\n'); } else data += line + '\n'; }
        else if (/^DATA/i.test(line)) { data = ''; c.write('354 go\r\n'); }
        else if (/^QUIT/i.test(line)) c.end('221 bye\r\n');
        else c.write('250 ok\r\n');
      }
    });
  });
  return new Promise((ok) => srv.listen(0, () => ok({ port: srv.address().port, mails, close: () => srv.close() })));
}

export async function startStack({ smtp = false, scan = 3600, env = {} } = {}) {
  const [s3Port, port] = [await freePort(), await freePort()];
  const name = `fn-test-${process.pid}-${port}`;
  const MINIO_ROOT_USER = 'testroot', MINIO_ROOT_PASSWORD = 'test-root-password';
  execFileSync('docker', ['run', '-d', '--rm', '--name', name, '-p', `127.0.0.1:${s3Port}:9000`, '-e', `MINIO_ROOT_USER=${MINIO_ROOT_USER}`, '-e', `MINIO_ROOT_PASSWORD=${MINIO_ROOT_PASSWORD}`, process.env.MINIO_IMAGE || 'fixnhanh-minio:2025-10-15'], { stdio: ['ignore', 'ignore', 'inherit'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-s3-'));
  const mail = smtp ? await fakeSmtp() : null;
  const url = `http://localhost:${port}`, s3Url = `http://localhost:${s3Port}`;
  let child, out = '';
  const stop = async () => {
    if (child && child.exitCode === null) { const done = new Promise((r) => child.once('exit', r)); child.kill(); await done; }
    mail?.close();
    execFileSync('docker', ['rm', '-f', '-v', name], { stdio: 'ignore' });
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  };
  try {
    const wait = async (u) => { for (let i = 0; i < 120; i++) { if (await fetch(u).then((r) => r.ok, () => false)) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error(`Không khởi động được ${u}\n${out}`); };
    await wait(`${s3Url}/minio/health/live`);
    child = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, NO_ENV_FILE: '1', PORT: port, APP_URL: url, S3_ENDPOINT: s3Url, S3_PUBLIC_URL: s3Url, DATA_DIR: dir, MINIO_ROOT_USER, MINIO_ROOT_PASSWORD,
      ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'admin-pass-1', USAGE_SCAN_SECONDS: String(scan), SMTP_HOST: smtp ? '127.0.0.1' : '', SMTP_PORT: mail?.port ?? '', SMTP_FROM: 'web@test.local', ...env } });
    child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
    await wait(`${url}/healthz`);
  } catch (e) { await stop(); throw e; }
  return { url, s3Url, dir, mails: mail?.mails, output: () => out, stop,
    sql: (q, ...a) => { const db = new DatabaseSync(path.join(dir, 'app.db')); try { db.exec('PRAGMA busy_timeout=5000'); db.prepare(q).run(...a); } finally { db.close(); } } };
}

/** clamd giả: thấy "VIRUS-THU" là báo, "QUA-LON" là vượt giới hạn. on=false thì ngắt mọi kết nối. */
export async function fakeClamd() {
  const f = { on: true, delay: 0, seen: 0 };
  const srv = net.createServer((c) => {
    c.on('error', () => {});
    if (!f.on) return c.destroy();
    const got = []; let len = 0, done = false;
    c.on('data', async (d) => {
      got.push(d); len += d.length;
      if (done || (len > 9 && !got.at(-1).subarray(-4).equals(Buffer.alloc(4)) && len > 100)) return;
      const b = Buffer.concat(got);
      if (b.toString('latin1').startsWith('zVERSION\0')) { done = true; return c.end(`ClamAV 1.5.5/28221/${new Date().toUTCString()}\0`); }
      if (b.length < 14 || !b.subarray(-4).equals(Buffer.alloc(4))) return;
      const parts = []; let i = 10;
      for (;;) { if (i + 4 > b.length) return; const n = b.readUInt32BE(i); i += 4; if (!n) break; if (i + n > b.length) return; parts.push(b.subarray(i, i + n)); i += n; }
      done = true; f.seen++;
      const t = Buffer.concat(parts).toString('latin1');
      await new Promise((r) => setTimeout(r, f.delay));
      c.end(`stream: ${t.includes('VIRUS-THU') ? 'Thu.Virus FOUND' : t.includes('QUA-LON') ? 'Heuristics.Limits.Exceeded.MaxFiles FOUND' : 'OK'}\0`);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return Object.assign(f, { env: { CLAMAV_HOST: '127.0.0.1', CLAMAV_PORT: String(srv.address().port) }, close: () => srv.close() });
}

/** Client giữ cookie như trình duyệt. */
export function client(url) {
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const r = await fetch(`${url}/api${p}`, { method, headers: { 'x-requested-with': 'app', cookie, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  call.ok = async (...a) => { const r = await call(...a); if (r.status !== 200) throw new Error(`${a[0]} ${a[1]} → ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
  call.upload = async (bucket, key, data, type = 'text/plain') => {
    data = Buffer.from(data);
    const u = await call.ok('POST', `/buckets/${bucket}/uploads`, { key, size: data.length, type });
    if (u.url) { const r = await fetch(u.url, { method: 'PUT', body: data, headers: { 'content-type': type } }); if (!r.ok) throw new Error(`PUT ${r.status} ${await r.text()}`); }
    else for (let n = 1; n <= u.parts; n++) {
      const p = await call.ok('GET', `/uploads/${u.id}/part/${n}`);
      const r = await fetch(p.url, { method: 'PUT', body: data.subarray((n - 1) * u.partSize, n * u.partSize) });
      if (!r.ok) throw new Error(`part ${r.status} ${await r.text()}`);
    }
    await call.ok('POST', `/uploads/${u.id}/complete`);
    return u;
  };
  return call;
}
export const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('Chờ quá lâu: ' + fn); await new Promise((r) => setTimeout(r, 200)); } };
