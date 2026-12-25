import crypto from 'node:crypto';
import { PutObjectCommand, HeadObjectCommand, CreateMultipartUploadCommand, UploadPartCommand,
  CompleteMultipartUploadCommand, AbortMultipartUploadCommand, ListPartsCommand } from '@aws-sdk/client-s3';
import { db } from './db.js';
import { s3, presign, noClash } from './minio.js';
import { planOf, usageOf, touch } from './usage.js';
import { fail, int } from './util.js';

const MB = 1024 * 1024;

export function room(userId) {
  const u = usageOf(userId);
  return planOf(userId).quota_bytes - u.bytes - u.pending;
}
export function assertFits(userId, size) {
  const plan = planOf(userId);
  if (size > plan.max_file_bytes) fail(413, `File vượt giới hạn ${(plan.max_file_bytes / 1024 ** 3).toFixed(1)} GB mỗi file của gói ${plan.name}.`);
  if (size > room(userId)) fail(413, 'Không đủ dung lượng trống cho file này. Xoá bớt file hoặc xin nâng gói.');
}

/** Xin MinIO đường tải lên: một lần với file nhỏ, chia phần với file lớn. */
export async function signUpload({ Bucket, Key, size, type }) {
  const ContentType = /^[\w.+-]+\/[\w.+-]+$/.test(type || '') ? type : 'application/octet-stream';
  if (size <= 32 * MB) return { url: await presign(new PutObjectCommand({ Bucket, Key, ContentLength: size })), type: ContentType };
  const partSize = partSizeOf(size);
  const m = await s3.send(new CreateMultipartUploadCommand({ Bucket, Key, ContentType }));
  return { s3Id: m.UploadId, partSize, parts: Math.ceil(size / partSize) };
}
const partSizeOf = (size) => (size <= 32 * MB ? null : Math.max(16 * MB, Math.ceil(size / 9000 / MB) * MB));

/** Giữ chỗ dung lượng rồi trả về URL đã ký để trình duyệt gửi thẳng tới MinIO.
    hold(id) trả về chỗ cách ly khi file phải quét virus trước khi vào kho. */
export async function beginUpload({ userId, actor = null, bucket, key, size, type, boxId = null, hold }) {
  if (db.get('SELECT frozen FROM buckets WHERE name=?', bucket)?.frozen) fail(403, `Kho ${bucket} đang khoá, chưa nhận thêm file được.`);
  assertFits(userId, size);
  const id = crypto.randomUUID();
  const { Bucket, Key } = hold ? hold(id) : { Bucket: bucket, Key: key };
  db.run('INSERT INTO uploads(id,user_id,bucket,key,size,part_size,box_id,to_bucket,to_key,created_at,actor) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, userId, Bucket, Key, size, partSizeOf(size), boxId, hold ? bucket : null, hold ? key : null, Date.now(), actor);
  try {
    await noClash(bucket, key);
    const { s3Id, ...u } = await signUpload({ Bucket, Key, size, type });
    if (s3Id) db.run('UPDATE uploads SET s3_id=? WHERE id=?', s3Id, id);
    return { id, ...u };
  } catch (e) { db.run('DELETE FROM uploads WHERE id=?', id); throw e; }
}

export async function partUrl(u, nth) {
  if (!u.s3_id) fail(400, 'Lượt tải lên này không chia phần.');
  if (u.box_id) db.run('UPDATE uploads SET seen=? WHERE id=?', Date.now(), u.id);
  const n = int(nth, 'Số phần', { min: 1, max: Math.ceil(u.size / u.part_size) });
  const ContentLength = Math.min(u.part_size, u.size - (n - 1) * u.part_size);
  return presign(new UploadPartCommand({ Bucket: u.bucket, Key: u.key, UploadId: u.s3_id, PartNumber: n, ContentLength }));
}

/** Ghép file trên MinIO và kiểm tra đã đủ. */
export async function finishS3(u) {
  const o = { Bucket: u.bucket, Key: u.key };
  if (u.s3_id) {
    const Parts = [];
    let PartNumberMarker, total = 0;
    for (;;) {
      const p = await s3.send(new ListPartsCommand({ ...o, UploadId: u.s3_id, PartNumberMarker }));
      for (const x of p.Parts || []) { Parts.push({ PartNumber: x.PartNumber, ETag: x.ETag }); total += x.Size; }
      if (!p.IsTruncated) break;
      PartNumberMarker = p.NextPartNumberMarker;
    }
    if (total !== u.size) fail(409, 'File chưa tải lên đủ. Hãy thử lại.');
    await s3.send(new CompleteMultipartUploadCommand({ ...o, UploadId: u.s3_id, MultipartUpload: { Parts } }));
  } else await s3.send(new HeadObjectCommand(o)).catch(() => fail(409, 'File chưa tải lên xong. Hãy thử lại.'));
}
export async function completeUpload(u) {
  await finishS3(u);
  if (!db.run('DELETE FROM uploads WHERE id=?', u.id).changes) fail(404, 'Lượt tải lên không còn hiệu lực.');
  db.run('UPDATE buckets SET used_bytes=used_bytes+?, objects=objects+1 WHERE name=?', u.size, u.bucket);
  touch(u.bucket);
}

export async function abortS3(u) {
  if (u.s3_id) await s3.send(new AbortMultipartUploadCommand({ Bucket: u.bucket, Key: u.key, UploadId: u.s3_id })).catch(() => {});
}
export async function abortUpload(u) {
  await abortS3(u);
  db.run('DELETE FROM uploads WHERE id=?', u.id);
}
