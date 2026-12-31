// Dựng FixNhanhChup.exe, FixNhanhKho.exe (vào apps/) và FixNhanhMayChu.exe (vào dist/, chỉ cho người quản trị) bằng trình biên dịch có sẵn trong Windows: npm run windows
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { iconPng } from '../../server/icon.js';
import { COLORS, DEFAULT_COLOR } from '../../server/colors.js';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..'), out = path.join(root, 'apps');
// Dựng riêng một app: build.mjs chup | kho | maychu. Bản thử: build.mjs --test <file.exe> [kho | maychu]
const args = process.argv.slice(2), test = args[0] === '--test' ? path.resolve(args[1]) : null;
const only = test ? args[2] || 'chup' : args[0];
if (only && !['chup', 'kho', 'maychu'].includes(only)) throw new Error('Chỉ có chup, kho hoặc maychu.');
// Hai app cùng logo; app kho nền sáng để dễ phân biệt trên thanh tác vụ.
const LOOK = { chup: COLORS[DEFAULT_COLOR], kho: { main: '#d5e6ff', mark: '#3f9be8', bar: '#1d4f9f' }, maychu: { main: '#12305f', mark: '#4fd1a5' } };
process.chdir(here);
/** Icon Windows: cỡ nhỏ lưu dạng điểm ảnh thô, 256 lưu PNG. */
function ico(look) {
  const img = [16, 20, 24, 32, 48, 64, 256].map((n) => {
    const png = iconPng(n, look);
    if (n === 256) return { n, data: png };
    const len = png.readUInt32BE(33), raw = zlib.inflateSync(png.subarray(41, 41 + len));
    const h = Buffer.alloc(40); h.writeUInt32LE(40, 0); h.writeInt32LE(n, 4); h.writeInt32LE(n * 2, 8); h.writeUInt16LE(1, 12); h.writeUInt16LE(32, 14);
    const px = Buffer.alloc(n * n * 4), mask = Buffer.alloc(n * Math.ceil(n / 32) * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const s = y * (n * 4 + 1) + 1 + x * 4, d = ((n - 1 - y) * n + x) * 4; px[d] = raw[s + 2]; px[d + 1] = raw[s + 1]; px[d + 2] = raw[s]; px[d + 3] = raw[s + 3]; }
    return { n, data: Buffer.concat([h, px, mask]) };
  });
  const head = Buffer.alloc(6 + 16 * img.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(img.length, 4);
  let at = head.length;
  img.forEach(({ n, data }, i) => { const o = 6 + i * 16; head[o] = head[o + 1] = n % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(data.length, o + 8); head.writeUInt32LE(at, o + 12); at += data.length; });
  return Buffer.concat([head, ...img.map((x) => x.data)]);
}
const SHARED = ['Common', 'Config', 'Api', 'Setup'];
const APPS = {
  chup: { exe: 'FixNhanhChup.exe', main: 'Tests', tests: 'Tests.cs', src: ['Native', 'Shot', 'Backup', 'BackupForm', 'Overlay', 'Editor', 'Dialogs', 'Tray'] },
  kho: { exe: 'FixNhanhKho.exe', main: 'KhoTests', tests: 'kho/KhoTests.cs', src: ['kho/Kho', 'kho/Look', 'kho/Login', 'kho/Store', 'kho/Jobs', 'kho/DragOut', 'kho/KhoForm', 'kho/Menu', 'kho/Forms', 'kho/Vault', 'kho/Dav', 'kho/Drive', 'kho/More', 'kho/Remote', 'kho/Plus', 'kho/S3', 'kho/Tabs', 'kho/KhoUpdate'] },
  maychu: { exe: '../dist/FixNhanhMayChu.exe', main: 'MayChuTests', tests: 'maychu/MayChuTests.cs', src: ['kho/Look', 'maychu/MayChu', 'maychu/Wsl', 'maychu/Tune', 'maychu/TunePage', 'maychu/Disks', 'maychu/DiskPage', 'maychu/Updates', 'maychu/Page', 'maychu/Watch', 'maychu/SavePage', 'maychu/PeoplePage', 'maychu/ToolPage', 'maychu/GuardPage', 'maychu/VpsPage', 'maychu/TunnelPage', 'maychu/MachinePage', 'maychu/ConfPage', 'maychu/FilesPage', 'maychu/MainForm'] },
};
const csc = path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
for (const d of [out, path.join(root, 'dist')]) fs.mkdirSync(d, { recursive: true });
for (const [id, a] of Object.entries(APPS)) {
  if (only && id !== only) continue;
  const exe = test || path.join(out, a.exe), icon = path.join(os.tmpdir(), `fn-${id}-${process.pid}.ico`);
  fs.writeFileSync(icon, ico(LOOK[id]));
  try {
    console.log(execFileSync(csc, ['/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/codepage:65001', '/utf8output', '/warn:4', `/win32icon:${icon}`, '/win32manifest:app.manifest', `/out:${exe}`,
      '/r:System.dll', '/r:System.Core.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll', '/r:System.Security.dll', '/r:System.ServiceProcess.dll', '/r:System.Xml.dll', '/r:System.Web.Extensions.dll', ...(test ? [`/main:FixNhanh.${a.main}`, a.tests.replace('/', '\\')] : []), ...[...SHARED, ...a.src].map((f) => `${f.replace('/', '\\')}.cs`)], { encoding: 'utf8' }));
  } catch (e) { console.error(e.stdout); process.exitCode = 1; continue; } finally { fs.rmSync(icon, { force: true }); }
  console.log(`${path.relative(root, exe)} (${Math.round(fs.statSync(exe).size / 1024)} KB)`);
}
