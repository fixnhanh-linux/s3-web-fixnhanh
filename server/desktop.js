import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';

/* Hai app cho Windows: chụp màn hình và quản lý kho. Địa chỉ trang được gắn vào cuối file, nên cài xong app biết gửi ảnh về đâu. */
const files = new Map();
/** Số bản ghi sẵn trong file .exe, ví dụ 1.9.3. App Kho dùng để biết có bản mới. */
function versionOf(exe) {
  const k = Buffer.from('FileVersion\0', 'utf16le'), i = exe.indexOf(k); if (i < 0) return null;
  return exe.subarray(i + k.length, i + k.length + 64).toString('utf16le').match(/^\0*(\d+(?:\.\d+){1,3})\0/)?.[1].replace(/^(\d+\.\d+\.\d+)\.0$/, '$1') ?? null;
}
function load(name) {
  try { files.set(name, Buffer.concat([fs.readFileSync(path.join(ROOT, 'apps', name)), Buffer.from(`\nFIXNHANH-URL:${config.appUrl}\n`)])); }
  catch (e) { if (e.code !== 'ENOENT') throw e; return null; }
  const body = files.get(name);
  return { name, version: versionOf(body), size: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex'), url: `/tai/${name}` };
}
export const desktop = load('FixNhanhChup.exe'), desktopStore = load('FixNhanhKho.exe');
export function sendDesktop(req, res, next) {
  const name = req.params.file, body = files.get(name);
  if (!body) return next();
  res.set({ 'Cache-Control': 'no-cache', 'Content-Disposition': `attachment; filename="${name}"` }).type('application/vnd.microsoft.portable-executable').send(body);
}
