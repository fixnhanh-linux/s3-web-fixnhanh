import crypto from 'node:crypto';
import { Router } from 'express';
import { db, log } from '../db.js';
import { requireUser } from '../auth.js';
import { iam, keyPolicy, policyName } from '../minio.js';
import { planOf, syncKeys } from '../usage.js';
import { fail, int, str } from '../util.js';

const r = Router();
r.use('/keys', requireUser);
const CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

r.get('/keys', (req, res) => res.json(db.all('SELECT * FROM keys WHERE user_id=? ORDER BY created_at DESC', req.user.id)
  .map((k) => ({ accessKey: k.access_key, name: k.name, perm: k.perm, buckets: k.buckets && JSON.parse(k.buckets), enabled: !!k.enabled && !k.locked, locked: !!k.locked, expiresAt: k.expires_at, createdAt: k.created_at }))));

r.post('/keys', async (req, res) => {
  const name = str(req.body.name, 'Tên key', { max: 60 });
  const perm = req.body.perm === 'ro' ? 'ro' : 'rw';
  const plan = planOf(req.user.id);
  let buckets = null;
  if (Array.isArray(req.body.buckets)) {
    buckets = [...new Set(req.body.buckets.map(String))];
    if (!buckets.length) fail(400, 'Chọn ít nhất một bucket.');
    for (const b of buckets) if (!db.get('SELECT 1 FROM buckets WHERE name=? AND user_id=?', b, req.user.id)) fail(404, `Không tìm thấy bucket ${b}.`);
  }
  const days = int(req.body.days || 0, 'Số ngày', { max: 3650 });
  if (db.get('SELECT COUNT(*) n FROM keys WHERE user_id=?', req.user.id).n >= plan.max_keys) fail(403, `Gói ${plan.name} cho phép tối đa ${plan.max_keys} key.`);
  const ak = 'FN' + Array.from({ length: 18 }, () => CH[crypto.randomInt(36)]).join('');
  const sk = crypto.randomBytes(30).toString('base64url');
  db.run('INSERT INTO keys(access_key,user_id,name,perm,buckets,expires_at,created_at) VALUES(?,?,?,?,?,?,?)',
    ak, req.user.id, name, perm, buckets && JSON.stringify(buckets), days ? Date.now() + days * 864e5 : null, Date.now());
  try {
    await iam.addUser(ak, sk);
    await iam.putPolicy(policyName(ak), keyPolicy([], {}));
    await iam.attach(ak, policyName(ak));
    await syncKeys(req.user.id);
  } catch (e) {
    await iam.remove(ak).catch(() => {});
    db.run('DELETE FROM keys WHERE access_key=?', ak);
    throw e;
  }
  log(req, req.user.id, 'key.create', `${name} (${ak})`);
  res.json({ accessKey: ak, secretKey: sk });
});

const mine = (req) => db.get('SELECT * FROM keys WHERE access_key=? AND user_id=?', req.params.ak, req.user.id) || fail(404, 'Không tìm thấy key.');
r.patch('/keys/:ak', async (req, res) => {
  const k = mine(req);
  const on = !!req.body.enabled;
  if (on && k.locked) fail(403, 'Key này bị quản trị viên khoá.');
  if (on && k.expires_at && k.expires_at < Date.now()) fail(400, 'Key đã hết hạn. Hãy tạo key mới.');
  await iam.setEnabled(k.access_key, on);
  db.run('UPDATE keys SET enabled=? WHERE access_key=?', +on, k.access_key);
  log(req, req.user.id, on ? 'key.enable' : 'key.disable', `${k.name} (${k.access_key})`);
  res.json({ ok: true });
});
r.delete('/keys/:ak', async (req, res) => {
  const k = mine(req);
  await iam.remove(k.access_key);
  db.run('DELETE FROM keys WHERE access_key=?', k.access_key);
  log(req, req.user.id, 'key.delete', `${k.name} (${k.access_key})`);
  res.json({ ok: true });
});
export default r;
