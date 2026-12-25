// Mở trang cho điện thoại cùng Wi-Fi: npm run phone. Tắt: npm run phone -- off
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
let env = fs.readFileSync(file, 'utf8');
const get = (k) => new RegExp(`^${k}=(.*)$`, 'm').exec(env)?.[1].trim();
const set = (k, v) => { const re = new RegExp(`^${k}=.*$`, 'm'); env = re.test(env) ? env.replace(re, () => `${k}=${v}`) : `${env.trimEnd()}\n${k}=${v}\n`; };
// Hỏi hệ điều hành xem card mạng nào ra ngoài. Không gửi gói tin nào.
const lanIp = () => new Promise((ok, no) => { const s = dgram.createSocket('udp4'); s.on('error', no); s.connect(9, '192.0.2.1', () => { ok(s.address().address); s.close(); }); });

const off = process.argv[2] === 'off';
const old = new URL(get('APP_URL') || 'http://localhost:8088');
if (old.protocol === 'https:') { console.error('APP_URL đang dùng HTTPS. Điện thoại mở thẳng địa chỉ đó, không cần lệnh này.'); process.exit(1); }
const host = off ? 'localhost' : await lanIp();
const web = `http://${host}:${get('PORT') || 8088}`;
set('APP_URL', web); set('S3_PUBLIC_URL', `http://${host}:9000`);
set('APP_BIND', off ? '127.0.0.1' : '0.0.0.0'); set('S3_BIND', off ? '127.0.0.1' : '0.0.0.0');
fs.writeFileSync(file, env);
console.log(off ? 'Đã trả về chế độ chỉ dùng trên máy này.' : `Điện thoại cùng Wi-Fi mở: ${web}\n\n${await QRCode.toString(web, { type: 'terminal', small: true })}\nMọi thiết bị trong mạng này sẽ thấy trang đăng nhập. Trên máy tính cũng dùng địa chỉ trên, thay cho localhost.`);
console.log('\nÁp dụng bằng lệnh: docker compose up -d');
