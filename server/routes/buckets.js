import { Router } from 'express';
import { ListObjectsV2Command, ListObjectVersionsCommand, PutObjectCommand, HeadObjectCommand,
  CopyObjectCommand, DeleteObjectCommand, DeleteObjectsCommand, GetObjectTaggingCommand, PutObjectTaggingCommand } from '@aws-sdk/client-s3';
import { allowed, db, log } from '../db.js';
import { DROP_BUCKET } from '../drops.js';
import { removeBucket } from '../users.js';
import { config } from '../config.js';
import { requireUser } from '../auth.js';
import { s3, downloadUrl, bucketOps, iam, noClash } from '../minio.js';
import { abortUpload, beginUpload, completeUpload, partUrl } from '../uploads.js';
import { expand, listAll, prepareZip, sendZip, takeZip } from '../zip.js';
import { planOf, usageOf, syncKeys, touch } from '../usage.js';
import { access, applyLifecycle, applyPublic, assertOpen, isPublicKey, pathsOf } from '../stores.js';
import { fail, hit, int, objectKey, str } from '../util.js';

const r = Router();
r.use(requireUser);
const MB = 1024 * 1024;

const view = (b) => ({ name: b.name, public: !!b.public, versioning: !!b.versioning, expireDays: b.expire_days,
  noncurrentDays: b.noncurrent_days, bytes: b.used_bytes, objects: b.objects, createdAt: b.created_at,
  tags: JSON.parse(b.tags || '[]'), publicPaths: pathsOf(b), noPublic: !!b.no_public, frozen: !!b.frozen, site: !!b.site, siteUrl: `${config.appUrl}/w/${b.name}/`,
  mirrorTo: b.mirror_to || null, mirrorAt: b.mirror_at || null, mirrorNote: b.mirror_note });
const guestView = (b) => ({ ...view(b), tags: [], mirrorTo: null, mirrorAt: null, mirrorNote: '', owner: b.owner, canWrite: !!b.can_write });

const GUEST_READ = new Set(['GET objects', 'GET url', 'GET info', 'GET versions', 'GET stats', 'GET headers', 'GET tags', 'HEAD objects', 'POST zip', 'POST transfer']); // transfer tự kiểm tra thêm bên dưới
const GUEST_WRITE = new Set(['POST uploads', 'POST folders', 'POST delete', 'POST headers', 'POST tags']);
const CHANGES = new Set(['uploads', 'folders', 'delete', 'restore', 'purge', 'headers', 'tags']);
r.param('bucket', (req, _res, next, name) => {
  const { b, member } = access(name, req.user.id);
  // Khách được chia sẻ chỉ làm được đúng những việc trong danh sách này.
  if (member) {
    const what = `${req.method} ${req.path.split('/')[3] || ''}`;
    if (!GUEST_READ.has(what) && !(GUEST_WRITE.has(what) && member.can_write)) fail(403, GUEST_WRITE.has(what) ? 'Chủ kho chỉ cho bạn xem kho này.' : 'Chỉ chủ kho làm được việc này.');
  }
  if (CHANGES.has(req.path.split('/')[3] || '') && req.method === 'POST') assertOpen(b);
  req.bucket = b; req.member = member;
  next();
});

/* ---- Bucket ---- */
r.get('/buckets', (req, res) => res.json([...db.all('SELECT * FROM buckets WHERE user_id=? ORDER BY name', req.user.id).map(view),
  ...(req.query.shared ? db.all("SELECT b.*, m.can_write, u.email owner FROM bucket_members m JOIN buckets b ON b.name=m.bucket JOIN users u ON u.id=b.user_id WHERE m.user_id=? AND m.accepted=1 AND u.status='active' ORDER BY b.name", req.user.id).map(guestView) : [])]));

