import { ListObjectVersionsCommand, AbortMultipartUploadCommand } from '@aws-sdk/client-s3';
import { db } from './db.js';
import { config } from './config.js';
import { checkDisk } from './alert.js';
import { notify } from './notify.js';
import { s3, iam, keyPolicy, policyName, bucketOps } from './minio.js';

export const planOf = (userId) => db.get('SELECT p.*, COALESCE(u.quota_override, p.quota_bytes) quota_bytes, u.quota_override FROM plans p JOIN users u ON u.plan_id=p.id WHERE u.id=?', userId);
export function usageOf(userId) {
  const u = db.get('SELECT COALESCE(SUM(used_bytes),0) bytes, COALESCE(SUM(objects),0) objects, COUNT(*) buckets FROM buckets WHERE user_id=?', userId);
  u.pending = db.get('SELECT COALESCE(SUM(size),0) n FROM uploads WHERE user_id=?', userId).n
    + db.get("SELECT COALESCE(SUM(size),0) n FROM box_files WHERE user_id=? AND scan='wait'", userId).n;
  return u;
}

/* ---- Đồng bộ quyền của key ---- */
export async function syncKeys(userId) {
  const user = db.get('SELECT * FROM users WHERE id=?', userId);
  const all = db.all('SELECT name, frozen FROM buckets WHERE user_id=?', userId), mine = all.map((b) => b.name), frozen = all.filter((b) => b.frozen).map((b) => b.name);
  for (const k of db.all('SELECT * FROM keys WHERE user_id=?', userId)) {
    const scope = k.buckets ? JSON.parse(k.buckets).filter((b) => mine.includes(b)) : mine;
    const rw = k.perm === 'rw';
    await iam.putPolicy(policyName(k.access_key), keyPolicy(scope, { del: rw, put: rw && !user.over_quota }, frozen));
    await iam.setEnabled(k.access_key, keyActive(k, user));
  }
}
export const keyActive = (k, user) => !!k.enabled && !k.locked && user.status === 'active' && (!k.expires_at || k.expires_at > Date.now());

/** Áp dụng trạng thái khoá/mở và hạn mức của tài khoản xuống MinIO. */
export async function applyUserState(userId) {
  const user = db.get('SELECT * FROM users WHERE id=?', userId);
  const plan = planOf(userId);
  for (const b of db.all('SELECT * FROM buckets WHERE user_id=?', userId)) {
    const on = user.status === 'active' && !b.public_locked && !b.no_public;
    await bucketOps.setPublic(b.name, on && !!b.public, on ? JSON.parse(b.public_paths || '[]') : []);
    await iam.setQuota(b.name, plan.quota_bytes);
  }
  await refreshQuota(userId, true);
}

/** Vượt hạn mức thì mọi key mất quyền ghi, vẫn đọc và xoá được. */
export async function refreshQuota(userId, force = false) {
  const user = db.get('SELECT over_quota FROM users WHERE id=?', userId);
  if (!user) return;
  const over = usageOf(userId).bytes >= planOf(userId).quota_bytes ? 1 : 0;
  if (over === user.over_quota && !force) return;
  db.run('UPDATE users SET over_quota=? WHERE id=?', over, userId);
  await syncKeys(userId);
}

