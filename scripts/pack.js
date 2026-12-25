// Gói cả dự án thành một file cài cho Linux: npm run pack
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
// Danh sách cho phép: .env, dữ liệu và khoá ký không bao giờ vào gói.
const files = ['server', 'public', 'apps', 'deploy/minio', 'deploy/Caddyfile', 'deploy/Caddyfile.tunnel', 'package.json', 'package-lock.json', 'Dockerfile', '.dockerignore', 'docker-compose.yml', '.env.example', 'README.md'];
const tar = execFileSync('tar', ['-czf', '-', ...files], { maxBuffer: 1e8 });
const head = fs.readFileSync('deploy/linux/install.sh', 'utf8').replaceAll('\r\n', '\n');
if (!head.endsWith('__GOI_CAI_DAT__\n')) throw new Error('install.sh phải kết thúc bằng __GOI_CAI_DAT__');
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/fixnhanh-install.sh', head + tar.toString('base64').replace(/.{76}/g, '$&\n') + '\n', { mode: 0o755 });
console.log(`dist/fixnhanh-install.sh (${Math.round(fs.statSync('dist/fixnhanh-install.sh').size / 1024)} KB)`);