const creating = new Map(); // tên đang tạo -> chủ
r.post('/buckets', async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name) || name.startsWith('xn--') || name.endsWith('-s3alias') || name === 'minio')
    fail(400, 'Tên bucket dài 3–63 ký tự, chỉ gồm chữ thường, số và dấu gạch ngang, không bắt đầu hay kết thúc bằng gạch ngang.');
  if (name === DROP_BUCKET) fail(409, 'Tên bucket này đã có người dùng. Hãy chọn tên khác.');
  if (req.body.public && !allowed('allow_public')) fail(403, 'Trang đang không cho phép bucket công khai.');
  const plan = planOf(req.user.id);
  if (usageOf(req.user.id).buckets + [...creating.values()].filter((u) => u === req.user.id).length >= plan.max_buckets) fail(403, `Gói ${plan.name} cho phép tối đa ${plan.max_buckets} bucket.`);
  if (creating.has(name) || db.get('SELECT 1 FROM buckets WHERE name=?', name)) fail(409, 'Tên bucket đã có người dùng. Hãy chọn tên khác.');
  // Chỉ ghi nhận chủ sau khi MinIO đã tạo thật. Ghi trước thì trong tích tắc, người xin một tên
  // đã có sẵn trên MinIO được coi là chủ và mở được file trong đó.
  creating.set(name, req.user.id);
  try {
    await bucketOps.create(name);
    db.run('INSERT INTO buckets(name,user_id,created_at) VALUES(?,?,?)', name, req.user.id, Date.now());
  } catch (e) {
    if (/BucketAlready/.test(e.name)) fail(409, 'Tên bucket đã có người dùng. Hãy chọn tên khác.');
    throw e;
  } finally { creating.delete(name); }
  await iam.setQuota(name, plan.quota_bytes);
  if (req.body.public) { await bucketOps.setPublic(name, true); db.run('UPDATE buckets SET public=1 WHERE name=?', name); }
  if (req.body.versioning) { await bucketOps.setVersioning(name, true); db.run('UPDATE buckets SET versioning=1 WHERE name=?', name); }
  await syncKeys(req.user.id);
  log(req, req.user.id, 'bucket.create', name);
  res.json({ ok: true });
});

