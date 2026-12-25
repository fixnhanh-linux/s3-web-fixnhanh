import net from 'node:net';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { db, log, settings } from './db.js';
import { config } from './config.js';
import { block, deliver } from './boxfiles.js';
import { DROP_BUCKET } from './drops.js';
import { s3 } from './minio.js';
import { alertAdmins } from './alert.js';
import { notify } from './notify.js';

/* Quét virus bằng ClamAV cho file gửi nhanh và file gửi vào hộp nhận (box_files, xem boxfiles.js).
   drop_files.scan: '' = không quét, 'wait' = chờ quét, 'clean' = sạch, 'bad' = bị chặn. Chỉ '' và 'clean' mới tải được. */
export const MAX_SCAN = 2000 * 1024 ** 2; // khớp StreamMaxLength trong docker-compose.yml
export const scanning = () => !!config.clamav && settings().drop_scan === '1';

/** Gửi một lệnh tới clamd, kèm luồng dữ liệu nếu có. Lỗi mạng thì ném ra; clamd từ chối thì trả nguyên câu trả lời. */
function clamd(command, body, idle = 15 * 60000) {
  return new Promise((ok, no) => {
    const c = net.connect(config.clamav);
    let out = '';
    const end = (fn, v) => { fn(v); c.destroy(); body?.destroy(); };
    c.setTimeout(idle, () => end(no, new Error('ClamAV không trả lời')));
    c.on('data', (d) => { out += d; if (out.includes('\0')) end(ok, out.split('\0')[0].trim()); });
    c.on('error', (e) => end(no, e));
    c.on('close', () => no(new Error('ClamAV ngắt kết nối')));
    c.on('connect', async () => {
      c.write(`z${command}\0`);
      if (!body) return;
      try {
        for await (const chunk of body) {
          const len = Buffer.alloc(4);
          len.writeUInt32BE(chunk.length);
          c.write(len);
          if (!c.write(chunk)) await new Promise((r) => { const go = () => { c.off('drain', go); c.off('close', go); r(); }; c.on('drain', go); c.on('close', go); });
          if (c.destroyed) return;
        }
        c.write(Buffer.alloc(4));
      } catch (e) { end(no, e); }
    });
  });
}
/** Phiên bản và ngày của bộ mẫu virus, null khi ClamAV chưa sẵn sàng. */
export async function scannerInfo() {
  if (!config.clamav) return null;
  const v = await clamd('VERSION', null, 3000).catch(() => null);
  const [, version, , built] = /^ClamAV ([^/]+)(?:\/(\d+)\/(.+))?$/.exec(v || '') || [];
  return version ? { version, built: built ? Date.parse(built) || null : null } : null;
}

async function scanFile(f) {
  const o = await s3.send(new GetObjectCommand(f.src));
  const r = await clamd('INSTREAM', o.Body);
  if (/: OK$/.test(r)) return { scan: 'clean', virus: '' };
  const virus = /: (.+) FOUND$/.exec(r)?.[1];
  // Không quét hết được (file nén quá lớn, quá nhiều lớp) thì cũng chặn; quản trị viên xem và quyết định.
  if (!virus || /^Heuristics\.Limits/.test(virus)) return { scan: 'bad', virus: 'Không quét hết được' };
  return { scan: 'bad', virus };
}
const busy = new Set();
const tries = new Map();
let down = false, timer, stopped = false;
const BAD = 'Không quét hết được';
async function attempt(f, work, giveUp) {
  try { await work(); tries.delete(f.id); down = false; } catch (e) {
    if (!f.exists()) return;
    // ClamAV đang tắt hay khởi động lại thì chờ; ClamAV vẫn sống mà file này hỏng mãi thì chặn file.
    if (scanning() && !(await scannerInfo())) {
      if (!down) console.error('ClamAV chưa sẵn sàng, file gửi lên sẽ chờ:', e.message);
      down = true; wake(5000); return;
    }
    down = false;
    const n = (tries.get(f.id) || 0) + 1;
    tries.set(f.id, n);
    if (n < 5) return;
    console.error('Bỏ cuộc với file', f.id, e.message);
    tries.delete(f.id); await giveUp();
  }
}
async function dropResult(f, r) {
  if (!db.run("UPDATE drop_files SET scan=?, virus=? WHERE id=? AND scan='wait'", r.scan, r.virus, f.id).changes || r.scan === 'clean') return;
  const d = db.get('SELECT * FROM drops WHERE id=?', f.drop_id);
  log(null, d.user_id, 'drop.virus', `${d.token}: ${f.name} (${r.virus})`);
  alertAdmins('virus', 'Đã chặn file gửi nhanh', `${f.name}: ${r.virus}`, '/admin/drops?scan=bad');
  if (d.user_id) notify(d.user_id, 'File bạn gửi bị chặn', `${f.name}: ${r.virus}`, `/g/${d.token}`);
}
const oneDrop = (f) => attempt(f, async () => dropResult(f, await scanFile(f)), () => dropResult(f, { scan: 'bad', virus: BAD }));
const oneBox = (f) => {
  let moving = false;
  return attempt(f, async () => {
    const r = scanning() ? await scanFile(f) : { scan: 'clean' };
    if (!f.exists()) return;
    moving = r.scan === 'clean';
    await (moving ? deliver(f) : block(f, r.virus));
  }, () => block(f, moving ? 'Không chuyển được vào kho' : BAD));
};
function next() {
  const drops = scanning() ? db.all("SELECT * FROM drop_files WHERE done=1 AND scan='wait' ORDER BY rowid LIMIT 20") : [];
  const boxes = db.all("SELECT * FROM box_files WHERE scan='wait' ORDER BY rowid LIMIT 20");
  const has = (t, id) => () => !!db.get(`SELECT 1 FROM ${t} WHERE id=? AND scan='wait'`, id);
  const list = [];
  // Xen kẽ hai nguồn để bên đông file không làm bên kia phải chờ mãi.
  for (let i = 0; i < Math.max(drops.length, boxes.length); i++) {
    if (boxes[i]) list.push({ run: oneBox, f: { ...boxes[i], src: { Bucket: DROP_BUCKET, Key: boxes[i].hold_key }, exists: has('box_files', boxes[i].id) } });
    if (drops[i]) list.push({ run: oneDrop, f: { ...drops[i], src: { Bucket: DROP_BUCKET, Key: drops[i].key }, exists: has('drop_files', drops[i].id) } });
  }
  return list;
}
/** Chạy hàng đợi, hai file một lúc để file lớn không chặn file nhỏ. */
export function wake(delay = 0) {
  if (stopped) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    for (const { f, run } of next()) {
      if (busy.size >= 2) break;
      if (busy.has(f.id)) continue;
      busy.add(f.id);
      run(f).catch((e) => { console.error('scan', e.message); tries.set(f.id, 1); }).finally(() => { busy.delete(f.id); if (!down) wake(tries.size ? 2000 : 0); });
    }
  }, delay);
  timer.unref();
}
/** Bật thì quét cả file cũ chưa quét; tắt thì thả các file đang chờ. File đã bị chặn vẫn bị chặn. */
export function applyScan() {
  if (scanning()) db.run("UPDATE drop_files SET scan='wait' WHERE scan=''");
  else db.run("UPDATE drop_files SET scan='' WHERE scan='wait'");
  wake();
}
export const stopScanner = () => { stopped = true; clearTimeout(timer); };
