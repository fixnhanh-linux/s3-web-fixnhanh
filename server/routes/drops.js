import crypto from 'node:crypto';
import { Router } from 'express';
import QRCode from 'qrcode';
import { db, log, setSetting } from '../db.js';
import { config } from '../config.js';
import { requireAdmin, requireUser } from '../auth.js';
import { downloadUrl } from '../minio.js';
import { DROP_BUCKET, MAX_DAYS, dropConfig, dropUsed, finishDropFile, removeDrop, uploadKey } from '../drops.js';
import { MAX_SCAN, applyScan, scannerInfo, scanning, wake } from '../scanner.js';
import { abortS3, partUrl, signUpload } from '../uploads.js';
import { prepareZip } from '../zip.js';
import { alertAdmins } from '../alert.js';
import { notify } from '../notify.js';
import { alone, fail, guard, hashPassword, hit, int, ipGroup, limit, objectKey, randomToken, sha256, str } from '../util.js';

const r = Router();
const link = (t) => `${config.appUrl}/g/${t}`;
const filesOf = (id) => db.all('SELECT id,name,size,scan,virus FROM drop_files WHERE drop_id=? AND done=1 ORDER BY rowid', id);
const usable = (f) => f.scan === '' || f.scan === 'clean';
const isImage = (f) => /\.(jpe?g|png|gif|webp|avif)$/i.test(f.name) && f.size < 10 * 1048576;

/* ---- Người gửi ---- */
function allowSend(req) {
  const c = dropConfig();
  if (c.mode === 'off') fail(403, 'Công cụ gửi file đang tắt.');
  if (c.mode === 'users' && !req.user) fail(401, 'Đăng nhập để gửi file.');
  if (c.blocked.includes(ipGroup(req.ip))) fail(403, 'Mạng của bạn đã bị chặn gửi file.');
  return c;
}
r.post('/public/drops', limit('drop', 30, 60000), async (req, res) => {
  const c = allowSend(req);
  const list = req.body.files;
  if (!Array.isArray(list) || !list.length || list.length > 50) fail(400, 'Mỗi lần gửi từ 1 đến 50 file.');
  const names = new Set();
  const files = list.map((f) => {
    let name = objectKey(String(f?.name || '').split(/[\\/]/).pop());
    // Hai file trùng tên trong một lần gửi: thêm số để không ghi đè.
    for (let n = 2, raw = name; names.has(name.toLowerCase()); n++) name = raw.replace(/(\.[^.]{1,10})?$/, (e) => ` (${n})${e}`);
    names.add(name.toLowerCase());
    return { id: crypto.randomUUID(), name, size: int(f.size, 'Kích thước file') };
  });
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > c.maxBytes) fail(413, `Mỗi lần gửi tối đa ${Math.round(c.maxBytes / 1048576)} MB.`);
  if (scanning() && files.some((f) => f.size > MAX_SCAN)) fail(413, `Mỗi file tối đa ${MAX_SCAN / 1048576} MB để quét virus được.`);
  const hours = int(req.body.hours || 24, 'Thời hạn', { min: 1, max: c.maxDays * 24 });
  const max = int(req.body.maxDownloads || 0, 'Số lượt tải', { max: 100000 });
  const pass = req.body.password ? await hashPassword(str(req.body.password, 'Mật khẩu', { min: 4 })) : null;
  const note = String(req.body.note || '').slice(0, 500);
  if (dropUsed() + total > c.totalBytes) fail(507, 'Kho gửi nhanh đang đầy. Hãy thử lại sau.');
  hit(`dropday:${req.user?.id ?? ipGroup(req.ip)}`, c.perDay, 864e5);
  const token = randomToken(9), manage = randomToken(18), now = Date.now(), expires = now + hours * 36e5;
  const id = Number(db.run('INSERT INTO drops(token,manage,user_id,ip,note,pass,max_downloads,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)', token, sha256(manage), req.user?.id ?? null, req.ip, note, pass, max || null, expires, now).lastInsertRowid);
  for (const f of files) db.run('INSERT INTO drop_files(id,drop_id,bucket,key,name,size) VALUES(?,?,?,?,?,?)', f.id, id, DROP_BUCKET, `${token}/${f.name}`, f.name, f.size);
  log(req, req.user?.id ?? null, 'drop.create', `${token}: ${files.length} file, ${(total / 1048576).toFixed(1)} MB`);
  res.json({ token, manage, url: link(token), qr: await QRCode.toDataURL(link(token), { margin: 1, width: 320 }), expiresAt: expires, files: files.map((f) => f.id) });
});
const pending = (req) => db.get('SELECT * FROM drop_files WHERE id=? AND done=0', req.params.id) || fail(404, 'Lượt tải lên không còn hiệu lực.');
// Xử lý từng yêu cầu một: báo xong nhiều lần cùng lúc từng cho phép tráo file ngay sau khi quét virus.
r.post('/public/drop-uploads/:id/begin', alone(async (req, res) => {
  const f = pending(req);
  if (f.s3_id) await abortS3(f);
  const u = await signUpload({ Bucket: f.bucket, Key: f.size > 32 * 1048576 ? f.key : uploadKey(f), size: f.size, type: req.body.type });
  db.run('UPDATE drop_files SET s3_id=?, part_size=? WHERE id=?', u.s3Id ?? null, u.partSize ?? null, f.id);
  res.json({ id: f.id, url: u.url, type: u.type, partSize: u.partSize, parts: u.parts });
}));
r.get('/public/drop-uploads/:id/part/:n', async (req, res) => res.json({ url: await partUrl(pending(req), req.params.n) }));
r.post('/public/drop-uploads/:id/complete', alone(async (req, res) => {
  await finishDropFile(pending(req));
  res.json({ ok: true });
}));
r.delete('/public/drop-uploads/:id', alone(async (req, res) => {
  const f = pending(req);
  await abortS3(f);
  db.run('DELETE FROM drop_files WHERE id=?', f.id);
  res.json({ ok: true });
}));
// Chỉ có số đếm, để người gửi biết kết quả quét mà không cần mật khẩu.
r.get('/public/drops/:token/scan', limit('dropscan', 300, 60000), (req, res) => {
  const d = db.get('SELECT id FROM drops WHERE token=?', req.params.token) || fail(404, 'Liên kết không tồn tại hoặc đã bị gỡ.');
  const f = filesOf(d.id);
  res.json({ total: f.length, waiting: f.filter((x) => x.scan === 'wait').length, bad: f.filter((x) => x.scan === 'bad').length, clean: f.filter((x) => x.scan === 'clean').length });
});
r.get('/drops', requireUser, (req, res) => res.json(db.all('SELECT * FROM drops WHERE user_id=? AND expires_at>? ORDER BY id DESC LIMIT 100', req.user.id, Date.now())
  .map((d) => ({ token: d.token, url: link(d.token), files: filesOf(d.id), downloads: d.downloads, maxDownloads: d.max_downloads, hasPassword: !!d.pass, expiresAt: d.expires_at })).filter((d) => d.files.length).map(({ files, ...d }) => ({ ...d, names: files.map((f) => f.name), bad: files.filter((f) => f.scan === 'bad').length }))));
