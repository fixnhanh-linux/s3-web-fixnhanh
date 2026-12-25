import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { config } from './config.js';
import { db, log } from './db.js';
import { allowPrivate, isPublic, lookup } from './importer.js';
import { s3 } from './minio.js';
import { notify } from './notify.js';
import { assertOpen } from './stores.js';
import { room } from './uploads.js';
import { planOf, touch } from './usage.js';
import { fail, objectKey } from './util.js';

/* Nối với S3 của nhà cung cấp khác: sao lưu kho ra đó, hoặc lấy file từ đó về. */

// Khoá bí mật của khách được mã hoá trước khi ghi vào CSDL, nên riêng file CSDL bị lộ thì chưa dùng được.
const box = crypto.hkdfSync('sha256', config.s3.secretKey, 'fixnhanh', 'remotes', 32);
export function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', Buffer.from(box), iv);
  return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
}
function unseal(v) {
  try {
    const b = Buffer.from(v, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(box), b.subarray(0, 12));
    d.setAuthTag(b.subarray(-16));
    return d.update(b.subarray(12, -16), undefined, 'utf8') + d.final('utf8');
  } catch { fail(409, 'Mật khẩu máy chủ lưu trữ đã đổi nên không đọc được khoá cũ. Hãy xoá kết nối này rồi tạo lại.'); }
}

