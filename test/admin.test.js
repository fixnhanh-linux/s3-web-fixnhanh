import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { client, startStack, until } from './helpers.js';

let S, admin, k, guest, id;
before(async () => {
  S = await startStack();
  [admin, k, guest] = [1, 2, 3].map(() => client(S.url));
  await admin.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' });
  await k.ok('POST', '/register', { email: 'khach@test.local', name: 'Khách', password: 'password-k' });
  id = (await k.ok('GET', '/me')).user.id;
  await k.ok('POST', '/buckets', { name: 'kho-khach', public: true });
  await k.upload('kho-khach', 'anh/a.txt', 'aaa');
  await k.upload('kho-khach', 'b.txt', 'bbb');
});
after(() => S?.stop());
const set = async (o) => admin.ok('PUT', '/admin/settings', { site_name: 'Kho', registration: true, ...o });

test('khách không gọi được bất kỳ API quản trị nào', async () => {
  const list = [['GET', 'series'], ['POST', 'users'], ['POST', 'users/bulk'], ['GET', `users/${id}`], ['DELETE', `users/${id}/sessions`], ['POST', `users/${id}/notify`], ['PATCH', 'buckets/kho-khach'], ['DELETE', 'buckets/kho-khach'],
    ['GET', 'buckets/kho-khach/objects'], ['POST', 'buckets/kho-khach/open'], ['POST', 'buckets/kho-khach/delete'], ['GET', 'keys'], ['GET', 'shares'], ['GET', 'boxes'], ['POST', 'broadcast'], ['GET', 'system'], ['POST', 'system/rescan'],
    ['POST', 'system/clean-uploads'], ['POST', 'system/test-mail'], ['GET', 'backup'], ['GET', 'export/users'], ['GET', 'export/logs'], ['GET', 'logs'], ['GET', 'settings']];
  for (const [m, p] of list) {
    assert.equal((await k(m, `/admin/${p}`, m === 'GET' ? undefined : {})).status, 403, `${m} ${p} (khách)`);
    assert.equal((await guest(m, `/admin/${p}`, m === 'GET' ? undefined : {})).status, 401, `${m} ${p} (chưa đăng nhập)`);
  }
});

test('tạo, sửa, khoá hàng loạt, đăng xuất từ xa', async () => {
  const plans = (await admin.ok('GET', '/config')).plans;
  const r = await admin.ok('POST', '/admin/users', { email: 'moi@test.local', name: '=HYPERLINK("x")', planId: plans[1].id });
  assert.ok(r.password.length >= 8);
  assert.equal((await admin('POST', '/admin/users', { email: 'moi@test.local', name: 'x', planId: plans[1].id })).status, 409);
  const m = client(S.url);
  await m.ok('POST', '/login', { email: 'moi@test.local', password: r.password });
  const csv = (await admin.ok('GET', '/admin/export/users')).toString();
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), 'công thức trong CSV phải bị vô hiệu');
  await admin.ok('PATCH', `/admin/users/${r.id}`, { email: 'moi2@test.local', name: 'Mới', note: 'khách quen', quotaOverride: 1000 });
  const d = await admin.ok('GET', `/admin/users/${r.id}`);
  assert.deepEqual([d.user.email, d.user.note, d.plan.quota_bytes], ['moi2@test.local', 'khách quen', 1000]);
  assert.ok(!('pass' in d.user) && !('totp_secret' in d.user) && !JSON.stringify(d).includes('secret'));
  assert.ok(!JSON.stringify(await m.ok('GET', '/me')).includes('khách quen'), 'khách không được thấy ghi chú nội bộ');
  await m.ok('POST', '/buckets', { name: 'kho-moi' });
  assert.notEqual((await m('POST', '/buckets/kho-moi/uploads', { key: 'to', size: 2000, type: 'text/plain' })).status, 200);
  await admin.ok('DELETE', `/admin/users/${r.id}/sessions`);
  assert.equal((await m.ok('GET', '/me')).user, null);
  const me = (await admin.ok('GET', '/me')).user.id;
  assert.equal((await admin.ok('POST', '/admin/users/bulk', { ids: [r.id, me], action: 'ban' })).done, 1);
  assert.equal((await m('POST', '/login', { email: 'moi2@test.local', password: r.password })).status, 403);
  assert.equal((await admin.ok('GET', '/admin/users?status=banned')).total, 1);
  assert.equal((await admin.ok('POST', '/admin/users/bulk', { ids: [r.id], action: 'plan', planId: plans[0].id })).done, 1);
  await admin.ok('POST', '/admin/users/bulk', { ids: [r.id], action: 'activate' });
  await m.ok('POST', '/login', { email: 'moi2@test.local', password: r.password });
});

