import crypto from 'node:crypto';
import { config } from './config.js';
import { settings, siteColor } from './db.js';
import { iconPng } from './icon.js';

/* File cài cho iPhone và iPad: hồ sơ .mobileconfig đặt biểu tượng của trang ra màn hình chính, mở toàn màn hình. Không cần tài khoản Apple. */
const esc = (s) => String(s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]).replace(/[^\P{C}\n]/gu, '');
/** Mã cố định theo địa chỉ trang, nên cài lại là thay bản cũ, không sinh thêm biểu tượng. */
const id = (what) => { const h = crypto.createHash('sha256').update(`${what} ${config.appUrl}`).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`.toUpperCase(); };
export function profile() {
  const name = settings().site_name, host = new URL(config.appUrl).hostname, base = `vn.fixnhanh.s3.${id('ma').slice(0, 8).toLowerCase()}`;
  const text = (k, v) => `<key>${k}</key><string>${esc(v)}</string>`, yes = (k) => `<key>${k}</key><true/>`, one = '<key>PayloadVersion</key><integer>1</integer>';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
${text('PayloadType', 'com.apple.webClip.managed')}${one}${text('PayloadIdentifier', `${base}.app`)}${text('PayloadUUID', id('app'))}
${text('PayloadDisplayName', name)}${text('Label', name)}${text('URL', `${config.appUrl}/`)}${yes('FullScreen')}${yes('IsRemovable')}${yes('Precomposed')}
<key>Icon</key><data>${iconPng(180, siteColor(), true).toString('base64')}</data>
</dict></array>
${text('PayloadType', 'Configuration')}${one}${text('PayloadIdentifier', base)}${text('PayloadUUID', id('ho-so'))}
${text('PayloadDisplayName', name)}${text('PayloadOrganization', host)}${text('PayloadDescription', `Đặt biểu tượng ${name} ra màn hình chính. Hồ sơ này không đổi cài đặt nào khác của máy và gỡ được bất cứ lúc nào.`)}
<key>PayloadRemovalDisallowed</key><false/>
</dict></plist>
`;
}
/** Safari chỉ hỏi cài hồ sơ khi đúng kiểu file này và không có "attachment". */
export const sendProfile = (_req, res) => res.set('Cache-Control', 'no-cache').type('application/x-apple-aspen-config').send(profile());
