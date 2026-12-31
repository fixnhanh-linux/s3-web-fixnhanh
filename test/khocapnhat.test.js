import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { client, startStack, until } from './helpers.js';

/* App Kho tự báo bản mới, tải về, kiểm tra rồi thay. Trang cho tải là trang giả, không đụng app đang cài trên máy. */
const opt = { skip: process.platform !== 'win32' };
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fn-kho-'))), exe = path.join(base, 'thu.exe'), run = path.join(base, 'app'), pic = process.env.GIU_ANH;
const mine = fs.readFileSync('desktop/windows/kho/Kho.cs', 'utf8').match(/ Version = "([\d.]+)"/)[1];
let st, app, page, site, cfg, body, slow = false;
const hits = [], news = () => { try { return fs.readFileSync(path.join(run, 'tin.txt'), 'utf8'); } catch { return ''; } };
async function say(...lines) {
  const o = path.join(run, 'tra-loi.txt'); fs.rmSync(o, { force: true });
  fs.writeFileSync(path.join(run, 'lenh.tmp'), '\ufeff' + lines.map((x) => x + '\r\n').join('')); fs.renameSync(path.join(run, 'lenh.tmp'), path.join(run, 'lenh.txt'));
  const r = await until(() => { if (app.exitCode !== null) throw new Error('App đã tắt'); try { return fs.readFileSync(o, 'utf8').replace(/^\ufeff/, '') || ' '; } catch { return null; } }, 15000).catch((e) => { throw new Error(`${e.message}\n${lines}\n${news()}`); });
  if (r.startsWith('LOI')) throw new Error(r); return r;
}
const see = (re) => until(async () => { const r = await say('ban-moi'); return re.test(r) && r; }).catch(async (e) => { throw new Error(`${e.message} chờ ${re}, đang là: ${await say('ban-moi')}\n${news()}`); });
const ask = (how = 'bam', kind = 'da-cai', at = site) => say('ban-moi', at, kind, how);
const sum = (b) => crypto.createHash('sha256').update(b).digest('hex');
/** Bản "mới": chính file app, chỉ đổi số bản ghi trong file. */
const make = (v) => { const b = fs.readFileSync('apps/FixNhanhKho.exe'), old = Buffer.from(`${mine}.0`, 'utf16le'), to = Buffer.from(v, 'utf16le'); assert.equal(old.length, to.length); let n = 0; for (let i; (i = b.indexOf(old)) >= 0; n++) to.copy(b, i); assert.ok(n > 0); return b; };
const offer = (version, b, more = {}) => { body = b; cfg = { desktopStore: { name: 'FixNhanhKho.exe', version, size: b.length, sha256: sum(b), url: '/tai/FixNhanhKho.exe', ...more } }; };