// Người gửi tự gỡ: chủ tài khoản, hoặc khách giữ mã quản lý lưu trong trình duyệt.
r.delete('/public/drops/:token', limit('dropdel', 60, 60000), async (req, res) => {
  const d = db.get('SELECT * FROM drops WHERE token=?', req.params.token);
  if (!d) return res.json({ ok: true });
  if (!(req.user && d.user_id === req.user.id) && sha256(String(req.body.manage || '')) !== d.manage) fail(403, 'Bạn không phải người gửi.');
  await removeDrop(d.id);
  log(req, req.user?.id ?? null, 'drop.delete', d.token);
  res.json({ ok: true });
});

/* ---- Người nhận ---- */
function open(token) {
  const d = db.get("SELECT d.*, u.name owner FROM drops d LEFT JOIN users u ON u.id=d.user_id WHERE d.token=? AND (d.user_id IS NULL OR u.status='active')", token) || fail(404, 'Liên kết không tồn tại hoặc đã bị gỡ.');
  if (d.expires_at < Date.now()) fail(410, 'Liên kết đã hết hạn.');
  if (d.max_downloads && d.downloads >= d.max_downloads) fail(410, 'Liên kết đã hết lượt tải.');
  d.files = filesOf(d.id);
  if (!d.files.length) fail(404, 'File chưa tải lên xong. Hãy thử lại sau ít phút.');
  return d;
}
const unlock = async (d, req) => { if (d.pass) await guard(`droppw:${d.token}`, req, req.body.password, d.pass); };
const view = async (d) => ({ owner: d.owner, note: d.note, expiresAt: d.expires_at, left: d.max_downloads ? d.max_downloads - d.downloads : null,
  files: await Promise.all(d.files.map(async (f) => ({ ...f, thumb: !d.max_downloads && usable(f) && isImage(f) ? await downloadUrl(DROP_BUCKET, `${d.token}/${f.name}`, { inline: true, expires: 900 }) : undefined }))) });
