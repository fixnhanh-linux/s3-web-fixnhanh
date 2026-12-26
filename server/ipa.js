import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { settings } from './db.js';

/* App iPhone: file .ipa và danh sách bản, theo dạng nguồn của SideStore, AltStore. App đọc danh sách này để báo có bản mới.
   apps/iphone.json ghi version, date, note của file .ipa đang để cạnh nó. */
const file = (n) => path.join(ROOT, 'apps', n);
const read = (n) => { try { return fs.readFileSync(file(n)); } catch (e) { if (e.code !== 'ENOENT') throw e; return null; } };
const ipa = read('fixnhanh-s3.ipa'), about = ipa && JSON.parse(read('iphone.json') || 'null');

export function sendSource(_req, res, next) {
  if (!about) return next();
  const name = settings().site_name, downloadURL = `${config.appUrl}/tai/fixnhanh-s3.ipa`, iconURL = `${config.appUrl}/icon-full-180.png`;
  const v = { version: about.version, date: about.date, localizedDescription: about.note, downloadURL, size: ipa.length, minOSVersion: '15.0' };
  res.set('Cache-Control', 'no-cache').json({ name, identifier: 'vn.fixnhanh.s3.nguon', iconURL, sourceURL: `${config.appUrl}/tai/iphone.json`, news: [],
    apps: [{ name: 'FixNhanh S3', bundleIdentifier: 'vn.fixnhanh.s3', developerName: name, localizedDescription: 'Gửi, tải và chia sẻ file trên kho S3.', iconURL, versions: [v],
      version: v.version, versionDate: v.date, versionDescription: v.localizedDescription, downloadURL, size: v.size, appPermissions: { entitlements: [], privacy: {} } }] });
}
export function sendIpa(_req, res, next) {
  if (!ipa) return next();
  res.set({ 'Cache-Control': 'no-cache', 'Content-Disposition': 'attachment; filename="fixnhanh-s3.ipa"' }).type('application/octet-stream').send(ipa);
}
