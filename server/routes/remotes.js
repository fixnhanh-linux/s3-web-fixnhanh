import { Router } from 'express';
import { requireUser } from '../auth.js';
import { allowed, db, log } from '../db.js';
import { checkEndpoint, jobView, probe, pull, push, seal, stopJob } from '../remotes.js';
import { fail, hit, objectKey, str } from '../util.js';

const r = Router();
const mine = (req) => db.get('SELECT * FROM buckets WHERE name=? AND user_id=?', req.params.name, req.user.id) || fail(404, 'Không tìm thấy bucket.');
const remote = (req, id) => db.get('SELECT * FROM remotes WHERE id=? AND user_id=?', Number(id) || 0, req.user.id) || fail(404, 'Không tìm thấy kết nối.');
const folder = (p) => { const s = String(p || '').replace(/^\/+|\/+$/g, ''); return s ? objectKey(`${s}/`, { folder: true }) : ''; };
const on = () => { if (!allowed('allow_import')) fail(403, 'Trang đang tắt tính năng nhập file từ nơi khác.'); };

/* Khoá bí mật chỉ đi vào, không bao giờ trả ra. */
r.get('/remotes', requireUser, (req, res) => res.json(db.all('SELECT * FROM remotes WHERE user_id=? ORDER BY name', req.user.id)
  .map((x) => ({ id: x.id, name: x.name, endpoint: x.endpoint, region: x.region, bucket: x.bucket, prefix: x.prefix, accessKey: x.access_key, usedBy: db.all('SELECT name FROM buckets WHERE remote_id=?', x.id).map((b) => b.name) }))));
r.post('/remotes', requireUser, async (req, res) => {
  on();
  hit(`remote:${req.user.id}`, 20, 600000);
  if (db.get('SELECT COUNT(*) n FROM remotes WHERE user_id=?', req.user.id).n >= 10) fail(403, 'Mỗi tài khoản có tối đa 10 kết nối.');
  const b = req.body, x = { name: str(b.name, 'Tên', { max: 60 }), endpoint: checkEndpoint(str(b.endpoint, 'Địa chỉ S3', { max: 300 })), region: String(b.region || 'us-east-1').trim(), bucket: str(b.bucket, 'Bucket', { max: 63 }), prefix: folder(b.prefix), access_key: str(b.accessKey, 'Access key', { max: 200 }) };
  if (!/^[\w-]{1,40}$/.test(x.region)) fail(400, 'Vùng không hợp lệ.');
  if (!/^[\w.-]{3,63}$/.test(x.bucket)) fail(400, 'Tên bucket không hợp lệ.');
  const secret = str(b.secretKey, 'Secret key', { max: 300 });
  await probe(x, secret);
  const { lastInsertRowid } = db.run('INSERT INTO remotes(user_id,name,endpoint,region,bucket,prefix,access_key,secret,created_at) VALUES(?,?,?,?,?,?,?,?,?)', req.user.id, x.name, x.endpoint, x.region, x.bucket, x.prefix, x.access_key, seal(secret), Date.now());
  log(req, req.user.id, 'remote.create', `${x.name}: ${x.endpoint}/${x.bucket}`);
  res.json({ id: Number(lastInsertRowid) });
});
r.delete('/remotes/:id', requireUser, (req, res) => {
  const x = remote(req, req.params.id);
  for (const b of db.all('SELECT name FROM buckets WHERE remote_id=?', x.id)) stopJob(b.name, 'push');
  db.run("UPDATE buckets SET remote_id=0, remote_at=0, remote_note='' WHERE remote_id=?", x.id);
  db.run('DELETE FROM remotes WHERE id=?', x.id);
  log(req, req.user.id, 'remote.delete', x.name);
  res.json({ ok: true });
});

/* ---- Sao lưu ra ngoài ---- */
r.get('/buckets/:name/backup', requireUser, (req, res) => { const b = mine(req); res.json({ remote: b.remote_id || null, at: b.remote_at || null, note: b.remote_note, job: jobView(b.name, 'push') }); });
r.put('/buckets/:name/backup', requireUser, (req, res) => {
  const b = mine(req), id = req.body.remote ? remote(req, req.body.remote).id : 0;
  if (id) on();
  if (id !== b.remote_id) {
    stopJob(b.name, 'push');
    db.run("UPDATE buckets SET remote_id=?, remote_at=0, remote_note='' WHERE name=?", id, b.name);
    log(req, req.user.id, 'bucket.update', `${b.name}: ${id ? `sao lưu ra ${remote(req, id).name}` : 'tắt sao lưu ra ngoài'}`);
  }
  res.json({ ok: true });
});
r.post('/buckets/:name/backup', requireUser, (req, res) => { on(); const b = mine(req); hit(`pushnow:${req.user.id}`, 10, 60000); push(b); res.json({ ok: true }); });

/* ---- Lấy về ---- */
r.get('/buckets/:name/pull', requireUser, (req, res) => res.json({ job: jobView(mine(req).name, 'pull') }));
r.post('/buckets/:name/pull', requireUser, (req, res) => { on(); const b = mine(req); hit(`pull:${req.user.id}`, 10, 60000); pull(req, b, remote(req, req.body.remote), folder(req.body.prefix)); res.json({ ok: true }); });
r.delete('/buckets/:name/pull', requireUser, (req, res) => { stopJob(mine(req).name, 'pull'); res.json({ ok: true }); });
export default r;
