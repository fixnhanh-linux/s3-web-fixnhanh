import crypto from 'node:crypto';
import { S3Client, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, DeleteBucketPolicyCommand, PutBucketPolicyCommand,
  PutBucketVersioningCommand, PutBucketLifecycleConfigurationCommand, DeleteBucketLifecycleCommand,
  CreateBucketCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from './config.js';
import { fail } from './util.js';

const c = config.s3;
const opts = (endpoint) => ({
  endpoint, region: c.region, forcePathStyle: true,
  credentials: { accessKeyId: c.accessKey, secretAccessKey: c.secretKey },
  requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
});
export const s3 = new S3Client(opts(c.endpoint));
// Chỉ dùng để ký URL: trình duyệt nói chuyện trực tiếp với S3 qua địa chỉ công khai.
const signer = new S3Client(opts(c.publicUrl));
export const presign = (cmd, expiresIn = 3600) => getSignedUrl(signer, cmd, { expiresIn });

export const contentDisposition = (type, key) => {
  const name = key.split('/').pop();
  return `${type}; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (x) => '%' + x.charCodeAt(0).toString(16))}`;
};
export const downloadUrl = (Bucket, Key, { inline = false, expires = 3600, VersionId } = {}) =>
  presign(new GetObjectCommand({ Bucket, Key, VersionId, ResponseContentDisposition: contentDisposition(inline ? 'inline' : 'attachment', Key) }), expires);

/* ---- Request ký SigV4 thủ công, dùng cho Admin API của MinIO ---- */
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const hex = (d) => crypto.createHash('sha256').update(d).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (x) => '%' + x.charCodeAt(0).toString(16).toUpperCase());

