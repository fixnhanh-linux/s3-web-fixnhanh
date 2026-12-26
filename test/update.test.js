import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { client, startStack, until } from './helpers.js';

/* Web báo bản mới và nhận lệnh cập nhật. App Máy Chủ đóng vai người ghi file trong data/cap-nhat. */
let st, ad, at;
const put = (f, o) => { fs.writeFileSync(path.join(at, 'tam'), typeof o === 'string' ? o : JSON.stringify(o)); fs.renameSync(path.join(at, 'tam'), path.join(at, f)); };
const news = (o) => put('ban-moi.json', { version: '99.1', web: '99.1', app: '99.1', have: '1.3', notes: ['Thêm báo cập nhật', 'Sửa lỗi nhỏ'], ...o });
const bell = async () => JSON.stringify(await ad.ok('GET', '/notifications'));
before(async () => { st = await startStack({ env: { UPDATE_SECONDS: '1' } }); at = path.join(st.dir, 'cap-nhat'); ad = client(st.url); await ad.ok('POST', '/login', { email: 'admin@test.local', password: 'admin-pass-1' }); });
after(() => st?.stop());

test('phiên bản của trang và app khớp nhau', () => {
  const v = JSON.parse(fs.readFileSync('server/version.json', 'utf8')).version; assert.ok(fs.readFileSync('desktop/windows/maychu/MayChu.cs', 'utf8').includes(` Version = "${v}"`));
});
test('chưa có app Máy Chủ thì không báo và không cho bấm', async () => {
  const u = await ad.ok('GET', '/admin/update'); assert.equal(u.latest, null); assert.equal(u.online, false); assert.equal((await ad('POST', '/admin/update')).status, 409);
});
test('có bản mới: báo chuông một lần, hiện số việc cần làm', async () => {
  news(); await until(async () => (await bell()).includes('Có bản cập nhật 99.1')); await new Promise((r) => setTimeout(r, 2500));
  assert.equal((await bell()).split('Có bản cập nhật 99.1').length - 1, 1); assert.equal((await ad.ok('GET', '/me')).todo.updates, 1);
  assert.deepEqual((await ad.ok('GET', '/admin/update')).latest, { version: '99.1', web: true, app: true, notes: ['Thêm báo cập nhật', 'Sửa lỗi nhỏ'] }); assert.equal((await ad('POST', '/admin/update')).status, 409, 'app không chạy thì không nhận');
});
test('bấm cập nhật thì để lại yêu cầu cho app; thấy tiến độ và lỗi', async () => {
  put('song', ''); await ad.ok('POST', '/admin/update'); assert.equal(fs.readFileSync(path.join(at, 'yeu-cau'), 'utf8'), '99.1'); assert.equal((await ad.ok('GET', '/admin/update')).asked, true);
  fs.rmSync(path.join(at, 'yeu-cau')); put('trang-thai.json', { state: 'lam', text: 'Đang tải' }); assert.equal((await ad.ok('GET', '/admin/update')).state.text, 'Đang tải');
  const old = new Date(Date.now() - 2 * 3600e3); fs.utimesSync(path.join(at, 'trang-thai.json'), old, old); assert.equal((await ad.ok('GET', '/admin/update')).state, null); put('trang-thai.json', { state: 'loi', text: 'Hết chỗ' }); assert.equal((await ad.ok('GET', '/admin/update')).state.state, 'loi');
});
test('khách không xem, không bấm được; dữ liệu lạ bị bỏ qua', async () => {
  const guest = client(st.url); assert.ok([401, 403].includes((await guest('GET', '/admin/update')).status)); assert.ok([401, 403].includes((await guest('POST', '/admin/update')).status));
  for (const x of ['hỏng {', 'null', { version: '../../x', web: '99.1', app: '0', have: '1.3' }]) { put('ban-moi.json', x); assert.equal((await ad.ok('GET', '/admin/update')).latest, null); }
  news({ web: '0', app: '1.3' }); assert.equal((await ad.ok('GET', '/admin/update')).latest, null);
});