r.get('/public/drops/:token', limit('dropview', 120, 60000), async (req, res) => {
  const d = open(req.params.token);
  res.json(d.pass ? { needPassword: true } : await view(d));
});
r.post('/public/drops/:token/open', limit('dropview', 120, 60000), async (req, res) => { const d = open(req.params.token); await unlock(d, req); res.json(await view(d)); });
r.post('/public/drops/:token/download', limit('dropview', 120, 60000), async (req, res) => {
  const d = open(req.params.token);
  await unlock(d, req);
  const f = req.body.zip ? null : d.files.find((x) => x.id === req.body.file) || fail(404, 'Không tìm thấy file.');
  const want = f ? [f] : d.files;
  if (want.some((x) => x.scan === 'wait')) fail(409, 'File đang được quét virus. Hãy thử lại sau ít phút.');
  const good = want.filter(usable);
  if (!good.length) fail(403, 'File đã bị chặn vì không an toàn.');
  if (!db.run('UPDATE drops SET downloads=downloads+1, last_download=? WHERE id=? AND (max_downloads IS NULL OR downloads<max_downloads)', Date.now(), d.id).changes) fail(410, 'Liên kết đã hết lượt tải.');
  res.json({ url: f ? await downloadUrl(DROP_BUCKET, `${d.token}/${f.name}`, { expires: 300 }) : `/api/public/zip/${prepareZip(null, DROP_BUCKET, good.map((x) => `${d.token}/${x.name}`), d.token)}` });
});
r.post('/public/drops/:token/report', limit('report', 5, 60 * 60000), (req, res) => {
  const d = open(req.params.token);
  db.run('INSERT INTO reports(token,target,owner_id,reason,contact,created_at) VALUES(?,?,?,?,?,?)', d.token, `Gửi nhanh: ${d.files[0].name}${d.files.length > 1 ? ` và ${d.files.length - 1} file khác` : ''}`, d.user_id,
    str(req.body.reason, 'Lý do', { min: 5, max: 1000 }), String(req.body.contact || '').slice(0, 200), Date.now());
  alertAdmins('report', 'Có báo cáo vi phạm mới', `Gửi file nhanh: ${req.body.reason}`, '/admin/reports');
  res.json({ ok: true });
});

