import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { client, startStack } from './helpers.js';

let S;
before(async () => { S = await startStack(); });
after(() => S?.stop());

test('tải app Windows: giữ nguyên file gốc, gắn đúng địa chỉ trang, đúng mã kiểm tra', async () => {
  const c = await client(S.url).ok('GET', '/config');
  assert.equal((await fetch(`${S.url}/tai/..%2f.env`)).headers.get('content-disposition'), null);
  for (const [desktop, name] of [[c.desktop, 'FixNhanhChup.exe'], [c.desktopStore, 'FixNhanhKho.exe']]) {
  const r = await fetch(S.url + desktop.url);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), new RegExp(`attachment; filename="${name}"`));
  const got = Buffer.from(await r.arrayBuffer()), raw = fs.readFileSync(new URL(`../apps/${name}`, import.meta.url));
  assert.equal(got.subarray(0, 2).toString(), 'MZ');
  assert.ok(got.subarray(0, raw.length).equals(raw));
  assert.equal(got.subarray(raw.length).toString(), `\nFIXNHANH-URL:${S.url}\n`);
  const src = fs.readFileSync(new URL(name === 'FixNhanhKho.exe' ? '../desktop/windows/kho/Kho.cs' : '../desktop/windows/Tray.cs', import.meta.url), 'utf8');
  assert.equal(desktop.version, src.match(/ Version = "([\d.]+)"/)[1]);
  assert.equal(desktop.size, got.length);
  assert.equal(desktop.sha256, crypto.createHash('sha256').update(got).digest('hex'));
  }
});
