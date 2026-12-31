import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { DeleteObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { client, startStack } from './helpers.js';

/* server/chep-ra.js với kho S3 thật: chép file gửi nhanh và file của khách ra thư mục thường. */
let S, u, guest, s3; const out = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-ra-'));
const run = (kinds, { dir = out, env = {} } = {}) => new Promise((done) => {
  const c = spawn(process.execPath, ['server/chep-ra.js', kinds, dir], { env: { ...process.env, NO_ENV_FILE: '1', APP_URL: S.url, S3_ENDPOINT: S.s3Url, S3_PUBLIC_URL: S.s3Url, DATA_DIR: S.dir, MINIO_ROOT_USER: 'testroot', MINIO_ROOT_PASSWORD: 'test-root-password', CHEP_GIU: '0', ...env } });
  let t = ''; c.stdout.on('data', (d) => (t += d)); c.stderr.on('data', (d) => (t += d)); c.on('exit', (code) => done({ code, t, n: Number(/^xong (\d+)/m.exec(t)?.[1] ?? -1) }));
});
const files = (d = out) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== '.fixnhanh').map((f) => path.relative(d, path.join(f.parentPath, f.name)).replaceAll('\\', '/')).sort();
const read = (f) => fs.readFileSync(path.join(out, f), 'utf8'), put = (Key, Body) => s3.send(new PutObjectCommand({ Bucket: 'anh-nam', Key, Body }));
const day = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10), K = 'Khach/nam@test.local/anh-nam';
async function send(list) {
  const d = await guest.ok('POST', '/public/drops', { files: list.map(([name, b]) => ({ name, size: Buffer.byteLength(b) })) });
  for (const [i, [, body]] of list.entries()) { const x = await guest.ok('POST', `/public/drop-uploads/${d.files[i]}/begin`, { type: 'text/plain' }); await fetch(x.url, { method: 'PUT', body, headers: { 'Content-Type': x.type } }); await guest.ok('POST', `/public/drop-uploads/${x.id}/complete`); } return d;
}
before(async () => {
  S = await startStack(); [u, guest] = [client(S.url), client(S.url)]; await u.ok('POST', '/register', { email: 'nam@test.local', name: 'Nam', password: 'password-n' }); await u.ok('POST', '/buckets', { name: 'anh-nam' });
  s3 = new S3Client({ endpoint: S.s3Url, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: 'testroot', secretAccessKey: 'test-root-password' }, requestChecksumCalculation: 'WHEN_REQUIRED' });
});
after(async () => { await S?.stop(); fs.rmSync(out, { recursive: true, force: true }); });