/* ---- Quản trị ---- */
const theDrop = (req) => db.get('SELECT * FROM drops WHERE id=?', Number(req.params.id)) || fail(404, 'Không tìm thấy lượt gửi.');
r.get('/admin/drops', requireAdmin, async (req, res) => {
  const q = `%${String(req.query.q || '').replace(/[%_\\]/g, '\\$&')}%`;
  const c = dropConfig();
  const scan = ['bad', 'wait'].includes(req.query.scan) ? req.query.scan : '';
  const list = db.all(`SELECT d.id,d.token,d.user_id,d.ip,d.note,d.pass IS NOT NULL has_pass,d.downloads,d.max_downloads,d.expires_at,d.created_at,u.email,
      (SELECT COALESCE(SUM(size),0) FROM drop_files WHERE drop_id=d.id) bytes, (SELECT COUNT(*) FROM drop_files WHERE drop_id=d.id) files,
      (SELECT COUNT(*) FROM drop_files WHERE drop_id=d.id AND done=1) ready, (SELECT name FROM drop_files WHERE drop_id=d.id ORDER BY rowid LIMIT 1) first,
      (SELECT COUNT(*) FROM drop_files WHERE drop_id=d.id AND scan='bad') bad, (SELECT COUNT(*) FROM drop_files WHERE drop_id=d.id AND done=1 AND scan='wait') waiting
    FROM drops d LEFT JOIN users u ON u.id=d.user_id
    WHERE ${scan ? `EXISTS(SELECT 1 FROM drop_files f WHERE f.drop_id=d.id AND f.done=1 AND f.scan='${scan}') AND` : ''} (d.token LIKE ?1 ESCAPE '\\' OR d.ip LIKE ?1 ESCAPE '\\' OR u.email LIKE ?1 ESCAPE '\\' OR EXISTS(SELECT 1 FROM drop_files f WHERE f.drop_id=d.id AND f.name LIKE ?1 ESCAPE '\\'))
    ORDER BY ${{ size: 'bytes DESC', downloads: 'd.downloads DESC' }[req.query.sort] || 'd.id DESC'} LIMIT 200`, q);
  res.json({ list: list.map((d) => ({ ...d, url: link(d.token), blocked: c.blocked.includes(ipGroup(d.ip)) })), used: dropUsed(), count: db.get('SELECT COUNT(*) n FROM drops').n, ...c, scan: { available: !!config.clamav, on: scanning(), info: await scannerInfo() }, bad: db.get("SELECT COUNT(*) n FROM drop_files WHERE scan='bad'").n, waiting: db.get("SELECT COUNT(*) n FROM drop_files WHERE done=1 AND scan='wait'").n, today: db.get('SELECT COUNT(*) n FROM drops WHERE created_at>?', Date.now() - 864e5).n });
});
r.put('/admin/drops/settings', requireAdmin, (req, res) => {
  const b = req.body;
  if (!['all', 'users', 'off'].includes(b.mode)) fail(400, 'Đối tượng được gửi không hợp lệ.');
  const v = { drop_mode: b.mode, drop_max_mb: int(b.maxMb, 'Dung lượng mỗi lần', { min: 1, max: 1048576 }), drop_total_gb: int(b.totalGb, 'Dung lượng kho', { min: 1, max: 1048576 }), drop_days: int(b.days, 'Số ngày lưu', { min: 1, max: MAX_DAYS }), drop_per_day: int(b.perDay, 'Số lần mỗi ngày', { min: 1, max: 100000 }) };
  for (const [k, x] of Object.entries(v)) setSetting(k, x);
  if (config.clamav && typeof b.scan === 'boolean') { setSetting('drop_scan', b.scan ? '1' : '0'); applyScan(); }
  log(req, req.user.id, 'admin.settings', `Gửi nhanh${typeof b.scan === 'boolean' ? `, quét virus: ${b.scan ? 'bật' : 'tắt'}` : ''}`);
  res.json({ ok: true });
});
r.get('/admin/drops/:id', requireAdmin, (req, res) => res.json({ files: db.all('SELECT id,name,size,done,scan,virus FROM drop_files WHERE drop_id=? ORDER BY rowid', theDrop(req).id) }));
r.post('/admin/drops/:id/open', requireAdmin, async (req, res) => {
  const d = theDrop(req);
  const f = db.get('SELECT * FROM drop_files WHERE id=? AND drop_id=? AND done=1', String(req.body.file), d.id) || fail(404, 'Không tìm thấy file.');
  if (!usable(f)) fail(409, f.scan === 'wait' ? 'File đang được quét virus.' : 'File này đã bị chặn. Muốn mở, hãy cho phép tải trước.');
  log(req, req.user.id, 'admin.file-view', `Gửi nhanh ${d.token}: ${f.name}`);
  res.json({ url: await downloadUrl(DROP_BUCKET, f.key, { inline: true, expires: 300 }) });
});
// Báo nhầm thì cho phép tải; nghi ngờ thì quét lại với bộ mẫu mới nhất.
r.post('/admin/drops/:id/scan', requireAdmin, (req, res) => {
  const d = theDrop(req);
  const f = db.get('SELECT * FROM drop_files WHERE id=? AND drop_id=? AND done=1', String(req.body.file), d.id) || fail(404, 'Không tìm thấy file.');
  if (req.body.allow) db.run("UPDATE drop_files SET scan='clean', virus='' WHERE id=?", f.id);
  else {
    if (!scanning()) fail(409, 'Quét virus đang tắt.');
    db.run("UPDATE drop_files SET scan='wait', virus='' WHERE id=?", f.id); wake();
  }
  log(req, req.user.id, req.body.allow ? 'admin.virus-allow' : 'admin.virus-rescan', `${d.token}: ${f.name}${f.virus ? ` (${f.virus})` : ''}`);
  res.json({ ok: true });
});
r.post('/admin/drops/remove', requireAdmin, async (req, res) => {
  if (!Array.isArray(req.body.ids) || !req.body.ids.length || req.body.ids.length > 200) fail(400, 'Chọn từ 1 đến 200 lượt gửi.');
  let done = 0;
  for (const id of req.body.ids.map(Number)) {
    const d = db.get('SELECT * FROM drops WHERE id=?', id);
    if (!d) continue;
    await removeDrop(id);
    if (d.user_id && d.user_id !== req.user.id) notify(d.user_id, 'File gửi nhanh bị quản trị viên gỡ', `Mã ${d.token}`, '/gui');
    log(req, req.user.id, 'admin.drop-remove', `${d.token} (${d.ip})`);
    done++;
  }
  res.json({ done });
});
r.post('/admin/drops/:id/block', requireAdmin, (req, res) => {
  const g = ipGroup(theDrop(req).ip), list = new Set(dropConfig().blocked);
  req.body.on ? list.add(g) : list.delete(g);
  setSetting('drop_blocked_ips', [...list].slice(-2000).join('\n'));
  log(req, req.user.id, req.body.on ? 'admin.ip-block' : 'admin.ip-unblock', g);
  res.json({ ok: true });
});
export default r;
