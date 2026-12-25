import { db } from './db.js';
import { removeBoxFiles } from './boxfiles.js';
import { removeDrop } from './drops.js';
import { iam, bucketOps } from './minio.js';
import { refreshQuota, syncKeys } from './usage.js';

/** Xoá tài khoản cùng toàn bộ key, bucket và dữ liệu. MinIO trước, DB sau, để lỗi giữa chừng vẫn chạy lại được. */
export async function deleteUser(id) {
  for (const d of db.all('SELECT id FROM drops WHERE user_id=?', id)) await removeDrop(d.id);
  await removeBoxFiles(db.all('SELECT * FROM box_files WHERE user_id=?', id));
  db.run("UPDATE users SET status='deleting' WHERE id=?", id);
  db.run('DELETE FROM sessions WHERE user_id=?', id);
  for (const k of db.all('SELECT access_key FROM keys WHERE user_id=?', id)) await iam.remove(k.access_key);
  for (const b of db.all('SELECT name FROM buckets WHERE user_id=?', id)) { await bucketOps.forceDelete(b.name); db.run('DELETE FROM bucket_members WHERE bucket=?', b.name); }
  db.run('DELETE FROM users WHERE id=?', id);
}

/** Xoá bucket cùng mọi thứ trỏ tới nó. */
export async function removeBucket({ name, user_id: owner }) {
  await bucketOps.forceDelete(name);
  await removeBoxFiles(db.all('SELECT * FROM box_files WHERE bucket=?', name));
  db.run('DELETE FROM uploads WHERE to_bucket=?', name);
  for (const t of ['shares', 'boxes', 'favorites', 'uploads']) db.run(`DELETE FROM ${t} WHERE bucket=?`, name);
  db.run('DELETE FROM bucket_members WHERE bucket=?', name);
  db.run("UPDATE buckets SET mirror_to='', mirror_note='' WHERE mirror_to=?", name);
  db.run('DELETE FROM buckets WHERE name=?', name);
  await syncKeys(owner);
  await refreshQuota(owner);
}
