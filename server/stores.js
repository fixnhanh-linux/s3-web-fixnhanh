import { CopyObjectCommand } from '@aws-sdk/client-s3';
import { db } from './db.js';
import { bucketOps, s3 } from './minio.js';
import { notify } from './notify.js';
import { touch } from './usage.js';
import { room } from './uploads.js';
import { fail } from './util.js';
import { listAll } from './zip.js';

/* Quyền vào bucket, bucket bị khoá, và tự sao sang bucket khác. */
export const pathsOf = (b) => JSON.parse(b.public_paths || '[]');
export const isPublicKey = (b, key) => !!b.public || pathsOf(b).some((p) => key.startsWith(p));

/** Bucket mà người này vào được: của họ, hoặc được chủ chia sẻ và họ đã nhận. member là quyền của khách, null với chủ. */
export function access(name, userId) {
  const b = db.get('SELECT * FROM buckets WHERE name=?', String(name));
  if (b?.user_id === userId) return { b, member: null };
  const member = b && db.get("SELECT m.* FROM bucket_members m JOIN users u ON u.id=? WHERE m.bucket=? AND m.user_id=? AND m.accepted=1 AND u.status='active'", b.user_id, b.name, userId);
  return member ? { b, member } : fail(404, 'Không tìm thấy bucket.');
}
export function assertOpen(b) { if (b?.frozen) fail(403, `Kho ${b.name} đang khoá, chỉ xem và tải về được. Chủ kho mở khoá thì mới sửa được.`); }

/** Đặt lại quyền công khai trên MinIO theo đúng những gì đã lưu. */
export async function applyPublic(name) {
  const b = db.get('SELECT b.*, u.status FROM buckets b JOIN users u ON u.id=b.user_id WHERE b.name=?', name);
  const on = b.status === 'active' && !b.public_locked && !b.no_public;
  await bucketOps.setPublic(name, on && !!b.public, on ? pathsOf(b) : []);
}
export const applyLifecycle = (b) => bucketOps.setLifecycle(b.name, b.frozen ? 0 : b.expire_days, b.frozen ? 0 : b.noncurrent_days);

/* ---- Tự sao: chép file mới và file vừa sửa sang bucket kia, không bao giờ xoá ở đó ---- */
const MAX_COPY = 5 * 1024 ** 3, order = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
const running = new Set();
export async function mirror(name) {
  if (running.has(name)) fail(409, 'Đang sao rồi, đợi lượt này xong.');
  running.add(name);
  let copied = 0, big = 0, note = '';
  const before = db.get('SELECT * FROM buckets WHERE name=?', name), to = before.mirror_to;
  const still = () => db.get('SELECT 1 FROM buckets WHERE name=? AND mirror_to=?', name, to);
  try {
    const dest = db.get('SELECT * FROM buckets WHERE name=? AND user_id=?', to, before.user_id) || fail(404, 'Kho nhận không còn.');
    assertOpen(dest);
    let free = room(before.user_id);
    const there = listAll(to)[Symbol.asyncIterator]();
    let d = (await there.next()).value; // hai danh sách đều xếp theo tên nên chỉ cần đi song song, kho lớn cũng không tốn bộ nhớ
    for await (const o of listAll(name)) {
      while (d && order(d.Key, o.Key) < 0) d = (await there.next()).value;
      if (d?.Key === o.Key && d.LastModified >= o.LastModified) continue;
      if (o.Size > MAX_COPY) { big++; continue; }
      if (o.Size > free) fail(413, 'Không đủ dung lượng trống để sao tiếp.');
      if (copied % 50 === 0 && !still()) return { copied };
      await s3.send(new CopyObjectCommand({ Bucket: to, Key: o.Key, CopySource: `${name}/${encodeURIComponent(o.Key)}` })).catch((e) => { if (!/NoSuchKey|NotFound/.test(e.name)) throw e; }); // vừa bị xoá ở kho gốc
      free -= o.Size; copied++;
    }
    if (big) note = `${big} file trên 5 GB không sao được.`;
  } catch (e) {
    note = e.status ? e.message : 'Chưa sao xong, máy chủ sẽ thử lại.';
    if (!e.status) console.error('mirror', name, e.message);
    if (!before.mirror_note && still()) notify(before.user_id, `Chưa sao xong kho ${name}`, note, '/buckets');
  } finally {
    running.delete(name);
    if (copied) touch(to);
    db.run('UPDATE buckets SET mirror_at=?, mirror_note=? WHERE name=? AND mirror_to=?', Date.now(), note, name, to);
  }
  return { copied, note };
}
let stopped = false;
export function startMirrors(seconds) {
  const loop = async () => {
    for (const b of db.all("SELECT b.name FROM buckets b JOIN users u ON u.id=b.user_id WHERE b.mirror_to<>'' AND u.status='active'")) { if (stopped) return; await mirror(b.name).catch(() => {}); }
    if (!stopped) setTimeout(loop, seconds * 1000).unref();
  };
  setTimeout(loop, Math.min(seconds, 30) * 1000).unref();
}
export const stopMirrors = () => { stopped = true; };
