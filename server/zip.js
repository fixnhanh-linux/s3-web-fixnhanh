import yazl from 'yazl';
import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { s3, contentDisposition } from './minio.js';
import { fail, randomToken } from './util.js';

export async function* listAll(Bucket, Prefix) {
  let ContinuationToken;
  do {
    const p = await s3.send(new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken }));
    yield* p.Contents || [];
    ContinuationToken = p.NextContinuationToken;
  } while (ContinuationToken);
}
export async function expand(bucket, keys) {
  const out = new Map();
  for (const k of keys) {
    if (!k.endsWith('/')) { out.set(k, null); continue; }
    for await (const o of listAll(bucket, k)) out.set(o.Key, o.Size);
  }
  return out;
}

const zips = new Map();
/** user = null: ai có mã ngẫu nhiên này đều tải được (dùng cho liên kết chia sẻ). */
export function prepareZip(user, bucket, keys, name, loose) {
  const id = randomToken(16);
  // Mỗi danh sách có thể nặng tới 1 MB, nên mỗi người chỉ giữ 10 lượt gần nhất.
  if (user) { const old = [...zips].filter(([, z]) => z.user === user); if (old.length >= 10) zips.delete(old[0][0]); }
  zips.set(id, { user, bucket, keys, name, loose });
  setTimeout(() => zips.delete(id), 5 * 60000).unref();
  return id;
}
export function takeZip(id, user) {
  const z = zips.get(id);
  // loose: chính chủ xin liên kết mở được ở cửa sổ không có phiên đăng nhập, ví dụ app trên iPhone.
  if (!z || (z.user !== user && !(user === null && z.loose))) fail(404, 'Liên kết tải đã hết hạn.');
  return z;
}
export async function sendZip(res, z) {
  const base = z.keys[0].replace(/[^/]+\/?$/, '');
  const entries = [...(await expand(z.bucket, z.keys)).keys()].filter((k) => !k.endsWith('/'));
  if (!entries.length) fail(404, 'Không có file nào để tải.');
  const name = z.name || (z.keys.length === 1 ? z.keys[0].replace(/\/$/, '').split('/').pop() : z.bucket);
  res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': contentDisposition('attachment', `${name}.zip`) });
  const zip = new yazl.ZipFile();
  zip.on('error', (e) => { if (!res.destroyed) console.error('zip', e.message); res.destroy(); });
  zip.outputStream.pipe(res);
  let current;
  res.once('close', () => current?.destroy());
  for (const Key of entries) {
    zip.addReadStreamLazy(Key.slice(base.length), { compress: false }, (cb) => {
      if (res.destroyed) return cb(new Error('client đã ngắt'));
      s3.send(new GetObjectCommand({ Bucket: z.bucket, Key })).then((o) => { current = o.Body; cb(null, o.Body); }, cb);
    });
  }
  zip.end();
}
