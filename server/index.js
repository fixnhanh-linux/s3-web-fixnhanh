import path from 'node:path';
import express from 'express';
import { ListBucketsCommand } from '@aws-sdk/client-s3';
import { config, ROOT } from './config.js';
import { allowed, db, settings, siteColor } from './db.js';
import { s3 } from './minio.js';
import { iconPng } from './icon.js';
import { hashPassword } from './util.js';
import { csrf, loadUser } from './auth.js';
import { startWorker, stopWorker } from './usage.js';
import account from './routes/account.js';
import manage from './routes/manage.js';
import drops from './routes/drops.js';
import { sendDesktop } from './desktop.js';
import { sendIpa, sendSource } from './ipa.js';
import { startDrops, stopDrops } from './drops.js';
import buckets from './routes/buckets.js';
import keys from './routes/keys.js';
import shares from './routes/shares.js';
import stores, { sendSite } from './routes/stores.js';
import { startMirrors, stopMirrors } from './stores.js';
import remotes from './routes/remotes.js';
import { startPushes, stopPushes } from './remotes.js';
import extras from './routes/extras.js';
import admin from './routes/admin.js';
import push from './routes/push.js';
import partner from './routes/partner.js';
import photos, { inbox } from './routes/photos.js';
import { sendProfile } from './iphone.js';
import update, { startUpdates } from './update.js';
import guard, { shield, startGuard } from './guard.js';
import machine from './machine.js';
import { startReports } from './report.js';

if (config.adminEmail && config.adminPassword && !db.get("SELECT 1 FROM users WHERE role='admin'")) {
  const plan = db.get('SELECT id FROM plans ORDER BY quota_bytes DESC LIMIT 1');
  db.run("INSERT INTO users(email,name,pass,role,plan_id,verified,created_at) VALUES(?,?,?,'admin',?,1,?)",
    config.adminEmail.toLowerCase(), 'Quản trị', await hashPassword(config.adminPassword), plan.id, Date.now());
  console.log('Đã tạo tài khoản quản trị từ ADMIN_EMAIL / ADMIN_PASSWORD.');
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);
app.use(shield);
const s3Origin = new URL(config.s3.publicUrl).origin;
app.use((_req, res, next) => {
  res.set({
    'Content-Security-Policy': `default-src 'self'; connect-src 'self' ${s3Origin}; img-src 'self' data: ${s3Origin}; media-src ${s3Origin}; frame-src ${s3Origin}; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
    ...(config.appUrl.startsWith('https:') && { 'Strict-Transport-Security': 'max-age=15552000' }),
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  });
  next();
});

app.get('/healthz', async (_req, res) => {
  try { await s3.send(new ListBucketsCommand({ MaxBuckets: 1 })); res.json({ ok: true }); }
  catch { res.status(503).json({ ok: false, error: 'Không kết nối được MinIO' }); }
});

const api = express.Router();
api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
api.use(express.json({ limit: '2mb' }), (req, _res, next) => { req.body ??= {}; next(); }, loadUser, csrf);
// Bảo trì: chỉ quản trị viên dùng được web. Access key S3 vẫn chạy bình thường.
api.use((req, res, next) => {
  if (req.user?.role === 'admin' || /^\/(config|me|login|logout)$/.test(req.path) || !allowed('maintenance')) return next();
  res.status(503).json({ error: 'Trang đang bảo trì. Vui lòng quay lại sau.' });
});
// buckets chặn mọi request chưa đăng nhập nên phải đứng sau các nhóm có phần công khai.
api.use(account, shares, drops, extras, photos, keys, manage, admin, push, update, machine, guard, stores, remotes, buckets);
api.use((_req, res) => res.status(404).json({ error: 'Không tìm thấy.' }));
app.use('/anh', inbox);
app.use('/api/partner', partner);
app.use('/api', api);

app.get('/manifest.webmanifest', (_req, res) => res.type('application/manifest+json').send(JSON.stringify({
  name: settings().site_name, short_name: settings().site_name, id: '/', start_url: '/', scope: '/', description: 'Lưu trữ file, chia sẻ và sao lưu.', display: 'standalone', lang: 'vi',
  background_color: siteColor().main, theme_color: siteColor().main, icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ...[192, 512].flatMap((n) => [{ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' }, { src: `/icon-full-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'maskable' }])],
  shortcuts: [['Bucket', '/buckets'], ['Chia sẻ', '/shares']].map(([name, url]) => ({ name, url, icons: [{ src: '/icon-192.png', sizes: '192x192' }] })) })));
app.get(/^\/icon-(full-)?(180|192|512)\.png$/, (req, res) => res.set('Cache-Control', 'no-cache').type('png').send(iconPng(Number(req.params[1]), siteColor(), req.params[0])));
app.get('/icon.svg', (_req, res) => {
  const c = siteColor();
  res.set('Cache-Control', 'no-cache').type('image/svg+xml').send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${c.main}"/><g stroke-width="10" stroke-linecap="round" fill="none"><path d="M23 18H50" stroke="#fff"/><path d="M18.5 32H38" stroke="${c.mark}"/><path d="M14 46H22" stroke="#fff"/></g></svg>`);
});
app.get('/tai/iphone.mobileconfig', sendProfile);
app.get('/tai/iphone.json', sendSource);
app.get('/tai/fixnhanh-s3.ipa', sendIpa);
app.get('/tai/:file', sendDesktop);
app.get(/^\/w\/./, sendSite);
app.use(express.static(path.join(ROOT, 'public'), { index: false }));
app.get('/{*path}', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));

app.use((err, _req, res, _next) => {
  if (res.headersSent) return res.destroy();
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.status === 400 && err.type ? 'Dữ liệu gửi lên không hợp lệ.' : err.message });
  if (/^(NotFound|NoSuchKey|NoSuchVersion)$/.test(err.name)) return res.status(404).json({ error: 'Không tìm thấy file.' });
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed/.test(`${err.code} ${err.message} ${err.cause?.code}`)) {
    console.error(err.message);
    return res.status(503).json({ error: 'Máy chủ lưu trữ đang gián đoạn. Thử lại sau ít phút.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Có lỗi phía máy chủ. Thử lại sau ít phút.' });
});

const server = app.listen(config.port, (err) => {
  if (err) { console.error(err.message); process.exit(1); }
  console.log(`Web: ${config.appUrl}  |  S3: ${config.s3.publicUrl}`);
  startWorker();
  startMirrors(config.mirrorSeconds);
  startPushes(config.backupSeconds);
  startUpdates(config.updateSeconds);
  startReports();
  startGuard();
  const boot = () => startDrops().catch((e) => { console.error('drops', e.message); setTimeout(boot, 10000).unref(); });
  boot();
});
server.requestTimeout = 30 * 60000; // video dài gửi từ phím tắt iPhone cần hơn 5 phút mặc định
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
  stopWorker(); stopDrops(); stopMirrors(); stopPushes();
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 5000).unref();
});
