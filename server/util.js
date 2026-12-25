import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(pw, salt, 64)).toString('hex')}`;
}
export async function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const got = await scrypt(String(pw), Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(got, Buffer.from(hash, 'hex'));
}
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (n = 32) => crypto.randomBytes(n).toString('base64url');

/* ---- TOTP (RFC 6238) ---- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newTotpSecret() {
  return Array.from(crypto.randomBytes(32), (b) => B32[b & 31]).join('');
}
export function totp(secret, step = Math.floor(Date.now() / 30000)) {
  let bits = '';
  for (const c of secret) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', key).update(msg).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export function checkTotp(secret, code) {
  const now = Math.floor(Date.now() / 30000);
  const c = String(code || '').replace(/\s/g, '');
  return [-1, 0, 1].some((d) => totp(secret, now + d) === c);
}

/* ---- Giới hạn tần suất (trong bộ nhớ) ---- */
const hits = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
}, 60000).unref();
export function hit(key, max, windowMs) {
  const now = Date.now();
  let r = hits.get(key);
  if (!r || r.reset < now) hits.set(key, (r = { n: 0, reset: now + windowMs }));
  if (++r.n > max) fail(429, `Bạn thao tác quá nhanh. Thử lại sau ${Math.ceil((r.reset - now) / 1000)} giây.`);
}
/** Thử mật khẩu của một liên kết: 10 lần sai trong 10 phút thì chặn. Đếm trước khi kiểm tra rồi trả lại nếu đúng,
    để gửi nhiều lượt cùng lúc cũng không đoán được nhiều hơn. */
export async function guard(name, req, pass, stored) {
  const key = `${name}:${ipGroup(req.ip)}`, now = Date.now();
  let r = hits.get(key);
  if (!r || r.reset < now) hits.set(key, (r = { n: 0, reset: now + 600000 }));
  if (r.n >= 10) fail(429, 'Sai mật khẩu quá nhiều lần. Thử lại sau ít phút.');
  r.n++;
  if (!(await checkPassword(pass || '', stored))) fail(403, 'Mật khẩu không đúng.');
  r.n--;
}
/** Một nhà mạng cấp cả dải /64 cho một người dùng IPv6, nên tính theo dải. */
export const ipGroup = (ip = '') => {
  if (!ip.includes(':') || ip.includes('.')) return ip.replace(/^::ffff:/, '');
  const [a, b = ''] = ip.split('::');
  const head = a.split(':').filter(Boolean), tail = b.split(':').filter(Boolean);
  return [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail].slice(0, 4).join(':') + '::/64';
};
/** Mỗi lúc chỉ một yêu cầu được xử lý trên cùng một lượt tải lên (tham số id). */
const working = new Set();
export const alone = (fn) => async (req, res) => {
  const { id } = req.params;
  if (working.has(id)) fail(409, 'Lượt tải lên này đang được xử lý.');
  working.add(id);
  try { await fn(req, res); } finally { working.delete(id); }
};
export const limit = (name, max, windowMs) => (req, _res, next) => {
  hit(`${name}:${ipGroup(req.ip)}`, max, windowMs);
  next();
};

/* ---- Kiểm tra dữ liệu vào ---- */
export function str(v, label, { min = 1, max = 200 } = {}) {
  if (typeof v !== 'string') fail(400, `${label} không hợp lệ.`);
  const s = v.trim();
  if (s.length < min) fail(400, min === 1 ? `Nhập ${label.toLowerCase()}.` : `${label} cần ít nhất ${min} ký tự.`);
  if (s.length > max) fail(400, `${label} dài tối đa ${max} ký tự.`);
  return s;
}
export function int(v, label, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label} phải là số nguyên từ ${min}${max < 1e12 ? ` đến ${max}` : ''}.`);
  return n;
}
export function email(v) {
  const s = str(v, 'Email', { max: 200 }).toLowerCase();
  if (!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(s)) fail(400, 'Email không hợp lệ.');
  return s;
}
export function password(v) {
  if (typeof v !== 'string' || v.length < 8) fail(400, 'Mật khẩu cần ít nhất 8 ký tự.');
  if (v.length > 200) fail(400, 'Mật khẩu dài tối đa 200 ký tự.');
  return v;
}
export function objectKey(v, { folder = false } = {}) {
  if (typeof v !== 'string' || !v) fail(400, 'Thiếu tên file.');
  if (Buffer.byteLength(v) > 1000) fail(400, 'Đường dẫn file quá dài.');
  const body = folder ? v.replace(/\/$/, '') : v;
  if (/[\u0000-\u001f\\]/.test(v) || body.split('/').some((p) => !p || p === '.' || p === '..' || Buffer.byteLength(p) > 255))
    fail(400, 'Tên file hoặc thư mục không hợp lệ.');
  return v;
}