test('can thiệp bucket, file, key, liên kết, hộp', async () => {
  const pub = `${S.s3Url}/kho-khach/b.txt`;
  assert.equal((await fetch(pub)).status, 200);
  await admin.ok('PATCH', '/admin/buckets/kho-khach', { locked: true, reason: 'vi phạm' });
  assert.equal((await fetch(pub)).status, 403);
  assert.equal((await k('PATCH', '/buckets/kho-khach', { public: true })).status, 403);
  await admin.ok('PATCH', '/admin/buckets/kho-khach', { locked: false });
  await k.ok('PATCH', '/buckets/kho-khach', { public: true });
  assert.equal((await fetch(pub)).status, 200);

  const l = await admin.ok('GET', '/admin/buckets/kho-khach/objects');
  assert.deepEqual([l.folders, l.files.map((f) => f.key)], [['anh/'], ['b.txt']]);
  const { url } = await admin.ok('POST', '/admin/buckets/kho-khach/open', { key: 'b.txt' });
  assert.equal(await (await fetch(url)).text(), 'bbb');
  assert.ok((await admin.ok('GET', '/admin/logs?kind=admin.file-view')).some((x) => x.detail.includes('kho-khach/b.txt')), 'xem file của khách phải có nhật ký');

  const key = await k.ok('POST', '/keys', { name: 'app' });
  const s3 = new S3Client({ endpoint: S.s3Url, region: 'us-east-1', forcePathStyle: true, maxAttempts: 1, credentials: { accessKeyId: key.accessKey, secretAccessKey: key.secretKey } });
  const read = () => s3.send(new GetObjectCommand({ Bucket: 'kho-khach', Key: 'anh/a.txt' })).then((r) => r.Body.transformToString(), () => 'chặn');
  assert.equal(await read(), 'aaa');
  await admin.ok('PATCH', `/admin/keys/${key.accessKey}`, { locked: true });
  await until(async () => (await read()) === 'chặn');
  assert.equal((await k('PATCH', `/keys/${key.accessKey}`, { enabled: true })).status, 403);
  assert.ok(!JSON.stringify(await admin.ok('GET', '/admin/keys')).includes(key.secretKey));
  await admin.ok('PATCH', `/admin/keys/${key.accessKey}`, { locked: false });
  await until(async () => (await read()) === 'aaa');
  await admin.ok('DELETE', `/admin/keys/${key.accessKey}`);
  await until(async () => (await read()) === 'chặn');

  const share = await k.ok('POST', '/shares', { bucket: 'kho-khach', key: 'b.txt' });
  const token = share.url.split('/').pop();
  await admin.ok('DELETE', `/admin/shares/${(await admin.ok('GET', '/admin/shares?q=khach'))[0].id}`);
  assert.equal((await guest('GET', `/public/shares/${token}`)).status, 404);
  await k.ok('POST', '/boxes', { bucket: 'kho-khach', title: 'Hộp' });
  await admin.ok('DELETE', `/admin/boxes/${(await admin.ok('GET', '/admin/boxes'))[0].id}`);
  assert.equal((await k.ok('GET', '/boxes')).length, 0);

  assert.equal((await admin.ok('POST', '/admin/buckets/kho-khach/delete', { key: 'anh/' })).deleted, 1);
  assert.deepEqual((await k.ok('GET', '/buckets/kho-khach/objects?prefix=')).files.map((f) => f.key), ['b.txt']);
  assert.equal((await admin('DELETE', '/admin/buckets/kho-khach', { confirm: 'sai' })).status, 400);
  await admin.ok('DELETE', '/admin/buckets/kho-khach', { confirm: 'kho-khach' });
  assert.equal((await k.ok('GET', '/buckets')).length, 0);
  assert.ok((await k.ok('GET', '/notifications')).length >= 6);
});