before(async () => {
  if (opt.skip) return;
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe, 'kho'], { stdio: 'ignore' }); st = await startStack();
  const u = client(st.url); await u.ok('POST', '/register', { email: 'moi@test.local', name: 'M', password: 'matkhau-dai-1' }); await u.ok('POST', '/buckets', { name: 'mot' });
  page = http.createServer((q, r) => {
    hits.push(q.url);
    if (q.url === '/api/config') return cfg ? r.end(JSON.stringify(cfg)) : (r.statusCode = 502, r.end('hỏng'));
    if (q.url === '/tai/FixNhanhKho.exe') { r.setHeader('content-length', body.length); if (!slow) return r.end(body); r.write(body.subarray(0, body.length >> 1)); setTimeout(() => r.destroy(), 700); return; }
    r.statusCode = 404; r.end();
  }); await new Promise((ok) => page.listen(0, '127.0.0.1', ok)); site = `http://127.0.0.1:${page.address().port}`;
  fs.mkdirSync(run, { recursive: true }); app = spawn(exe, [run, st.url, 'moi@test.local', 'matkhau-dai-1'], { stdio: 'ignore' });
  await until(async () => (await say('ds')) !== '...');
});
after(async () => { app?.kill(); page?.close(); await st?.stop(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

test('không có bản mới thì im, tự bấm kiểm tra thì trả lời', opt, async () => {
  assert.equal(await say('ban-moi'), 'an'); offer(mine, make('9.9.9.0'));
  const n = hits.length; await ask('ngam'); await until(() => hits.length > n); await new Promise((r) => setTimeout(r, 500)); assert.equal(await say('ban-moi'), 'an');
  await ask(); assert.match(await see(/mới nhất/), new RegExp(`^Đang dùng bản mới nhất: ${mine.replaceAll('.', '\\.')}\\.\\|\\|Đóng\\|True$`)); await say('ban-moi-nut', 'banmoi-khong'); await see(/^an$/);
  offer('0.0.1', make('9.9.9.0')); await ask(); await see(/mới nhất/); // không bao giờ hạ bản
  cfg = { desktopStore: { name: 'x', size: 1, sha256: 'a'.repeat(64) } }; await ask(); await see(/chưa cho biết bản mới/); // trang đời cũ
  cfg = null; await ask(); await see(/Không kết nối được trang tải app/); await ask('ngam'); await say('ban-moi-nut', 'banmoi-khong'); await see(/^an$/);
});

test('có bản mới thì báo; để sau thì thôi nhắc bản đó', opt, async () => {
  offer('9.9.9', make('9.9.9.0')); await ask('ngam'); assert.match(await see(/9\.9\.9/), new RegExp(`Có bản 9\\.9\\.9\\. Bạn đang dùng bản ${mine}\\.\\|Cập nhật\\|Để sau\\|True`));
  if (pic) await say('cua', path.join(pic, 'ban-moi'), '1100', '720');
  await say('ban-moi-nut', 'banmoi-khong'); await see(/^an$/); const n = hits.length; await ask('ngam'); await until(() => hits.length > n); await new Promise((r) => setTimeout(r, 500)); assert.equal(await say('ban-moi'), 'an');
  await ask(); await see(/Có bản 9\.9\.9/);
});

test('app chưa cài hoặc trang không có https thì chỉ mở trang tải', opt, async () => {
  await ask('bam', 'chay-thu'); await see(/\|Mở trang tải\|/); await say('ban-moi-nut', 'banmoi-co'); await until(() => news().includes(`MO ${site}/chup`)); assert.ok(!hits.includes('/tai/FixNhanhKho.exe'));
});

test('file sai mã, sai tên app, sai số bản hoặc đứt giữa chừng thì không thay', opt, async () => {
  const good = make('9.9.9.0'), press = async (re) => { await ask(); await see(/^Có bản/); await say('ban-moi-nut', 'banmoi-co'); await see(re); assert.equal(app.exitCode, null); };
  offer('9.9.9', good, { sha256: 'b'.repeat(64) }); await press(/sai lệch.*\|Cập nhật\|/); offer('9.9.9', good, { size: good.length - 5 }); await press(/sai lệch/);
  offer('9.9.8', good); await press(/sai lệch/); offer('9.9.9', fs.readFileSync('apps/FixNhanhChup.exe')); await press(/sai lệch/);
  offer('9.9.9', good); slow = true; await press(/Tải bản mới chưa xong/); slow = false;
  assert.ok(!news().includes('THAY ')); assert.deepEqual(fs.readdirSync(path.join(run, 'cfg', 'cap-nhat')), []);
});

test('thay file: hỏng giữa chừng thì trả lại bản cũ', opt, async () => {
  const a = path.join(base, 'cu.txt'), b = path.join(base, 'moi.txt'); fs.writeFileSync(a, 'bản cũ'); fs.writeFileSync(b, 'bản mới');
  assert.equal(await say('thay-file', a, b, 'hong'), 'hỏng|2|bản cũ'); assert.equal(await say('thay-file', a, b, 'duoc'), 'ok|1|bản mới');
});

test('bấm Cập nhật: tải, kiểm tra, đóng app rồi mới giao cho bản mới', opt, async () => {
  const good = make('9.9.9.0'); offer('9.9.9', good); await ask(); await see(/^Có bản/); await say('ban-moi-nut', 'banmoi-co'); await until(() => app.exitCode !== null, 15000);
  const f = news().match(/THAY (.+)/)[1].trim(); assert.equal(path.basename(f), 'FixNhanhKho-moi.exe'); assert.equal(sum(fs.readFileSync(f)), sum(good)); assert.doesNotMatch(news(), /LOI/);
});
