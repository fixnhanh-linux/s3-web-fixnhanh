import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import { COLORS, DEFAULT_COLOR } from './colors.js';

fs.mkdirSync(config.dataDir, { recursive: true });
const raw = new DatabaseSync(path.join(config.dataDir, 'app.db'));
raw.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS plans(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '',
  quota_bytes INTEGER NOT NULL, max_file_bytes INTEGER NOT NULL,
  max_buckets INTEGER NOT NULL, max_keys INTEGER NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0, requestable INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pass TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user', status TEXT NOT NULL DEFAULT 'active',
  verified INTEGER NOT NULL DEFAULT 0, plan_id INTEGER NOT NULL REFERENCES plans(id),
  totp_secret TEXT, totp_on INTEGER NOT NULL DEFAULT 0, over_quota INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, last_login INTEGER);
CREATE TABLE IF NOT EXISTS sessions(
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip TEXT, ua TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tokens(
  hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS plan_requests(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE, reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS buckets(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public INTEGER NOT NULL DEFAULT 0, versioning INTEGER NOT NULL DEFAULT 0,
  expire_days INTEGER NOT NULL DEFAULT 0, noncurrent_days INTEGER NOT NULL DEFAULT 0,
  used_bytes INTEGER NOT NULL DEFAULT 0, objects INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS keys(
  access_key TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, perm TEXT NOT NULL, buckets TEXT, enabled INTEGER NOT NULL DEFAULT 1,
  expires_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS shares(
  id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bucket TEXT NOT NULL, key TEXT NOT NULL, pass TEXT, expires_at INTEGER,
  max_downloads INTEGER, downloads INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS shares_obj ON shares(bucket, key);
CREATE TABLE IF NOT EXISTS uploads(
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bucket TEXT NOT NULL, key TEXT NOT NULL, size INTEGER NOT NULL, part_size INTEGER,
  s3_id TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usage_history(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL,
  bytes INTEGER NOT NULL, objects INTEGER NOT NULL, PRIMARY KEY(user_id, day));
CREATE TABLE IF NOT EXISTS logs(
  id INTEGER PRIMARY KEY, user_id INTEGER, email TEXT, action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '', ip TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS logs_user ON logs(user_id, id);
CREATE TABLE IF NOT EXISTS reports(
  id INTEGER PRIMARY KEY, token TEXT NOT NULL, target TEXT NOT NULL, owner_id INTEGER,
  reason TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS boxes(
  id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bucket TEXT NOT NULL, prefix TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  pass TEXT, max_files INTEGER, received INTEGER NOT NULL DEFAULT 0, expires_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS favorites(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, bucket TEXT NOT NULL, key TEXT NOT NULL,
  created_at INTEGER NOT NULL, PRIMARY KEY(user_id, bucket, key));
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '',
  n INTEGER NOT NULL DEFAULT 1, read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS drops(
  id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, manage TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, ip TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  pass TEXT, max_downloads INTEGER, downloads INTEGER NOT NULL DEFAULT 0, last_download INTEGER,
  expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS drop_files(
  id TEXT PRIMARY KEY, drop_id INTEGER NOT NULL REFERENCES drops(id) ON DELETE CASCADE,
  bucket TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL,
  part_size INTEGER, s3_id TEXT, done INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS box_files(
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, box_id INTEGER,
  title TEXT NOT NULL DEFAULT '', bucket TEXT NOT NULL, key TEXT NOT NULL, hold_key TEXT NOT NULL, size INTEGER NOT NULL,
  scan TEXT NOT NULL DEFAULT 'wait', virus TEXT NOT NULL DEFAULT '', ip TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS drop_files_drop ON drop_files(drop_id);
CREATE INDEX IF NOT EXISTS noti_user ON notifications(user_id, created_at);
`);
// Nâng cấp CSDL tạo từ phiên bản trước.
const addColumn = (table, col, def) => {
  if (!raw.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) raw.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
};
addColumn('uploads', 'box_id', 'INTEGER');
addColumn('uploads', 'to_bucket', 'TEXT');
addColumn('uploads', 'to_key', 'TEXT');
addColumn('uploads', 'seen', 'INTEGER');
addColumn('uploads', 'kind', "TEXT NOT NULL DEFAULT 'web'");
addColumn('users', 'quota_warned', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'quota_override', 'INTEGER');
addColumn('users', 'note', "TEXT NOT NULL DEFAULT ''");
addColumn('keys', 'locked', 'INTEGER NOT NULL DEFAULT 0');
addColumn('drop_files', 'scan', "TEXT NOT NULL DEFAULT ''");
addColumn('drop_files', 'virus', "TEXT NOT NULL DEFAULT ''");
addColumn('buckets', 'public_locked', 'INTEGER NOT NULL DEFAULT 0');
addColumn('uploads', 'actor', 'INTEGER');
for (const c of ['remote_id', 'remote_at']) addColumn('buckets', c, 'INTEGER NOT NULL DEFAULT 0');
addColumn('buckets', 'remote_note', "TEXT NOT NULL DEFAULT ''");
raw.exec(`CREATE TABLE IF NOT EXISTS remotes(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL,
  endpoint TEXT NOT NULL, region TEXT NOT NULL, bucket TEXT NOT NULL, prefix TEXT NOT NULL DEFAULT '',
  access_key TEXT NOT NULL, secret TEXT NOT NULL, created_at INTEGER NOT NULL)`);
for (const c of ['no_public', 'frozen', 'site', 'mirror_at']) addColumn('buckets', c, 'INTEGER NOT NULL DEFAULT 0');
for (const c of ['tags', 'public_paths', 'mirror_to', 'mirror_note']) addColumn('buckets', c, "TEXT NOT NULL DEFAULT ''");
raw.exec(`CREATE TABLE IF NOT EXISTS bucket_members(
  bucket TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  can_write INTEGER NOT NULL DEFAULT 0, accepted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, PRIMARY KEY(bucket, user_id))`);
raw.exec(`CREATE TABLE IF NOT EXISTS traffic(at INTEGER PRIMARY KEY, web INTEGER NOT NULL, s3 INTEGER NOT NULL, bad INTEGER NOT NULL, blocked INTEGER NOT NULL, bytes INTEGER NOT NULL, ips INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS guard_blocks(ip TEXT PRIMARY KEY, until INTEGER NOT NULL, why TEXT NOT NULL, auto INTEGER NOT NULL, times INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS guard_events(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, ip TEXT NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS attacks(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, ended INTEGER, peak INTEGER NOT NULL, ips INTEGER NOT NULL, blocked INTEGER NOT NULL, total INTEGER NOT NULL, top TEXT NOT NULL)`);
/** Chụp CSDL ra một file nhất quán, kể cả khi đang có người ghi. */
export const backupTo = (file) => raw.prepare('VACUUM INTO ?').run(file);

const cache = new Map();
const st = (sql) => {
  let s = cache.get(sql);
  if (!s) cache.set(sql, (s = raw.prepare(sql)));
  return s;
};
export const db = {
  get: (sql, ...a) => st(sql).get(...a),
  all: (sql, ...a) => st(sql).all(...a),
  run: (sql, ...a) => st(sql).run(...a),
  close: () => raw.close(),
};

const GB = 1024 ** 3;
if (!db.get('SELECT 1 FROM plans')) {
  const add = (...a) => db.run('INSERT INTO plans(name,description,quota_bytes,max_file_bytes,max_buckets,max_keys,is_default,requestable) VALUES(?,?,?,?,?,?,?,?)', ...a);
  add('Free', 'Có ngay khi đăng ký', 5 * GB, 1 * GB, 3, 3, 1, 1);
  add('Plus', 'Cho dự án cá nhân, website', 25 * GB, 5 * GB, 10, 10, 0, 1);
  add('Pro', 'Cho sao lưu và nhóm nhỏ', 100 * GB, 20 * GB, 30, 30, 0, 1);
}

const defaults = { site_name: 'FixNhanh S3', registration: '1', announcement: '', color: DEFAULT_COLOR,
  approve_signup: '0', maintenance: '0', allow_public: '1', allow_boxes: '1', allow_import: '1', blocked_domains: '', contact: '', terms: '',
  drop_mode: 'all', drop_max_mb: '500', drop_total_gb: '20', drop_days: '7', drop_per_day: '20', drop_blocked_ips: '', drop_scan: '1', drop_keep: '0' };
export const allowed = (k) => settings()[k] === '1';
export const siteColor = () => COLORS[settings().color] || COLORS[DEFAULT_COLOR];
export function settings() {
  const o = { ...defaults };
  for (const r of db.all('SELECT k,v FROM settings')) o[r.k] = r.v;
  return o;
}
export const setSetting = (k, v) =>
  db.run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, String(v));

export function log(req, userId, action, detail = '') {
  const email = userId ? db.get('SELECT email FROM users WHERE id=?', userId)?.email : null;
  db.run('INSERT INTO logs(user_id,email,action,detail,ip,created_at) VALUES(?,?,?,?,?,?)',
    userId ?? null, email ?? null, action, String(detail).slice(0, 500), req?.ip ?? null, Date.now());
}