test('thông báo, máy chủ, sao lưu, nhật ký', async () => {
  const before = (await k.ok('GET', '/me')).unread;
  assert.ok((await admin.ok('POST', '/admin/broadcast', { title: 'Chào', body: 'cả nhà' })).sent >= 2);
  assert.equal((await k.ok('GET', '/me')).unread, before + 1);
  const s = await admin.ok('GET', '/admin/system');
  assert.ok(s.minio.total > 0 && s.minio.healthy === s.minio.drives && s.minio.drives > 0, JSON.stringify(s.minio));
  await admin.ok('POST', '/admin/system/rescan');
  await admin.ok('POST', '/admin/system/clean-uploads');
  assert.equal((await admin('POST', '/admin/system/test-mail')).status, 400);
  assert.equal((await admin.ok('GET', '/admin/series')).days.length, 30);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-bk-'));
  fs.writeFileSync(path.join(dir, 'x.db'), await admin.ok('GET', '/admin/backup'));
  const db = new DatabaseSync(path.join(dir, 'x.db'), { readOnly: true });
  assert.ok(db.prepare('SELECT COUNT(*) n FROM users').get().n >= 3);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  db.close(); fs.rmSync(dir, { recursive: true });
  const logs = await admin.ok('GET', '/admin/logs?kind=admin.');
  assert.ok(logs.length && logs.every((x) => x.action.startsWith('admin.')));
  assert.ok((await admin.ok('GET', `/admin/logs?before=${logs[0].id}`)).every((x) => x.id < logs[0].id));
});

test('cài đặt: duyệt đăng ký, chặn email, tắt tính năng, bảo trì', async () => {
  await set({ approve_signup: true, blocked_domains: 'rac.dev', allow_public: false, allow_boxes: false, allow_import: false, contact: 'lien-he@test.local', terms: 'Điều 1' });
  const reg = (email) => guest('POST', '/register', { email, name: 'X', password: 'password-x' });
  assert.equal((await reg('a@mail.rac.dev')).status, 403);
  assert.equal((await reg('cho@test.local')).body.needApproval, true);
  assert.equal((await guest.ok('GET', '/me')).user, null);
  assert.equal((await guest('POST', '/login', { email: 'cho@test.local', password: 'password-x' })).status, 403);
  assert.equal((await admin.ok('GET', '/me')).todo.signups, 1);
  const [u] = (await admin.ok('GET', '/admin/users?status=pending')).users;
  await admin.ok('PATCH', `/admin/users/${u.id}`, { status: 'active' });
  await guest.ok('POST', '/login', { email: 'cho@test.local', password: 'password-x' });
  assert.equal((await k('POST', '/buckets', { name: 'kho-cong-khai', public: true })).status, 403);
  await k.ok('POST', '/buckets', { name: 'kho-rieng' });
  assert.equal((await k('PATCH', '/buckets/kho-rieng', { public: true })).status, 403);
  assert.equal((await k('POST', '/boxes', { bucket: 'kho-rieng', title: 'x' })).status, 403);
  assert.equal((await k('POST', '/imports', { bucket: 'kho-rieng', url: 'http://example.com/a' })).status, 403);
  await set({ maintenance: true });
  assert.equal((await k('GET', '/buckets')).status, 503);
  assert.equal((await guest.ok('GET', '/config')).maintenance, true);
  await admin.ok('GET', '/buckets');
  await set({ maintenance: false });
  await k.ok('GET', '/buckets');
});