/* ---- Đo dung lượng ---- */
export async function scanBucket(name) {
  let bytes = 0, objects = 0, KeyMarker, VersionIdMarker;
  for (;;) {
    const r = await s3.send(new ListObjectVersionsCommand({ Bucket: name, KeyMarker, VersionIdMarker }));
    for (const v of r.Versions || []) { bytes += v.Size || 0; if (v.IsLatest) objects++; }
    if (!r.IsTruncated) break;
    KeyMarker = r.NextKeyMarker; VersionIdMarker = r.NextVersionIdMarker;
  }
  const b = db.get('SELECT user_id FROM buckets WHERE name=?', name);
  if (!b) return;
  db.run('UPDATE buckets SET used_bytes=?, objects=? WHERE name=?', bytes, objects, name);
  const u = usageOf(b.user_id);
  db.run(`INSERT INTO usage_history(user_id,day,bytes,objects) VALUES(?,date('now','localtime'),?,?)
    ON CONFLICT(user_id,day) DO UPDATE SET bytes=excluded.bytes, objects=excluded.objects`, b.user_id, u.bytes, u.objects);
  const pct = Math.floor((u.bytes / planOf(b.user_id).quota_bytes) * 100);
  const warned = db.get('SELECT quota_warned w FROM users WHERE id=?', b.user_id).w;
  const level = pct >= 100 ? 100 : pct >= 80 ? 80 : 0;
  if (level !== warned) db.run('UPDATE users SET quota_warned=? WHERE id=?', level, b.user_id);
  if (level > warned) notify(b.user_id, level === 100 ? 'Đã hết dung lượng' : `Đã dùng ${pct}% dung lượng`, level === 100 ? 'Access key tạm mất quyền ghi. Xoá bớt file hoặc xin nâng gói.' : 'Tìm file trùng và file lớn để dọn bớt.', level === 100 ? '/plans' : '/insights');
  await refreshQuota(b.user_id);
}

const scans = new Map(); // bucket -> { timer, cost }
/** Hẹn đo lại sau khi có thay đổi. Bucket càng lớn thì gom càng lâu để không quét dồn dập. */
export function touch(bucket) {
  const s = scans.get(bucket) || { cost: 0 };
  scans.set(bucket, s);
  if (s.timer) return;
  s.timer = setTimeout(async () => {
    s.timer = null;
    const t = Date.now();
    await scanBucket(bucket).catch((e) => { if (e.name !== 'NoSuchBucket') console.error('scan', bucket, e.message); });
    s.cost = Date.now() - t;
  }, Math.max(1000, s.cost * 10));
  s.timer.unref();
}

// Người lạ xin gửi vào hộp nhận rồi bỏ đó: 30 phút không gửi gì thì trả lại chỗ cho chủ kho.
const BOX_IDLE = 30 * 60000;
async function sweep() {
  const now = Date.now();
  await checkDisk().catch((e) => console.error('disk', e.message));
  db.run('DELETE FROM sessions WHERE expires_at<?', now);
  db.run('DELETE FROM tokens WHERE expires_at<?', now);
  db.run('DELETE FROM notifications WHERE created_at<?', now - 60 * 864e5);
  db.run('DELETE FROM logs WHERE created_at<?', now - 90 * 864e5);
  for (const u of db.all('SELECT * FROM uploads WHERE created_at<?1 OR (box_id IS NOT NULL AND (created_at<?2 OR COALESCE(seen, created_at)<?3))', now - 864e5, now - 6 * 36e5, now - BOX_IDLE)) {
    if (u.s3_id) await s3.send(new AbortMultipartUploadCommand({ Bucket: u.bucket, Key: u.key, UploadId: u.s3_id })).catch(() => {});
    db.run('DELETE FROM uploads WHERE id=?', u.id);
  }
  for (const k of db.all('SELECT access_key,user_id FROM keys WHERE enabled=1 AND expires_at<?', now)) {
    await iam.setEnabled(k.access_key, false);
    db.run('UPDATE keys SET enabled=0 WHERE access_key=?', k.access_key);
  }
  for (const b of db.all('SELECT name FROM buckets')) {
    await scanBucket(b.name).catch((e) => console.error('scan', b.name, e.message));
  }
}
let stopped = false;
export function startWorker() {
  const loop = async () => {
    if (stopped) return;
    await sweep().catch((e) => console.error('sweep', e.message));
    setTimeout(loop, config.usageScanSeconds * 1000).unref();
  };
  loop();
}
export const stopWorker = () => { stopped = true; };
