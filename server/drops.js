import { CopyObjectCommand, DeleteObjectCommand, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { db, settings } from './db.js';
import { config } from './config.js';
import { bucketOps, s3 } from './minio.js';
import { cleanBoxFiles } from './boxfiles.js';
import { applyScan, scanning, stopScanner, wake } from './scanner.js';
import { abortS3, finishS3 } from './uploads.js';
import { fail } from './util.js';

/* Gửi file nhanh: file nằm trong một kho riêng của hệ thống, không tính vào kho của khách. */
export const DROP_BUCKET = 'he-thong-gui-nhanh';
const MB = 1024 ** 2, GB = 1024 ** 3;
export const MAX_DAYS = 30;
export function dropConfig() {
  const s = settings();
  return { mode: s.drop_mode, maxBytes: s.drop_max_mb * MB, totalBytes: s.drop_total_gb * GB, maxDays: Number(s.drop_days), perDay: Number(s.drop_per_day), blocked: s.drop_blocked_ips.split(/\s+/).filter(Boolean) };
}
/** File nhỏ được tải vào chỗ tạm. Đường tải lên đã ký còn hạn sau khi báo xong, nên nếu nhận thẳng vào chỗ chính
    thì người gửi có thể tráo file sau khi đã quét. File lớn chia phần không bị vì ghép xong là hết hiệu lực. */
export const uploadKey = (f) => (f.s3_id ? f.key : `cho/${f.id}`);
export async function finishDropFile(f) {
  await finishS3({ ...f, key: uploadKey(f) });
  if (!f.s3_id) {
    await s3.send(new CopyObjectCommand({ Bucket: f.bucket, Key: f.key, CopySource: `${f.bucket}/${uploadKey(f)}` }));
    await s3.send(new DeleteObjectCommand({ Bucket: f.bucket, Key: uploadKey(f) }));
  }
  if (!db.run('UPDATE drop_files SET done=1, scan=? WHERE id=? AND done=0', scanning() ? 'wait' : '', f.id).changes) fail(404, 'Lượt tải lên không còn hiệu lực.');
  wake();
}
export const dropUsed = () => db.get('SELECT COALESCE(SUM(size),0) n FROM drop_files').n;

export async function removeDrop(id) {
  const files = db.all('SELECT * FROM drop_files WHERE drop_id=?', id);
  for (const f of files) if (!f.done) await abortS3(f);
  for (let i = 0; i < files.length; i += 500) await s3.send(new DeleteObjectsCommand({ Bucket: DROP_BUCKET, Delete: { Quiet: true, Objects: files.slice(i, i + 500).flatMap((f) => (f.done ? [{ Key: f.key }] : [{ Key: f.key }, { Key: `cho/${f.id}` }])) } }));
  db.run('DELETE FROM drops WHERE id=?', id);
}
async function clean() {
  await cleanBoxFiles().catch((e) => console.error('boxes', e.message));
  const now = Date.now();
  // Hết hạn, hết lượt tải đã quá 1 giờ (để lượt cuối tải xong), hoặc gửi dở quá 6 giờ mà chưa có file nào.
  const old = db.all(`SELECT id FROM drops WHERE expires_at<?1 OR (max_downloads IS NOT NULL AND downloads>=max_downloads AND last_download<?1-3600000)
    OR (created_at<?1-21600000 AND NOT EXISTS(SELECT 1 FROM drop_files WHERE drop_id=drops.id AND done=1))`, now);
  for (const d of old) await removeDrop(d.id).catch((e) => console.error('drop', d.id, e.message));
  for (const f of db.all('SELECT f.* FROM drop_files f JOIN drops d ON d.id=f.drop_id WHERE f.done=0 AND d.created_at<?', now - 6 * 36e5)) { await abortS3(f); db.run('DELETE FROM drop_files WHERE id=?', f.id); }
}
let timer;
export async function startDrops() {
  await bucketOps.create(DROP_BUCKET).catch((e) => { if (!/BucketAlready/.test(e.name)) throw e; });
  // Lưới an toàn: MinIO tự dọn mọi thứ quá hạn tối đa, kể cả file mồ côi.
  await bucketOps.setLifecycle(DROP_BUCKET, MAX_DAYS + 2, 0);
  const loop = async () => { await clean().catch((e) => console.error('drops', e.message)); timer = setTimeout(loop, Math.min(config.usageScanSeconds, 300) * 1000); timer.unref(); };
  applyScan();
  await loop();
}
export const stopDrops = () => { clearTimeout(timer); stopScanner(); };