async function signed(method, path, query = {}, body = Buffer.alloc(0), extra = {}) {
  const u = new URL(c.endpoint);
  const qs = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(String(query[k]))}`).join('&');
  const date = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const h = { host: u.host, 'x-amz-content-sha256': hex(body), 'x-amz-date': date, ...extra };
  const names = Object.keys(h).sort();
  const canon = [method, path, qs, ...names.map((n) => `${n}:${h[n]}`), '', names.join(';'), h['x-amz-content-sha256']].join('\n');
  const scope = `${date.slice(0, 8)}/${c.region}/s3/aws4_request`;
  const sts = ['AWS4-HMAC-SHA256', date, scope, hex(canon)].join('\n');
  const key = ['s3', 'aws4_request'].reduce((k, d) => hmac(k, d), hmac(hmac('AWS4' + c.secretKey, date.slice(0, 8)), c.region));
  const { host, ...headers } = h;
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${c.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${hmac(key, sts).toString('hex')}`;
  const res = await fetch(`${u.origin}${path}${qs ? '?' + qs : ''}`, {
    method, headers, body: body.length ? body : undefined, signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`MinIO ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    err.code = text.match(/"Code":"(\w+)"|<Code>(\w+)</)?.slice(1).find(Boolean);
    throw err;
  }
  return text;
}
const admin = (method, op, query, body) => signed(method, `/minio/admin/v3/${op}`, query, body);

// Định dạng madmin.EncryptData: salt(32) | id | nonce(8) | luồng sio AES-256-GCM.
// id 2 = PBKDF2-SHA256 8192 vòng. Payload của ta luôn nhỏ hơn một khối 16 KiB.
function encrypt(obj) {
  const data = Buffer.from(JSON.stringify(obj));
  if (data.length >= 16384) throw new Error('payload quá lớn');
  const salt = crypto.randomBytes(32);
  const nonce = crypto.randomBytes(8);
  const key = crypto.pbkdf2Sync(c.secretKey, salt, 8192, 32, 'sha256');
  const seal = (seq, aad, plain) => {
    const n = Buffer.alloc(12);
    nonce.copy(n);
    n.writeUInt32LE(seq, 8);
    const g = crypto.createCipheriv('aes-256-gcm', key, n);
    if (aad.length) g.setAAD(aad);
    return Buffer.concat([g.update(plain), g.final(), g.getAuthTag()]);
  };
  const tag = seal(0, Buffer.alloc(0), Buffer.alloc(0));
  return Buffer.concat([salt, Buffer.from([2]), nonce, seal(1, Buffer.concat([Buffer.from([0x80]), tag]), data)]);
}

const ignoreMissing = (p) => p.catch((e) => { if (!/NoSuch(User|Policy)/.test(e.code || '')) throw e; });

export const iam = {
  info: async () => JSON.parse(await admin('GET', 'info', {})),
  addUser: (ak, sk) => admin('PUT', 'add-user', { accessKey: ak }, encrypt({ secretKey: sk, status: 'enabled' })),
  setEnabled: (ak, on) => admin('PUT', 'set-user-status', { accessKey: ak, status: on ? 'enabled' : 'disabled' }),
  putPolicy: (name, doc) => admin('PUT', 'add-canned-policy', { name }, Buffer.from(JSON.stringify(doc))),
  attach: (ak, policyName) => admin('PUT', 'set-user-or-group-policy', { policyName, userOrGroup: ak, isGroup: false }),
  async remove(ak) {
    await ignoreMissing(admin('DELETE', 'remove-user', { accessKey: ak }));
    await ignoreMissing(admin('DELETE', 'remove-canned-policy', { name: policyName(ak) }));
  },
  setQuota: (bucket, quota) => admin('PUT', 'set-bucket-quota', { bucket }, Buffer.from(JSON.stringify({ quota, size: quota, quotatype: 'hard' }))),
};
export const policyName = (ak) => `key-${ak}`;

/** Quyền của một access key: chỉ đúng các bucket của chủ, không bao giờ có quyền quản trị. */
export function keyPolicy(buckets, canWrite, frozen = []) {
  const open = buckets.filter((b) => !frozen.includes(b));
  const arn = (b) => `arn:aws:s3:::${b}`;
  const Statement = [
    // Chặn key tự đẻ ra khoá con để thoát khỏi vòng kiểm soát của web.
    { Effect: 'Deny', Action: ['admin:CreateServiceAccount', 'admin:UpdateServiceAccount'] },
  ];
  if (buckets.length) {
    Statement.push(
      { Effect: 'Allow', Action: ['s3:ListBucket', 's3:ListBucketVersions', 's3:GetBucketLocation', 's3:GetBucketVersioning', 's3:ListBucketMultipartUploads'], Resource: buckets.map(arn) },
      { Effect: 'Allow', Action: ['s3:GetObject', 's3:GetObjectVersion', 's3:GetObjectTagging'], Resource: buckets.map((b) => arn(b) + '/*') });
    if (canWrite.del && open.length) Statement.push({ Effect: 'Allow', Action: ['s3:DeleteObject', 's3:DeleteObjectVersion', 's3:AbortMultipartUpload', 's3:ListMultipartUploadParts'], Resource: open.map((b) => arn(b) + '/*') });
    if (canWrite.put && open.length) Statement.push({ Effect: 'Allow', Action: ['s3:PutObject', 's3:PutObjectTagging'], Resource: open.map((b) => arn(b) + '/*') });
  }
  return { Version: '2012-10-17', Statement };
}

export const bucketOps = {
  create: (Bucket) => s3.send(new CreateBucketCommand({ Bucket })),
  // Xoá bucket kèm toàn bộ dữ liệu và phiên bản (tiện ích riêng của MinIO).
  forceDelete: (bucket) => signed('DELETE', `/${bucket}`, {}, undefined, { 'x-minio-force-delete': 'true' })
    .catch((e) => { if (e.code !== 'NoSuchBucket') throw e; }),
  /** paths: chỉ công khai các thư mục này. */
  setPublic: (Bucket, on, paths = []) => on || paths.length
    ? s3.send(new PutBucketPolicyCommand({ Bucket, Policy: JSON.stringify({ Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Principal: { AWS: ['*'] }, Action: ['s3:GetObject'], Resource: (on ? [''] : paths).map((p) => `arn:aws:s3:::${Bucket}/${p}*`) }] }) }))
    : s3.send(new DeleteBucketPolicyCommand({ Bucket })),
  setVersioning: (Bucket, on) => s3.send(new PutBucketVersioningCommand({ Bucket, VersioningConfiguration: { Status: on ? 'Enabled' : 'Suspended' } })),
  setLifecycle(Bucket, expireDays, noncurrentDays) {
    const Rules = [];
    if (expireDays) Rules.push({ ID: 'expire', Status: 'Enabled', Filter: { Prefix: '' }, Expiration: { Days: expireDays } });
    if (noncurrentDays) Rules.push({ ID: 'noncurrent', Status: 'Enabled', Filter: { Prefix: '' }, NoncurrentVersionExpiration: { NoncurrentDays: noncurrentDays } });
    return s3.send(Rules.length
      ? new PutBucketLifecycleConfigurationCommand({ Bucket, LifecycleConfiguration: { Rules } })
      : new DeleteBucketLifecycleCommand({ Bucket }));
  },
};

/** File `x` và thư mục `x/` cùng tên thì kho giấu mọi file trong thư mục khỏi danh sách, nhìn như bị mất. Vì vậy chặn trước khi tạo. */
export async function noClash(Bucket, key) {
  const folder = key.endsWith('/'), parts = key.replace(/\/+$/, '').split('/'), name = parts.join('/');
  const ups = parts.slice(0, folder ? undefined : -1).map((_, i) => parts.slice(0, i + 1).join('/')).filter((k) => k && !k.endsWith('/'));
  const file = (Key) => s3.send(new HeadObjectCommand({ Bucket, Key })).then(() => Key, (e) => { if (e.$metadata?.httpStatusCode === 404) return null; throw e; });
  const [hit, inside] = await Promise.all([Promise.all(ups.map(file)).then((l) => l.find(Boolean)), folder ? 0 : s3.send(new ListObjectsV2Command({ Bucket, Prefix: `${name}/`, MaxKeys: 1 })).then((p) => p.Contents?.length)]);
  if (hit) fail(409, `Đã có file tên ${hit.split('/').pop()}, nên không tạo được thư mục cùng tên.`);
  if (inside) fail(409, `Đã có thư mục tên ${parts.at(-1)}, nên không tạo được file cùng tên.`);
}