export function checkEndpoint(raw) {
  let u;
  try { u = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`); } catch { fail(400, 'Địa chỉ S3 không hợp lệ.'); }
  if (u.username || u.password || u.search || u.hash || u.pathname !== '/') fail(400, 'Địa chỉ S3 chỉ gồm tên máy chủ, ví dụ https://s3.amazonaws.com');
  if (allowPrivate) return u.origin;
  if (u.protocol !== 'https:') fail(400, 'Địa chỉ S3 phải là https.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if ((net.isIP(host) && !isPublic(host)) || (u.port && Number(u.port) < 1024)) fail(400, 'Địa chỉ này không được phép.');
  return u.origin;
}
/** Mọi kết nối ra ngoài đều đi qua lookup của phần nhập file, nên không chạm được địa chỉ nội bộ. */
const agents = { httpsAgent: new https.Agent({ lookup, keepAlive: true, maxSockets: 20 }), httpAgent: new http.Agent({ lookup, keepAlive: true, maxSockets: 20 }) };
export const connect = (r, secretAccessKey = unseal(r.secret)) => new S3Client({
  endpoint: checkEndpoint(r.endpoint), region: r.region || 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: r.access_key, secretAccessKey }, maxAttempts: 3,
  requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', requestHandler: { ...agents, connectionTimeout: 15000, socketTimeout: 120000 } });

/** Đổi lỗi của bên kia thành câu dễ hiểu, không để lộ chi tiết mạng của máy chủ. */
export function explain(e) {
  if (e.status || e.show) return e.message;
  const code = e.$metadata?.httpStatusCode, name = `${e.name} ${e.Code || ''} ${e.code || ''}`;
  if (/InvalidAccessKeyId|SignatureDoesNotMatch|InvalidToken/.test(name)) return 'Khoá truy cập không đúng.';
  if (/NoSuchBucket/.test(name)) return 'Không có bucket này ở bên kia.';
  if (/PermanentRedirect|AuthorizationHeaderMalformed|IllegalLocation/.test(name) || code === 301) return 'Sai vùng (region) của bucket bên kia.';
  if (/QuotaExceeded|StorageFull/i.test(name) || code === 507) return 'Bên kia đã hết chỗ.';
  if (code === 403) return 'Bên kia từ chối: khoá này không có quyền với bucket.';
  if (code === 404) return 'Không tìm thấy ở bên kia.';
  if (code) return `Bên kia trả về lỗi ${code}. Thử lại sau.`;
  return 'Không kết nối được tới S3 bên kia. Kiểm tra địa chỉ rồi thử lại.';
}
export async function probe(r, secret) {
  const c = connect(r, secret);
  try { await c.send(new ListObjectsV2Command({ Bucket: r.bucket, Prefix: r.prefix, MaxKeys: 1 })); }
  catch (e) { fail(400, explain(e)); } finally { c.destroy(); }
}

async function* listFrom(client, Bucket, Prefix) {
  let ContinuationToken;
  do {
    const p = await client.send(new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken }));
    for (const o of p.Contents || []) if (o.Key.length > Prefix.length) yield { key: o.Key.slice(Prefix.length), full: o.Key, size: o.Size, at: o.LastModified };
    ContinuationToken = p.IsTruncated ? p.NextContinuationToken : null;
  } while (ContinuationToken);
}
const order = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
/** Đi song song hai danh sách cùng xếp theo tên: trả về từng file ở nguồn kèm file cùng tên ở đích. */
async function* pairs(from, to) {
  let d = (await to.next()).value;
  for await (const o of from) {
    while (d && order(d.key, o.key) < 0) d = (await to.next()).value;
    yield [o, d?.key === o.key ? d : null];
  }
}

const jobs = new Map(); // `${bucket}:${push|pull}` -> tiến độ
const busy = (userId) => [...jobs.values()].some((j) => j.userId === userId && j.status === 'running');
export const jobView = (bucket, kind) => { const j = jobs.get(`${bucket}:${kind}`); return j ? { status: j.status, copied: j.copied, skipped: j.skipped, bytes: j.bytes, note: j.note, name: j.name } : null; };
export function stopJob(bucket, kind) { jobs.get(`${bucket}:${kind}`)?.abort.abort(); }

async function carry(job, src, Bucket, Key, dst, to, size) {
  const o = await src.send(new GetObjectCommand({ Bucket, Key }), { abortSignal: job.abort.signal });
  if (o.ContentLength > size) { o.Body.destroy(); throw Object.assign(new Error('File đổi trong lúc sao.'), { again: true }); }
  // Chia phần đủ lớn để file nào cũng nằm trong 10.000 phần.
  const up = new Upload({ client: dst, partSize: Math.max(16 * 1048576, Math.ceil(size / 9000)), queueSize: 2, params: { ...to, Body: o.Body, ContentType: o.ContentType || 'application/octet-stream' } });
  const stop = () => { o.Body.destroy(); up.abort().catch(() => {}); };
  job.abort.signal.addEventListener('abort', stop);
  try { await up.done(); } finally { job.abort.signal.removeEventListener('abort', stop); o.Body.destroy(); }
}
function start(b, kind, work) {
  const id = `${b.name}:${kind}`;
  if (busy(b.user_id)) fail(409, 'Đang có một lượt sao khác. Đợi xong rồi thử lại.');
  const job = { userId: b.user_id, status: 'running', copied: 0, skipped: 0, bytes: 0, note: '', name: '', abort: new AbortController() };
  jobs.set(id, job);
  job.done = work(job).then(() => { job.status = 'done'; }, (e) => {
    job.status = 'error'; job.note = job.abort.signal.aborted ? 'Đã dừng.' : explain(e);
    if (!e.status && !e.$metadata) console.error(kind, b.name, e.message);
  }).finally(() => { job.name = ''; if (kind === 'pull') setTimeout(() => { if (jobs.get(id) === job) jobs.delete(id); }, 3600e3).unref(); });
  return job;
}

/** Sao lưu ra ngoài: file mới và file vừa sửa. Không bao giờ xoá ở bên kia. */
export function push(b) {
  const r = db.get('SELECT * FROM remotes WHERE id=? AND user_id=?', b.remote_id, b.user_id) || fail(400, 'Kho này chưa chọn nơi sao lưu.');
  const still = () => db.get("SELECT 1 FROM buckets b JOIN users u ON u.id=b.user_id WHERE b.name=? AND b.remote_id=? AND u.status='active'", b.name, r.id);
  const job = start(b, 'push', async (j) => {
    const c = connect(r), base = `${r.prefix}${b.name}/`;
    let failed = 0, why = '';
    try {
      for await (const [o, d] of pairs(listFrom(s3, b.name, ''), listFrom(c, r.bucket, base))) {
        if (j.abort.signal.aborted || !still()) { j.abort.abort(); throw new Error('stop'); }
        if (d && d.size === o.size && d.at >= o.at) continue;
        j.name = o.key;
        try { await carry(j, s3, b.name, o.full, c, { Bucket: r.bucket, Key: base + o.key }, o.size); j.copied++; j.bytes += o.size; failed = 0; } catch (e) {
          if (j.abort.signal.aborted) throw e;
          if (/NoSuchKey|NotFound/.test(e.name)) continue; // vừa bị xoá ở kho
          j.skipped++; why = explain(e);
          if (++failed >= 3 || e.$metadata?.httpStatusCode === 403) throw e; // hỏng liên tiếp thì do bên kia, không phải do file
        }
      }
      if (j.skipped) j.note = `${j.skipped} file chưa sao được: ${why}`;
    } finally { c.destroy(); }
  });
  job.done.then(() => {
    const was = db.get('SELECT remote_note FROM buckets WHERE name=? AND remote_id=?', b.name, r.id);
    if (!was || job.abort.signal.aborted) return;
    db.run('UPDATE buckets SET remote_at=?, remote_note=? WHERE name=? AND remote_id=?', Date.now(), job.note, b.name, r.id);
    if (job.note && !was.remote_note) notify(b.user_id, `Chưa sao lưu xong kho ${b.name}`, job.note, '/buckets');
  }).catch((e) => console.error('push', b.name, e.message));
  return job;
}

/** Lấy file từ bên kia về. File trùng tên ở kho thì bỏ qua, nên chạy lại là lấy tiếp phần còn thiếu. */
export function pull(req, b, r, folder) {
  assertOpen(b);
  const userId = b.user_id;
  return start(b, 'pull', async (j) => {
    const c = connect(r);
    try {
      for await (const [o, d] of pairs(listFrom(c, r.bucket, r.prefix), listFrom(s3, b.name, folder))) {
        if (j.abort.signal.aborted) throw new Error('stop');
        if (d) { j.skipped++; continue; }
        const now = db.get('SELECT * FROM buckets WHERE name=? AND user_id=?', b.name, userId) || fail(404, 'Kho không còn.');
        assertOpen(now);
        const key = folder + o.key;
        try { objectKey(key, { folder: key.endsWith('/') }); } catch { j.skipped++; j.note = 'Có file bị bỏ qua vì tên không hợp lệ.'; continue; }
        const plan = planOf(userId);
        if (o.size > plan.max_file_bytes) { j.skipped++; j.note = `Có file bị bỏ qua vì lớn hơn mức gói ${plan.name} cho phép.`; continue; }
        if (o.size > room(userId)) fail(413, 'Đã hết dung lượng trống. Xoá bớt hoặc xin nâng gói rồi chạy lại để lấy tiếp.');
        j.name = o.key;
        const id = crypto.randomUUID();
        db.run("INSERT INTO uploads(id,user_id,bucket,key,size,kind,created_at) VALUES(?,?,?,?,?,'import',?)", id, userId, b.name, key, o.size, Date.now());
        try {
          await carry(j, c, r.bucket, o.full, s3, { Bucket: b.name, Key: key }, o.size);
          db.run('UPDATE buckets SET used_bytes=used_bytes+?, objects=objects+1 WHERE name=?', o.size, b.name);
        } finally { db.run('DELETE FROM uploads WHERE id=?', id); }
        j.copied++; j.bytes += o.size;
      }
    } finally {
      c.destroy();
      if (j.copied) { touch(b.name); log(req, req.user.id, 'file.pull', `${b.name}: ${j.copied} file từ ${r.name}`); }
    }
  });
}

let stopped = false;
export function startPushes(seconds) {
  const loop = async () => {
    for (const { name } of db.all("SELECT b.name FROM buckets b JOIN users u ON u.id=b.user_id WHERE b.remote_id>0 AND u.status='active'")) {
      if (stopped) return;
      const b = db.get('SELECT * FROM buckets WHERE name=? AND remote_id>0', name);
      try { if (b) await push(b).done; } catch (e) { if (!e.status) console.error('push', name, e.message); }
    }
    if (!stopped) setTimeout(loop, seconds * 1000).unref();
  };
  setTimeout(loop, Math.min(seconds, 60) * 1000).unref();
}
export const stopPushes = () => { stopped = true; for (const j of jobs.values()) j.abort.abort(); };
