import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(ROOT, '.env');
if (!process.env.NO_ENV_FILE && fs.existsSync(envFile)) process.loadEnvFile(envFile);

const e = process.env;
const need = (k) => {
  if (!e[k]) {
    console.error(`Thiếu biến môi trường ${k}. Chạy "npm run setup" để tạo file .env.`);
    process.exit(1);
  }
  return e[k];
};
const url = (v) => v.replace(/\/+$/, '');

export const config = {
  port: Number(e.PORT || 8088),
  dataDir: path.resolve(ROOT, e.DATA_DIR || 'data'),
  appUrl: url(e.APP_URL || `http://localhost:${e.PORT || 8088}`),
  trustProxy: Number(e.TRUST_PROXY || 0),
  s3: {
    endpoint: url(e.S3_ENDPOINT || 'http://localhost:9000'),
    publicUrl: url(e.S3_PUBLIC_URL || e.S3_ENDPOINT || 'http://localhost:9000'),
    region: e.S3_REGION || 'us-east-1',
    accessKey: need('MINIO_ROOT_USER'),
    secretKey: need('MINIO_ROOT_PASSWORD'),
  },
  adminEmail: e.ADMIN_EMAIL,
  adminPassword: e.ADMIN_PASSWORD,
  usageScanSeconds: Number(e.USAGE_SCAN_SECONDS || 300),
  backupSeconds: Number(e.BACKUP_SECONDS || 3600),
  mirrorSeconds: Number(e.MIRROR_SECONDS || 600),
  updateSeconds: Number(e.UPDATE_SECONDS || 60),
  guardTick: Number(e.GUARD_TICK_MS || 10000),
  guardCalm: Number(e.GUARD_CALM_MS || 180000),
  guardDir: e.GUARD_DIR || '',
  telegramApi: url(e.TELEGRAM_API || 'https://api.telegram.org'),
  ntfyUrl: url(e.NTFY_URL || 'https://ntfy.sh'),
  clamav: e.CLAMAV_HOST ? { host: e.CLAMAV_HOST, port: Number(e.CLAMAV_PORT || 3310) } : null,
  smtp: e.SMTP_HOST
    ? {
        host: e.SMTP_HOST,
        port: Number(e.SMTP_PORT || 587),
        secure: e.SMTP_SECURE === 'true',
        auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASS } : undefined,
        from: e.SMTP_FROM || e.SMTP_USER,
      }
    : null,
};
