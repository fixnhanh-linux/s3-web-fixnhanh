import crypto from 'node:crypto';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Transform } from 'node:stream';
import { Upload } from '@aws-sdk/lib-storage';
import { db, log } from './db.js';
import { s3 } from './minio.js';
import { planOf, touch } from './usage.js';
import { room } from './uploads.js';
import { fail, objectKey } from './util.js';

/* Máy chủ tự đi tải URL do người dùng nhập, nên phải chặn mọi địa chỉ nội bộ (SSRF).
   Kiểm tra ngay tại bước phân giải DNS của chính kết nối đó, nên đổi DNS giữa chừng cũng không lách được. */
const v4 = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) v4.addSubnet(a, p, 'ipv4');
const v6ok = new net.BlockList();
v6ok.addSubnet('2000::', 3, 'ipv6');
const v6bad = new net.BlockList();
for (const [a, p] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]]) v6bad.addSubnet(a, p, 'ipv6');
export const isPublic = (ip) => (net.isIPv4(ip) ? !v4.check(ip, 'ipv4') : net.isIPv6(ip) && v6ok.check(ip, 'ipv6') && !v6bad.check(ip, 'ipv6'));

export const allowPrivate = process.env.IMPORT_ALLOW_PRIVATE === '1'; // chỉ dành cho test
const refused = () => Object.assign(new Error('Địa chỉ này không được phép.'), { show: true });
export const lookup = (host, opts, cb) => dns.lookup(host, { ...opts, all: true }, (err, list) => {
  if (err) return cb(err);
  if (!allowPrivate && !list.every((a) => isPublic(a.address))) return cb(refused());
  return opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
});

function check(raw) {
  let u;
  try { u = new URL(raw); } catch { fail(400, 'URL không hợp lệ.'); }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) fail(400, 'Chỉ nhận URL http hoặc https, không kèm mật khẩu.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!allowPrivate && (u.port || (net.isIP(host) && !isPublic(host)))) fail(400, 'Địa chỉ này không được phép.');
  return u;
}
function open(url, signal, hops = 5) {
  return new Promise((ok, no) => {
    const req = (url.protocol === 'https:' ? https : http).get(url, { lookup, signal, timeout: 30000, headers: { 'user-agent': 'file-importer', accept: '*/*', 'accept-encoding': 'identity' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.destroy();
        if (!hops) return no(Object.assign(new Error('URL chuyển hướng quá nhiều lần.'), { show: true }));
        try { return ok(open(check(new URL(res.headers.location, url).href), signal, hops - 1)); } catch (e) { return no(e); }
      }
      if (res.statusCode !== 200) { res.destroy(); return no(Object.assign(new Error(`Trang nguồn trả về lỗi ${res.statusCode}.`), { show: true })); }
      ok(res);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('Trang nguồn không phản hồi.'), { show: true })));
    req.on('error', no);
  });
}

const jobs = new Map();
db.run("DELETE FROM uploads WHERE kind='import'"); // lượt nhập dở của lần chạy trước
export const jobsOf = (userId) => [...jobs.values()].filter((j) => j.userId === userId).map(({ id, name, loaded, total, status, error, bucket }) => ({ id, name, loaded, total, status, error, bucket }));
export function cancelJob(id, userId) {
  const j = jobs.get(id);
  if (j?.userId === userId) j.abort.abort();
}

export function startImport(req, bucket, prefix, rawUrl, rename) {
  const userId = req.user.id;
  if (db.get('SELECT frozen FROM buckets WHERE name=?', bucket)?.frozen) fail(403, `Kho ${bucket} đang khoá, chưa nhận thêm file được.`);
  const url = check(String(rawUrl || ''));
  if (jobsOf(userId).filter((j) => j.status === 'running').length >= 2) fail(429, 'Mỗi lúc chỉ nhập được 2 file. Chờ file trước xong rồi thử lại.');
  let name = String(rename || '').trim();
  if (!name) { try { name = decodeURIComponent(url.pathname.split('/').pop()); } catch { /* giữ rỗng */ } }
  const key = objectKey(prefix + (name || 'file-tai-ve'));
  const max = Math.min(planOf(userId).max_file_bytes, room(userId));
  if (max <= 0) fail(413, 'Bạn đã hết dung lượng.');
  const job = { id: crypto.randomUUID(), userId, bucket, name: key.split('/').pop(), loaded: 0, total: 0, status: 'running', abort: new AbortController() };
  jobs.set(job.id, job);
  const deadline = setTimeout(() => job.abort.abort(), 3600e3);
  const tooBig = () => Object.assign(new Error('File vượt giới hạn hoặc không đủ dung lượng trống.'), { show: true });

  (async () => {
    // Giữ chỗ hết mức tối đa khi chưa biết kích thước, để hai lượt cùng lúc không vượt hạn mức.
    db.run("INSERT INTO uploads(id,user_id,bucket,key,size,kind,created_at) VALUES(?,?,?,?,?,'import',?)", job.id, userId, bucket, key, max, Date.now());
    const res = await open(url, job.abort.signal);
    job.total = Number(res.headers['content-length']) || 0;
    if (job.total > max) { res.destroy(); throw tooBig(); }
    if (job.total) db.run('UPDATE uploads SET size=? WHERE id=?', job.total, job.id);
    const meter = new Transform({ transform(c, _e, cb) { job.loaded += c.length; cb(job.loaded > max ? tooBig() : null, c); } });
    res.on('error', (e) => meter.destroy(e));
    res.on('aborted', () => meter.destroy(new Error('Nguồn ngắt kết nối giữa chừng.')));
    const type = String(res.headers['content-type'] || '').split(';')[0];
    const up = new Upload({ client: s3, partSize: 16 * 1024 * 1024, queueSize: 2, params: { Bucket: bucket, Key: key, Body: res.pipe(meter), ContentType: type || 'application/octet-stream' } });
    job.abort.signal.addEventListener('abort', () => { res.destroy(); up.abort(); });
    await up.done();
    db.run('UPDATE buckets SET used_bytes=used_bytes+?, objects=objects+1 WHERE name=?', job.loaded, bucket);
    touch(bucket);
    log(req, userId, 'file.import', `${bucket}/${key}`);
    job.status = 'done';
  })().catch((e) => {
    job.status = 'error';
    job.error = job.abort.signal.aborted ? 'Đã huỷ' : e.show || e.status ? e.message : 'Không tải được từ URL này.';
  }).finally(() => {
    clearTimeout(deadline);
    db.run('DELETE FROM uploads WHERE id=?', job.id);
    setTimeout(() => jobs.delete(job.id), 60000).unref();
  });
  return { id: job.id, name: job.name };
}