r.patch('/buckets/:bucket', async (req, res) => {
  const { name } = req.bucket;
  const b = req.body;
  const changes = [];
  if (typeof b.public === 'boolean' && b.public !== !!req.bucket.public) {
    if (b.public && req.bucket.public_locked) fail(403, 'Quản trị viên đã khoá quyền công khai của bucket này.');
    if (b.public && !allowed('allow_public')) fail(403, 'Trang đang không cho phép bucket công khai.');
    if (b.public && (b.noPublic ?? req.bucket.no_public)) fail(403, 'Kho đang chặn công khai. Hãy bỏ chặn trước.');
    db.run(`UPDATE buckets SET public=?${b.public ? '' : ', site=0'} WHERE name=?`, +b.public, name);
    await applyPublic(name);
    changes.push(b.public ? 'công khai' : 'riêng tư');
  }
  if (typeof b.versioning === 'boolean' && b.versioning !== !!req.bucket.versioning) {
    await bucketOps.setVersioning(name, b.versioning);
    db.run('UPDATE buckets SET versioning=? WHERE name=?', +b.versioning, name);
    changes.push(b.versioning ? 'bật phiên bản' : 'tắt phiên bản');
  }
  if (b.expireDays !== undefined || b.noncurrentDays !== undefined) {
    const exp = int(b.expireDays ?? req.bucket.expire_days, 'Số ngày', { max: 3650 });
    const non = int(b.noncurrentDays ?? req.bucket.noncurrent_days, 'Số ngày', { max: 3650 });
    if (exp !== req.bucket.expire_days || non !== req.bucket.noncurrent_days) {
      await applyLifecycle({ ...req.bucket, expire_days: exp, noncurrent_days: non });
      db.run('UPDATE buckets SET expire_days=?, noncurrent_days=? WHERE name=?', exp, non, name);
      changes.push(`tự xoá: ${exp || 'không'} / bản cũ: ${non || 'không'}`);
    }
  }
  if (b.tags !== undefined) {
    if (!Array.isArray(b.tags) || b.tags.length > 10) fail(400, 'Mỗi kho có tối đa 10 nhãn.');
    const tags = [...new Set(b.tags.map((t) => str(t, 'Nhãn', { max: 40 })))];
    db.run('UPDATE buckets SET tags=? WHERE name=?', JSON.stringify(tags), name);
    changes.push(`nhãn: ${tags.join(', ') || 'không'}`);
  }
  if (typeof b.noPublic === 'boolean' && b.noPublic !== !!req.bucket.no_public) {
    db.run(`UPDATE buckets SET no_public=?${b.noPublic ? ", public=0, public_paths='', site=0" : ''} WHERE name=?`, +b.noPublic, name);
    await applyPublic(name);
    changes.push(b.noPublic ? 'chặn công khai' : 'bỏ chặn công khai');
  }
  const now = () => db.get('SELECT * FROM buckets WHERE name=?', name);
  if (b.publicPaths !== undefined) {
    if (!Array.isArray(b.publicPaths) || b.publicPaths.length > 20) fail(400, 'Chọn tối đa 20 thư mục.');
    const paths = [...new Set(b.publicPaths.map((p) => objectKey(`${String(p).trim().replace(/^\/+|\/+$/g, '')}/`, { folder: true })))];
    if (paths.some((p) => /[*?$"]/.test(p))) fail(400, 'Tên thư mục công khai không được có ký tự * ? $ ".'); // các ký tự này có nghĩa riêng trong quyền của kho
    if (paths.length) {
      if (now().public_locked) fail(403, 'Quản trị viên đã khoá quyền công khai của bucket này.');
      if (!allowed('allow_public')) fail(403, 'Trang đang không cho phép bucket công khai.');
      if (now().no_public) fail(403, 'Kho đang chặn công khai. Hãy bỏ chặn trước.');
    }
    db.run('UPDATE buckets SET public_paths=? WHERE name=?', paths.length ? JSON.stringify(paths) : '', name);
    await applyPublic(name);
    changes.push(`thư mục công khai: ${paths.join(', ') || 'không'}`);
  }
  if (typeof b.site === 'boolean' && b.site !== !!now().site) {
    if (b.site && !now().public) fail(400, 'Trang web cần kho công khai. Hãy công khai kho trước.');
    db.run('UPDATE buckets SET site=? WHERE name=?', +b.site, name);
    changes.push(b.site ? 'bật trang web' : 'tắt trang web');
  }
  if (typeof b.frozen === 'boolean' && b.frozen !== !!req.bucket.frozen) {
    db.run('UPDATE buckets SET frozen=? WHERE name=?', +b.frozen, name);
    try { await syncKeys(req.user.id); await applyLifecycle(now()); } catch (e) { db.run('UPDATE buckets SET frozen=? WHERE name=?', +!b.frozen, name); await syncKeys(req.user.id).catch(() => {}); throw e; }
    changes.push(b.frozen ? 'khoá kho' : 'mở khoá kho');
  }
  if (b.mirrorTo !== undefined && (b.mirrorTo || '') !== req.bucket.mirror_to) {
    const to = String(b.mirrorTo || '');
    if (to) {
      const d = db.get('SELECT * FROM buckets WHERE name=? AND user_id=?', to, req.user.id) || fail(404, 'Không tìm thấy kho nhận.');
      if (to === name) fail(400, 'Kho nhận phải là kho khác.');
      if (d.mirror_to || db.get('SELECT 1 FROM buckets WHERE mirror_to=?', name)) fail(400, 'Hai kho không sao qua lại hoặc nối đuôi nhau được.');
      if (db.get('SELECT 1 FROM buckets WHERE mirror_to=?', to)) fail(400, 'Kho nhận này đang nhận bản sao của kho khác.');
      assertOpen(d);
      if ((await s3.send(new ListObjectsV2Command({ Bucket: to, MaxKeys: 1 }))).KeyCount) fail(409, 'Kho nhận phải trống, để không ghi đè file sẵn có.');
    }
    db.run("UPDATE buckets SET mirror_to=?, mirror_at=0, mirror_note='' WHERE name=?", to, name);
    changes.push(to ? `tự sao sang ${to}` : 'tắt tự sao');
  }
  if (changes.length) log(req, req.user.id, 'bucket.update', `${name}: ${changes.join(', ')}`);
  res.json(view(db.get('SELECT * FROM buckets WHERE name=?', name)));
});

r.delete('/buckets/:bucket', async (req, res) => {
  const { name } = req.bucket;
  if (req.body?.confirm !== name) fail(400, 'Nhập đúng tên bucket để xác nhận xoá.');
  assertOpen(req.bucket);
  await removeBucket(req.bucket);
  log(req, req.user.id, 'bucket.delete', name);
  res.json({ ok: true });
});

/* ---- Duyệt file ---- */
const publicUrl = (b, key) => `${config.s3.publicUrl}/${b}/${key.split('/').map(encodeURIComponent).join('/')}`;

r.get('/buckets/:bucket/objects', async (req, res) => {
  const { name } = req.bucket;
  const favs = new Set(db.all('SELECT key FROM favorites WHERE user_id=? AND bucket=?', req.user.id, name).map((f) => f.key));
  const prefix = String(req.query.prefix || '');
  const q = String(req.query.q || '').trim().toLowerCase();
  const thumb = (o) => (/\.(jpe?g|png|gif|webp|avif|svg)$/i.test(o.Key) && o.Size < 5 * MB ? downloadUrl(name, o.Key, { inline: true }) : undefined);
  const file = async (o) => ({ fav: favs.has(o.Key), thumb: await thumb(o), key: o.Key, size: o.Size, modified: o.LastModified, etag: o.ETag?.replace(/"/g, ''), url: isPublicKey(req.bucket, o.Key) ? publicUrl(name, o.Key) : undefined });
  if (q) {
    const files = [];
    let scanned = 0;
    for await (const o of listAll(name, prefix)) {
      if (o.Key.slice(prefix.length).toLowerCase().includes(q) && !o.Key.endsWith('/')) files.push(await file(o));
      if (files.length >= 500 || ++scanned >= 50000) break;
    }
    return res.json({ folders: [], files, partial: files.length >= 500 || scanned >= 50000 });
  }
  const p = await s3.send(new ListObjectsV2Command({ Bucket: name, Prefix: prefix, Delimiter: '/', MaxKeys: 500, ContinuationToken: req.query.next || undefined }));
  res.json({
    favFolders: [...favs].filter((k) => k.endsWith('/')),
    folders: (p.CommonPrefixes || []).map((c) => c.Prefix),
    files: await Promise.all((p.Contents || []).filter((o) => o.Key !== prefix).map(file)),
    next: p.NextContinuationToken,
  });
});

r.post('/buckets/:bucket/folders', async (req, res) => {
  const key = objectKey(String(req.body.path || '').replace(/\/*$/, '/'), { folder: true });
  await noClash(req.bucket.name, key);
  await s3.send(new PutObjectCommand({ Bucket: req.bucket.name, Key: key, Body: '' }));
  res.json({ ok: true });
});

r.get('/buckets/:bucket/url', async (req, res) => {
  const key = objectKey(req.query.key);
  const expires = int(req.query.expires || 3600, 'Thời hạn', { min: 60, max: 604800 });
  res.json({ url: await downloadUrl(req.bucket.name, key, { inline: req.query.inline === '1', expires, VersionId: req.query.version || undefined }) });
});

r.get('/buckets/:bucket/info', async (req, res) => {
  const Key = objectKey(req.query.key);
  const h = await s3.send(new HeadObjectCommand({ Bucket: req.bucket.name, Key }));
  res.json({ key: Key, size: h.ContentLength, type: h.ContentType, modified: h.LastModified, etag: h.ETag?.replace(/"/g, ''),
    url: isPublicKey(req.bucket, Key) ? publicUrl(req.bucket.name, Key) : null });
});

/* ---- Headers và thẻ của từng file ---- */
const HEADS = { 'content-type': 'ContentType', 'cache-control': 'CacheControl', 'content-disposition': 'ContentDisposition', 'content-encoding': 'ContentEncoding', 'content-language': 'ContentLanguage' };
r.get('/buckets/:bucket/headers', async (req, res) => {
  const h = await s3.send(new HeadObjectCommand({ Bucket: req.bucket.name, Key: objectKey(req.query.key) }));
  res.json({ etag: h.ETag?.replace(/"/g, ''), headers: Object.fromEntries(Object.entries(HEADS).filter(([, f]) => h[f]).map(([n, f]) => [n, h[f]])), meta: h.Metadata || {},
    fixed: { 'content-length': String(h.ContentLength), 'last-modified': h.LastModified?.toUTCString(), etag: h.ETag, expires: h.ExpiresString, 'x-amz-version-id': h.VersionId } });
});
/** Kho S3 không sửa được headers tại chỗ, phải chép file đè lên chính nó. Thẻ và nội dung giữ nguyên. */
r.post('/buckets/:bucket/headers', async (req, res) => {
  const Bucket = req.bucket.name, Key = objectKey(req.body.key);
  const pairs = (o, what) => { if (!o || typeof o !== 'object' || Array.isArray(o)) fail(400, `${what} không hợp lệ.`); return Object.entries(o).map(([n, v]) => {
    if (typeof v !== 'string' || !/^[\x20-\x7e]*$/.test(v)) fail(400, `Giá trị của ${n.slice(0, 60)} chỉ được dùng chữ không dấu, số và ký hiệu.`);
    return [n.trim().toLowerCase(), v.trim()];
  }).filter(([, v]) => v); };
  const heads = pairs(req.body.headers, 'Headers'), meta = pairs(req.body.meta ?? {}, 'Headers riêng');
  for (const [n] of heads) if (!Object.hasOwn(HEADS, n)) fail(400, `Không đổi được header ${n.slice(0, 60)}.`);
  for (const [n] of meta) if (!/^[a-z0-9][a-z0-9._-]{0,99}$/.test(n)) fail(400, 'Tên header riêng chỉ gồm chữ không dấu, số, dấu gạch và dấu chấm.');
  if (heads.some(([, v]) => v.length > 1000) || meta.reduce((n, [k, v]) => n + k.length + v.length, 0) > 2000) fail(400, 'Headers quá dài.');
  const h = await s3.send(new HeadObjectCommand({ Bucket, Key }));
  if (req.body.etag && h.ETag?.replace(/"/g, '') !== req.body.etag) fail(409, 'File vừa được sửa ở nơi khác. Hãy mở lại rồi thử lại.');
  if (h.ContentLength > 5 * 1024 ** 3) fail(400, 'File trên 5 GB không sửa headers được. Hãy gửi lại file.');
  if (req.bucket.versioning) { const u = usageOf(req.bucket.user_id); if (u.bytes + u.pending + h.ContentLength > planOf(req.bucket.user_id).quota_bytes) fail(413, 'Không đủ dung lượng trống.'); } // kho giữ bản cũ thì bản trước vẫn tính chỗ
  const until = h.ExpiresString ? new Date(h.ExpiresString) : null;
  await s3.send(new CopyObjectCommand({ Bucket, Key, CopySource: `${Bucket}/${encodeURIComponent(Key)}`, CopySourceIfMatch: h.ETag, MetadataDirective: 'REPLACE', Metadata: Object.fromEntries(meta),
    ContentType: 'application/octet-stream', ...Object.fromEntries(heads.map(([n, v]) => [HEADS[n], v])), Expires: until && !Number.isNaN(+until) ? until : undefined, StorageClass: h.StorageClass, WebsiteRedirectLocation: h.WebsiteRedirectLocation }))
    .catch((e) => { if (e.$metadata?.httpStatusCode === 412) fail(409, 'File vừa được sửa ở nơi khác. Hãy mở lại rồi thử lại.'); throw e; });
  touch(Bucket);
  log(req, req.user.id, 'file.headers', `${Bucket}/${Key}`);
  res.json({ ok: true });
});
r.get('/buckets/:bucket/tags', async (req, res) => {
  const t = await s3.send(new GetObjectTaggingCommand({ Bucket: req.bucket.name, Key: objectKey(req.query.key) }));
  res.json((t.TagSet || []).map((x) => ({ key: x.Key, value: x.Value })));
});
r.post('/buckets/:bucket/tags', async (req, res) => {
  const Bucket = req.bucket.name, Key = objectKey(req.body.key), list = req.body.tags;
  if (!Array.isArray(list) || list.length > 10) fail(400, 'Mỗi file có tối đa 10 thẻ.');
  const good = /^[A-Za-z0-9 +\-=._:/@]*$/; // MinIO không nhận chữ có dấu
  const TagSet = list.map((x) => { const k = str(x?.key, 'Tên thẻ', { max: 128 }), v = str(x?.value ?? '', 'Giá trị', { min: 0, max: 256 }); if (!good.test(k) || !good.test(v)) fail(400, 'Thẻ chỉ gồm chữ không dấu, số, dấu cách và các dấu + - = . _ : / @'); return { Key: k, Value: v }; });
  if (new Set(TagSet.map((t) => t.Key)).size !== TagSet.length) fail(400, 'Có hai thẻ trùng tên.');
  await s3.send(new PutObjectTaggingCommand({ Bucket, Key, Tagging: { TagSet } }));
  log(req, req.user.id, 'file.tags', `${Bucket}/${Key}`);
  res.json({ ok: true });
});

/* ---- Kho đang tốn chỗ vì đâu ---- */
const KINDS = { image: 'jpg jpeg png gif webp avif svg bmp heic heif tif tiff ico psd raw cr2 nef', video: 'mp4 mov mkv avi webm m4v wmv flv mpg mpeg 3gp', audio: 'mp3 wav flac m4a aac ogg wma opus', doc: 'pdf doc docx xls xlsx ppt pptx txt md csv rtf odt ods odp epub', zip: 'zip rar 7z tar gz tgz bz2 xz iso' };
const kindOf = new Map(Object.entries(KINDS).flatMap(([k, l]) => l.split(' ').map((x) => [x, k])));
r.get('/buckets/:bucket/stats', async (req, res) => {
  hit(`stats:${req.user.id}`, 60, 600000);
  const kinds = Object.fromEntries([...Object.keys(KINDS), 'other'].map((k) => [k, { size: 0, count: 0 }])), folders = new Map(), same = new Map();
  let biggest = [], size = 0, count = 0, partial = false;
  const top = () => { biggest = biggest.sort((a, b) => b.size - a.size).slice(0, 200); };
  for await (const o of listAll(req.bucket.name, '')) {
    if (o.Key.endsWith('/') && !o.Size) continue;
    if (count >= 300000) { partial = true; break; }
    count++; size += o.Size;
    const base = o.Key.split('/').pop(), k = kinds[(base.includes('.') && kindOf.get(base.split('.').pop().toLowerCase())) || 'other'];
    k.size += o.Size; k.count++;
    const dir = o.Key.includes('/') ? o.Key.slice(0, o.Key.indexOf('/') + 1) : '', f = folders.get(dir) || { key: dir, size: 0, count: 0 };
    f.size += o.Size; f.count++; folders.set(dir, f);
    const file = { key: o.Key, size: o.Size, modified: o.LastModified };
    biggest.push(file); if (biggest.length > 5000) top();
    if (o.Size && o.ETag) { const id = `${o.ETag.replace(/"/g, '')}:${o.Size}`, g = same.get(id); if (g) g.push(file); else same.set(id, [file]); } // cùng dấu và cùng cỡ là cùng nội dung
  }
  top();
  const dups = [...same].filter(([, l]) => l.length > 1).map(([id, l]) => ({ id, size: l[0].size, files: l.sort((a, b) => a.modified - b.modified || (a.key < b.key ? -1 : 1)) })).sort((a, b) => b.size * (b.files.length - 1) - a.size * (a.files.length - 1));
  const wasted = dups.reduce((n, g) => n + g.size * (g.files.length - 1), 0);
  res.json({ size, count, partial, kinds, biggest, wasted, folders: [...folders.values()].sort((a, b) => b.size - a.size).slice(0, 500), dups: dups.slice(0, 300).map((g) => ({ ...g, files: g.files.slice(0, 200).map(({ key, modified }) => ({ key, modified })) })) });
});

/* ---- Tải lên: trình duyệt gửi thẳng tới MinIO bằng URL đã ký ---- */
r.post('/buckets/:bucket/uploads', async (req, res) => res.json(await beginUpload({
  userId: req.bucket.user_id, actor: req.user.id, bucket: req.bucket.name, key: objectKey(req.body.key), size: int(req.body.size, 'Kích thước file'), type: req.body.type })));
const upload = (req) => db.get("SELECT * FROM uploads WHERE id=? AND COALESCE(actor,user_id)=? AND kind='web' AND box_id IS NULL", req.params.id, req.user.id) || fail(404, 'Lượt tải lên không còn hiệu lực.');
r.get('/uploads/:id/part/:n', async (req, res) => res.json({ url: await partUrl(upload(req), req.params.n) }));
r.post('/uploads/:id/complete', async (req, res) => {
  const u = upload(req);
  await completeUpload(u);
  log(req, req.user.id, 'file.upload', `${u.bucket}/${u.key}`);
  res.json({ ok: true });
});
r.delete('/uploads/:id', async (req, res) => { await abortUpload(upload(req)); res.json({ ok: true }); });

/* ---- Xoá, đổi tên, di chuyển, sao chép ---- */
function selection(req) {
  const keys = req.body.keys;
  if (!Array.isArray(keys) || !keys.length || keys.length > 1000) fail(400, 'Chọn từ 1 đến 1000 mục.');
  return keys.map((k) => objectKey(k, { folder: String(k).endsWith('/') }));
}
async function deleteObjects(Bucket, objects) {
  for (let i = 0; i < objects.length; i += 1000) {
    const d = await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: objects.slice(i, i + 1000), Quiet: true } }));
    if (d.Errors?.length) throw new Error(`Xoá lỗi: ${d.Errors[0].Key}: ${d.Errors[0].Message}`);
  }
}

r.post('/buckets/:bucket/delete', async (req, res) => {
  const { name } = req.bucket;
  const picked = selection(req);
  const keys = [...(await expand(name, picked)).keys()];
  await deleteObjects(name, keys.map((Key) => ({ Key })));
  for (const k of new Set([...picked, ...keys])) for (const t of ['shares', 'favorites']) db.run(`DELETE FROM ${t} WHERE bucket=? AND key=?`, name, k);
  touch(name);
  log(req, req.user.id, 'file.delete', `${name}: ${keys.length} file${keys.length === 1 ? ` (${keys[0]})` : ''}`);
  res.json({ deleted: keys.length });
});

/** Liên kết chia sẻ và mục ghim đi theo file khi đổi chỗ. */
function relink(bucket, key, toBucket, toKey) {
  for (const t of ['shares', 'favorites']) db.run(`UPDATE OR REPLACE ${t} SET bucket=?, key=? WHERE bucket=? AND key=?`, toBucket, toKey, bucket, key);
}
const unlink = (bucket, key) => { for (const t of ['shares', 'favorites']) db.run(`DELETE FROM ${t} WHERE bucket=? AND key=?`, bucket, key); };
r.post('/buckets/:bucket/transfer', async (req, res) => {
  const { name } = req.bucket;
  const { mode } = req.body;
  if (!['move', 'copy', 'rename'].includes(mode)) fail(400, 'Thao tác không hợp lệ.');
  const dest = String(req.body.toBucket || name);
  const target = dest === name ? { b: req.bucket, member: req.member } : access(dest, req.user.id);
  if ((target.member && !target.member.can_write) || (mode !== 'copy' && req.member && !req.member.can_write)) fail(403, 'Chủ kho chỉ cho bạn xem kho này.');
  assertOpen(target.b);
  if (mode !== 'copy') assertOpen(req.bucket);
  const payer = target.b.user_id, moved = payer !== req.bucket.user_id; // sang kho của người khác thì tính vào dung lượng của người đó
  const sel = selection(req);
  let to = String(req.body.to || '');
  if (mode === 'rename' && sel.length !== 1) fail(400, 'Mỗi lần chỉ đổi tên được một mục.');
  if (mode !== 'rename' && to) to = objectKey(to.replace(/\/*$/, '/'), { folder: true });

  const jobs = [], folders = [];
  for (const k of sel) {
    const folder = k.endsWith('/');
    let target;
    if (mode === 'rename') {
      const newName = String(req.body.name || '').trim();
      if (newName.includes('/')) fail(400, 'Tên không được chứa dấu /.');
      const parent = k.replace(/[^/]+\/?$/, '');
      target = objectKey(parent + newName + (folder ? '/' : ''), { folder });
    } else if (req.body.name !== undefined) { // chuyển và đổi tên trong một bước, app ổ đĩa cần
      const newName = String(req.body.name);
      if (sel.length !== 1 || !newName || newName.includes('/')) fail(400, 'Tên mới không hợp lệ.');
      target = objectKey(to + newName + (folder ? '/' : ''), { folder });
    } else target = to + k.replace(/\/$/, '').split('/').pop() + (folder ? '/' : '');
    if (dest === name && target === k) fail(400, 'Nguồn và đích trùng nhau.');
    if (folder && dest === name && target.startsWith(k)) fail(400, 'Không thể đưa thư mục vào chính nó.');
    if (mode === 'rename') {
      const hitObj = await s3.send(new ListObjectsV2Command({ Bucket: name, Prefix: target, MaxKeys: 1 }));
      if (hitObj.Contents?.some((o) => folder || o.Key === target)) fail(409, 'Đã có mục trùng tên.');
    }
    await noClash(dest, target);
    if (folder) folders.push([k, target]);
    if (folder) for await (const o of listAll(name, k)) jobs.push({ from: o.Key, to: target + o.Key.slice(k.length), size: o.Size });
    else {
      const h = await s3.send(new HeadObjectCommand({ Bucket: name, Key: k }));
      jobs.push({ from: k, to: target, size: h.ContentLength });
    }
  }
  if (mode === 'copy' || req.bucket.versioning || moved) {
    const u = usageOf(payer);
    if (u.bytes + u.pending + jobs.reduce((n, j) => n + j.size, 0) > planOf(payer).quota_bytes) fail(413, 'Không đủ dung lượng trống.');
  }
  for (const j of jobs) {
    await s3.send(new CopyObjectCommand({ Bucket: dest, Key: j.to, CopySource: `${name}/${encodeURIComponent(j.from)}` }));
    if (mode !== 'copy') {
      await s3.send(new DeleteObjectCommand({ Bucket: name, Key: j.from }));
      if (moved) unlink(name, j.from); else relink(name, j.from, dest, j.to);
    }
  }
  if (mode !== 'copy') for (const [from, target] of folders) {
    if (moved) { unlink(name, from); continue; }
    relink(name, from, dest, target);
    db.run('UPDATE boxes SET bucket=?, prefix=? || substr(prefix, ?) WHERE bucket=? AND substr(prefix, 1, ?)=?', dest, target, [...from].length + 1, name, [...from].length, from);
  }
  touch(name);
  if (dest !== name) touch(dest);
  log(req, req.user.id, `file.${mode}`, `${name}: ${jobs.length} file → ${dest}/${mode === 'rename' ? jobs[0]?.to ?? '' : to}`);
  res.json({ count: jobs.length });
});

/* ---- Phiên bản và thùng rác ---- */
r.get('/buckets/:bucket/versions', async (req, res) => {
  const Key = objectKey(req.query.key);
  const p = await s3.send(new ListObjectVersionsCommand({ Bucket: req.bucket.name, Prefix: Key }));
  res.json((p.Versions || []).filter((v) => v.Key === Key).map((v) => ({ id: v.VersionId, size: v.Size, modified: v.LastModified, latest: v.IsLatest })));
});

r.get('/buckets/:bucket/trash', async (req, res) => {
  const items = [];
  let KeyMarker, VersionIdMarker, pages = 0;
  do {
    const p = await s3.send(new ListObjectVersionsCommand({ Bucket: req.bucket.name, KeyMarker, VersionIdMarker }));
    for (const m of p.DeleteMarkers || []) if (m.IsLatest) items.push({ key: m.Key, marker: m.VersionId, deleted: m.LastModified });
    if (!p.IsTruncated) break;
    KeyMarker = p.NextKeyMarker; VersionIdMarker = p.NextVersionIdMarker;
  } while (++pages < 50 && items.length < 1000);
  res.json(items);
});

r.post('/buckets/:bucket/restore', async (req, res) => {
  const Bucket = req.bucket.name;
  const Key = objectKey(req.body.key, { folder: String(req.body.key).endsWith('/') });
  if (req.body.marker) {
    // Gỡ dấu xoá, chỉ khi mã đó đúng là dấu xoá (nếu không sẽ xoá nhầm dữ liệu thật).
    const p = await s3.send(new ListObjectVersionsCommand({ Bucket, Prefix: Key }));
    if (!p.DeleteMarkers?.some((m) => m.Key === Key && m.VersionId === req.body.marker && m.IsLatest)) fail(404, 'File này không còn trong thùng rác.');
    await s3.send(new DeleteObjectCommand({ Bucket, Key, VersionId: req.body.marker }));
  } else {
    const VersionId = String(req.body.version || fail(400, 'Thiếu phiên bản.'));
    const h = await s3.send(new HeadObjectCommand({ Bucket, Key, VersionId }));
    const u = usageOf(req.user.id);
    if (u.bytes + u.pending + h.ContentLength > planOf(req.user.id).quota_bytes) fail(413, 'Không đủ dung lượng trống.');
    await s3.send(new CopyObjectCommand({ Bucket, Key, CopySource: `${Bucket}/${encodeURIComponent(Key)}?versionId=${encodeURIComponent(VersionId)}` }));
  }
  touch(Bucket);
  log(req, req.user.id, 'file.restore', `${Bucket}/${Key}`);
  res.json({ ok: true });
});

/** Xoá vĩnh viễn các bản cũ. Có `keys`: chỉ dọn các file đó trong thùng rác; không có: dọn cả bucket. */
r.post('/buckets/:bucket/purge', async (req, res) => {
  const Bucket = req.bucket.name;
  const only = Array.isArray(req.body.keys) ? new Set(req.body.keys.map(String)) : null;
  const doomed = [];
  let KeyMarker, VersionIdMarker;
  for (;;) {
    const p = await s3.send(new ListObjectVersionsCommand({ Bucket, KeyMarker, VersionIdMarker }));
    for (const v of p.Versions || []) if (!v.IsLatest) doomed.push(v);
    for (const m of p.DeleteMarkers || []) doomed.push(m);
    if (!p.IsTruncated) break;
    KeyMarker = p.NextKeyMarker; VersionIdMarker = p.NextVersionIdMarker;
  }
  const trashed = new Set(doomed.filter((d) => d.IsLatest).map((d) => d.Key));
  const list = doomed.filter((d) => !only || (only.has(d.Key) && trashed.has(d.Key)));
  // Bản dữ liệu trước, dấu xoá sau: nếu dừng giữa chừng, file cũ không sống lại.
  list.sort((a, b) => ('Size' in b) - ('Size' in a));
  await deleteObjects(Bucket, list.map((v) => ({ Key: v.Key, VersionId: v.VersionId })));
  touch(Bucket);
  log(req, req.user.id, 'trash.purge', `${Bucket}: ${list.length} bản`);
  res.json({ deleted: list.length });
});

/* ---- Tải nhiều file dạng ZIP ---- */
r.post('/buckets/:bucket/zip', (req, res) => { hit(`zip:${req.user.id}`, 60, 60000); const loose = req.body.loose === true; res.json({ url: `/api/${loose ? 'public/' : ''}zip/${prepareZip(req.user.id, req.bucket.name, selection(req), undefined, loose)}` }); });
r.get('/zip/:id', async (req, res) => {
  const z = takeZip(req.params.id, req.user.id);
  access(z.bucket, req.user.id);
  await sendZip(res, z);
});

export default r;
