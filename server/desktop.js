import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';

/* Hai app cho Windows: chụp màn hình và quản lý kho. Địa chỉ trang được gắn vào cuối file, nên cài xong app biết gửi ảnh về đâu. */
const files = new Map();
function load(name) {
  try { files.set(name, Buffer.concat([fs.readFileSync(path.join(ROOT, 'apps', name)), Buffer.from(`\nFIXNHANH-URL:${config.appUrl}\n`)])); }
  catch (e) { if (e.code !== 'ENOENT') throw e; return null; }
  const body = files.get(name);
  return { name, size: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex'), url: `/tai/${name}` };
}
export const desktop = load('FixNhanhChup.exe'), desktopStore = load('FixNhanhKho.exe');
export function sendDesktop(req, res, next) {
  const name = req.params.file, body = files.get(name);
  if (!body) return next();
  res.set({ 'Cache-Control': 'no-cache', 'Content-Disposition': `attachment; filename="${name}"` }).type('application/vnd.microsoft.portable-executable').send(body);
}
