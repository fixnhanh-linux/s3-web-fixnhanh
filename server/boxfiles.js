import { CopyObjectCommand, DeleteObjectCommand, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { db, log } from './db.js';
import { s3 } from './minio.js';
import { alertAdmins } from './alert.js';
import { notify } from './notify.js';
import { DROP_BUCKET } from './drops.js';
import { wake } from './scanner.js';
import { completeUpload, finishS3 } from './uploads.js';
import { refreshQuota, touch } from './usage.js';
import { fail } from './util.js';

/* File người lạ gửi qua hộp nhận nằm ở khu cách ly (kho hệ thống) cho tới khi quét sạch,
   nên chủ kho không thấy, và access key, bucket công khai hay liên kết chia sẻ cũng không chạm tới được. */
export const holdKey = (id) => `cach-ly/${id}`;
const KEEP_BAD = 7 * 864e5, MAX_BAD = 5 * 1024 ** 3;

/** Báo tải lên xong. Lượt không qua cách ly thì vào thẳng kho như thường. */
export async function completeBoxUpload(req, u) {
  if (!u.to_bucket) {
    await completeUpload(u);
    db.run('UPDATE boxes SET received=received+1 WHERE id=?', u.box_id);
    return arrived(req, u);
  }
  if (!db.get('SELECT 1 FROM buckets WHERE name=? AND user_id=?', u.to_bucket, u.user_id)) fail(404, 'Hộp nhận file đã đóng.');
  await finishS3(u);
  // Đường tải lên một lần còn hạn sau khi xong: chép sang chỗ khác để người gửi không tráo được file đã quét.
  let key = u.key;
  if (!u.s3_id) {
    key = `${u.key}.xong`;
    await s3.send(new CopyObjectCommand({ Bucket: DROP_BUCKET, Key: key, CopySource: `${DROP_BUCKET}/${u.key}` }));
    await s3.send(new DeleteObjectCommand({ Bucket: DROP_BUCKET, Key: u.key }));
  }
  if (!db.run('DELETE FROM uploads WHERE id=?', u.id).changes) {
    await s3.send(new DeleteObjectCommand({ Bucket: DROP_BUCKET, Key: key }));
    fail(404, 'Lượt tải lên không còn hiệu lực.');
  }
  const b = db.get('SELECT title FROM boxes WHERE id=?', u.box_id);
  db.run('INSERT INTO box_files(id,user_id,box_id,title,bucket,key,hold_key,size,ip,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', u.id, u.user_id, u.box_id, b?.title || '', u.to_bucket, u.to_key, key, u.size, req.ip, Date.now());
  db.run('UPDATE boxes SET received=received+1 WHERE id=?', u.box_id);
  wake();
}
function arrived(req, u) {
  const b = db.get('SELECT * FROM boxes WHERE id=?', u.box_id);
  if (b) notify(u.user_id, `Hộp “${b.title}” có file mới`, u.key.split('/').pop(), `/b/${u.bucket}${b.prefix ? `?p=${encodeURIComponent(b.prefix)}` : ''}`);
  log(req, u.user_id, 'box.receive', `${u.bucket}/${u.key}`);
}
/** Chuyển file sạch vào kho của khách. */
export async function deliver(f) {
  // Thư mục của hộp có thể đã đổi tên hoặc dời đi trong lúc quét.
  const b = db.get('SELECT * FROM boxes WHERE id=?', f.box_id);
  const bucket = b?.bucket || f.bucket, key = b ? b.prefix + f.key.split('/').pop() : f.key;
  await s3.send(new CopyObjectCommand({ Bucket: bucket, Key: key, CopySource: `${DROP_BUCKET}/${f.hold_key}` }));
  if (!db.run('DELETE FROM box_files WHERE id=?', f.id).changes) return;
  await s3.send(new DeleteObjectCommand({ Bucket: DROP_BUCKET, Key: f.hold_key })).catch(() => {});
  db.run('UPDATE buckets SET used_bytes=used_bytes+?, objects=objects+1 WHERE name=?', f.size, bucket);
  touch(bucket);
  await refreshQuota(f.user_id);
  arrived({ ip: f.ip }, { ...f, bucket, key });
}
export async function block(f, virus) {
  if (!db.run("UPDATE box_files SET scan='bad', virus=? WHERE id=? AND scan='wait'", virus, f.id).changes) return;
  db.run('UPDATE boxes SET received=MAX(0,received-1) WHERE id=?', f.box_id);
  const name = f.key.split('/').pop();
  log({ ip: f.ip }, f.user_id, 'box.virus', `${name} (${virus})`);
  notify(f.user_id, `Đã chặn file gửi vào hộp “${f.title}”`, `${name}: ${virus}`, '/boxes');
  alertAdmins('virus', 'Đã chặn file gửi vào hộp nhận', `${name}: ${virus}`, '/admin/boxes', { except: f.user_id });
  // File bị chặn không tính vào dung lượng của khách, nên giới hạn tổng để không ai lấp đầy máy chủ.
  let sum = 0;
  const over = db.all("SELECT * FROM box_files WHERE user_id=? AND scan='bad' ORDER BY created_at DESC", f.user_id).filter((x) => (sum += x.size) > MAX_BAD);
  await removeBoxFiles(over);
}
export async function removeBoxFiles(list) {
  for (let i = 0; i < list.length; i += 1000) await s3.send(new DeleteObjectsCommand({ Bucket: DROP_BUCKET, Delete: { Quiet: true, Objects: list.slice(i, i + 1000).map((f) => ({ Key: f.hold_key })) } }));
  for (const f of list) db.run('DELETE FROM box_files WHERE id=?', f.id);
}
export const cleanBoxFiles = () => removeBoxFiles(db.all("SELECT * FROM box_files WHERE scan='bad' AND created_at<?", Date.now() - KEEP_BAD));
export const boxFileView = (f) => ({ id: f.id, name: f.key.split('/').pop(), box: f.title, bucket: f.bucket, size: f.size, scan: f.scan, virus: f.virus, createdAt: f.created_at });