test('file gửi nhanh ra đúng ngày, bỏ file có virus và file chờ quét, trang Gửi file nói rõ', async () => {
  assert.equal((await guest.ok('GET', '/config')).drops.keep, false); const d = await send([['ảnh chụp.png', 'một'], ['xấu.exe', 'hai'], ['chờ.txt', 'ba']]); await send([['ảnh chụp.png', 'bốn']]);
  S.sql("UPDATE drop_files SET scan='bad' WHERE name='xấu.exe'"); S.sql("UPDATE drop_files SET scan='wait' WHERE name='chờ.txt'");
  const r = await run('gui'); assert.equal(r.code, 0, r.t); const g = `Gui-file/${day()}`; assert.deepEqual(files(), [`${g}/ảnh chụp (2).png`, `${g}/ảnh chụp.png`]); assert.deepEqual([read(`${g}/ảnh chụp.png`), read(`${g}/ảnh chụp (2).png`)], ['một', 'bốn']);
  assert.match(r.t, new RegExp(`^moi ${g}/ảnh chụp\\.png$`, 'm')); assert.match(r.t, /^gan \d+ \d+ Gui-file/m); assert.equal((await guest.ok('GET', '/config')).drops.keep, true);
  S.sql("UPDATE drop_files SET scan='clean' WHERE name='chờ.txt'"); assert.equal((await run('gui')).n, 1); await guest.ok('DELETE', `/public/drops/${d.token}`, { manage: d.manage }); assert.equal((await run('gui')).n, 0); assert.ok(files().includes(`${g}/chờ.txt`)); // web xoá, bản chép vẫn còn
});
test('file của khách: giữ cây thư mục, đổi tên Windows không nhận, không thoát ra ngoài', async () => {
  const deep = `${'thư mục rất dài/'.repeat(20)}cuối.txt`, keys = { 'a.txt': '1', 'A.TXT': '2', 'hè/biển.jpg': '3', 'con.txt': '4', 'giờ 10:30?.txt': '5', 'dấu chấm./x. ': '6', [deep]: '9', '.fixnhanh': '10', 'rỗng.txt': '', 'thư-mục/': '' };
  for (const [k, v] of Object.entries(keys)) await put(k, v); assert.equal((await s3.send(new ListObjectsV2Command({ Bucket: 'anh-nam' }))).KeyCount, Object.keys(keys).length); const r = await run('khach'); assert.equal(r.code, 0, r.t); const f = files().filter((x) => x.startsWith('Khach/'));
  assert.equal(f.length, Object.keys(keys).length - 1, f.join('\n')); assert.ok(f.every((x) => x.startsWith(`${K}/`)));
  assert.deepEqual([read(`${K}/A.TXT`), read(`${K}/a (2).txt`)], ['2', '1']);
  assert.deepEqual([read(`${K}/hè/biển.jpg`), read(`${K}/_con.txt`), read(`${K}/giờ 10_30_.txt`), read(`${K}/dấu chấm/x`), read(`${K}/_.fixnhanh`)], ['3', '4', '5', '6', '10']); assert.ok(f.some((x) => /Duong dan dai\/[0-9a-f]{10} cuối\.txt$/.test(x))); assert.equal((await run('gui,khach')).n, 0); assert.equal((await guest.ok('GET', '/config')).drops.keep, true);
});
test('một chiều: xoá ở đích không bị chép lại, file đã sửa không bị ghi đè, kho xoá thì đích giữ', async () => {
  const at = (n) => path.join(out, K, n); await put('trùng', '7'); await run('khach'); await s3.send(new DeleteObjectCommand({ Bucket: 'anh-nam', Key: 'trùng' })); await put('trùng/con.txt', '8'); const t = await run('khach'); assert.equal(t.n, 1, t.t + files().join('\n')); assert.deepEqual([read(`${K}/trùng`), read(`${K}/trùng (2)/_con.txt`)], ['7', '8']);
  await put('bỏ.txt', 'x'); await put('sửa.txt', 'gốc'); await put('mới.txt', 'cũ'); await run('khach'); fs.rmSync(at('bỏ.txt')); fs.writeFileSync(at('sửa.txt'), 'tôi sửa'); assert.equal((await run('khach')).n, 0); assert.ok(!fs.existsSync(at('bỏ.txt')));
  await put('sửa.txt', 'kho đổi'); await put('mới.txt', 'bản sau'); await s3.send(new DeleteObjectCommand({ Bucket: 'anh-nam', Key: 'hè/biển.jpg' })); assert.equal((await run('khach')).n, 2);
  assert.deepEqual([read(`${K}/sửa.txt`), read(`${K}/sửa (2).txt`), read(`${K}/mới.txt`)], ['tôi sửa', 'kho đổi', 'bản sau']); assert.ok(fs.existsSync(at('hè/biển.jpg'))); assert.ok(!fs.existsSync(at('mới (2).txt')));
});
test('đổi thư mục thì chép lại đủ; mất sổ thì nhận lại file cũ, không nhân đôi', async () => {
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-ra-')); try { const r = await run('khach', { dir: d2 }); assert.ok(r.n > 8, r.t); const was = files(d2); fs.rmSync(path.join(d2, '.fixnhanh')); assert.equal((await run('khach', { dir: d2 })).n, 0); assert.deepEqual(files(d2), was); } finally { fs.rmSync(d2, { recursive: true, force: true }); }
});
test('ổ sắp đầy, thiếu thư mục, kho tắt: dừng và nói rõ, không để file dở', async () => {
  await put('to.bin', Buffer.alloc(3e6, 1)); let r = await run('khach', { env: { CHEP_GIU: '1e18' } }); assert.equal(r.code, 1); assert.match(r.t, /^hong Ổ đích sắp đầy/m); r = await run('khach', { dir: path.join(out, 'khong-co') }); assert.equal(r.code, 1); assert.match(r.t, /^hong /m);
  r = await run('khach', { env: { S3_ENDPOINT: 'http://127.0.0.1:1' } }); assert.match(r.t, /^hong Kho S3 chưa chạy/m); assert.equal((await run('la')).code, 1); assert.equal((await run('khach')).n, 1); assert.equal(fs.statSync(path.join(out, K, 'to.bin')).size, 3e6); assert.ok(!fs.existsSync(path.join(out, '.dang-chep')));
});
