// Tạo .env với mật khẩu ngẫu nhiên. Không ghi đè file đã có.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, '.env');
if (fs.existsSync(file)) {
  console.log('.env đã có sẵn, giữ nguyên.');
} else {
  const secret = (n) => crypto.randomBytes(n).toString('base64url');
  const env = fs.readFileSync(path.join(root, '.env.example'), 'utf8')
    .replace(/^MINIO_ROOT_PASSWORD=.*$/m, `MINIO_ROOT_PASSWORD=${secret(30)}`)
    .replace(/^ADMIN_PASSWORD=.*$/m, `ADMIN_PASSWORD=${secret(12)}`);
  fs.writeFileSync(file, env, { mode: 0o600 });
  console.log('Đã tạo .env. Mở file này để xem ADMIN_EMAIL và ADMIN_PASSWORD.');
}
