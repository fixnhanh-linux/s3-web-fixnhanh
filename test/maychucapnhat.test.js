import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { until } from './helpers.js';
import { KEY, app, base, hub, look, opt, poll, read, run, say, see, sh, start } from './maychu-gia.js';

const web = (f) => sh(`cat /web/data/cap-nhat/${f} 2>/dev/null || true`), fresh = () => say('xemmoi'), VER = '/opt/fixnhanh-s3/server/version.json';
test('bản mới: cần mã GitHub, báo một lần, ghi tin cho web', opt, async () => {
  await see((x) => x.head.startsWith('Trang đang chạy')); await say('hoimoi'); await until(async () => /riêng tư. Hãy nhập mã/.test(await fresh())); await say(`ma github_pat_${'B'.repeat(30)}`); await say('hoimoi'); await until(async () => /sai hoặc đã hết hạn/.test(await fresh()));
  hub.tag = 'may-chu-98.1'; hub.notes = 'Bản này:\r\n- Thêm **báo cập nhật**\r\n- Sửa `lỗi`'; hub.files = { 'fixnhanh-install.sh': `#!/usr/bin/env bash\n# FixNhanh S3: thử\necho '{ "version": "98.1" }' >${VER}\nexit 0\n__GOI_CAI_DAT__\n`, 'FixNhanhMayChu.exe': 'APP-MOI' };
  await say(`ma ${KEY}`); assert.doesNotMatch(read('cfg/may-chu.json'), /github_pat/); await say('hoimoi'); await until(async () => (await fresh()) === '98.1/Thêm báo cập nhật;Sửa lỗi|True|'); await until(() => web('ban-moi.json'));
  assert.deepEqual(JSON.parse(web('ban-moi.json')).notes, ['Thêm báo cập nhật', 'Sửa lỗi']); await say('hoimoi'); await until(async () => (await fresh()).endsWith('|True|')); assert.equal(read('tin.txt').split('BAO Có bản cập nhật 98.1').length, 2); await poll(); sh('test -e /web/data/cap-nhat/song');
});
test('bản mới: web bấm Kiểm tra bản mới thì app hỏi GitHub ngay, lỗi thì nói rõ', opt, async () => {
  const ask = async (id) => { sh(`printf '%s' '{"id":"${id}","job":"moi"}' >/web/data/cap-nhat/viec`); return JSON.parse(await until(async () => { await poll(); const t = web('viec-xong.json'); return t.includes(id) && !t.includes('"lam"') && t; }, 40000)); }; assert.equal(JSON.parse(web('may.json')).moi, true);
  hub.tag = 'may-chu-98.15'; let r = await ask('00000000000000a1'); assert.deepEqual([r.state, r.text], ['xong', 'Có bản 98.15.']); assert.equal(JSON.parse(web('ban-moi.json')).version, '98.15'); hub.tag = 'may-chu-1.0'; r = await ask('00000000000000a2'); assert.deepEqual([r.state, r.text], ['xong', 'Đang ở bản mới nhất.']);
  await say(`ma github_pat_${'B'.repeat(30)}`); r = await ask('00000000000000a3'); assert.equal(r.state, 'loi'); assert.match(r.text, /sai hoặc đã hết hạn/); await say(`ma ${KEY}`); hub.tag = 'may-chu-98.1'; assert.equal((await ask('00000000000000a4')).text, 'Có bản 98.1.');
});
test('bản mới: file bị sửa thì không cài và báo lỗi lên web', opt, async () => {
  hub.bad = true; sh('printf 98.1 >/web/data/cap-nhat/yeu-cau'); await poll(); await until(() => web('trang-thai.json').includes('loi')); assert.match(web('trang-thai.json'), /sai lệch nên không cài|sai l/); assert.equal(web('yeu-cau'), ''); assert.match(sh(`cat ${VER}`), /1\.0/); assert.match((await look()).foot, /sai lệch/); hub.bad = false;
});
test('bản mới: web bấm thì app tải và cài, không gửi mã cho máy khác', opt, async () => {
  sh('printf 98.1 >/web/data/cap-nhat/yeu-cau'); await poll(); await see((x) => x.foot === 'Đã cập nhật lên 98.1.'); assert.match(sh(`cat ${VER}`), /98\.1/); assert.equal(hub.leak, false); await until(() => web('trang-thai.json') === '' && web('yeu-cau') === ''); assert.doesNotMatch(read('tin.txt'), /THAY/);
});
test('bản mới: bấm trong app, cài lỗi thì nói rõ; cài xong thì tự thay app và thoát', opt, async () => {
  hub.tag = 'may-chu-98.2'; const good = hub.files['fixnhanh-install.sh'].replace('98.1', '98.2'); hub.files['fixnhanh-install.sh'] = good.replace('exit 0', "echo '[LOI] Het cho trong' >&2; exit 1").replace(/echo '\{.*\n/, ''); fs.writeFileSync(path.join(run, 'da-cai'), '');
  assert.ok((await fresh()).startsWith('98.1')); await poll(); // không hỏi trước: chính nút Cập nhật phải tự hỏi lại
  await see((x) => x.head.startsWith('Trang đang chạy')); await say(`ve ${path.join(base, 'moi.png')}`); await say('bancap'); await until(() => web('trang-thai.json').includes('Het cho trong')); assert.match(read('tin.txt'), /HOI Có bản 98\.2\. Đang dùng: trang 98\.1/); assert.doesNotMatch(read('tin.txt'), /THAY/);
  if (process.env.HINH) { fs.copyFileSync(path.join(run, 'capnhat.png'), path.join(process.env.HINH, 'capnhat.png')); fs.copyFileSync(path.join(base, 'moi.png'), path.join(process.env.HINH, 'moi.png')); }
  assert.doesNotMatch(read('tin.txt'), /LOI LUONG/); hub.files['fixnhanh-install.sh'] = good; await see(() => true); await say('bancap'); await until(() => app.exitCode !== null, 30000); assert.match(read('tin.txt'), /THAY APP-MOI/); assert.match(sh(`cat ${VER}`), /98\.2/); await until(() => !fs.existsSync(path.join(base, 'giu')));
  start(); await see((x) => x.head.startsWith('Trang đang chạy'));
});
test('tự cập nhật ban đêm: chờ khi đang sao lưu, xong thì cài mà không hỏi', opt, async () => {
  hub.tag = 'may-chu-98.3'; hub.files['fixnhanh-install.sh'] = hub.files['fixnhanh-install.sh'].replace('98.2', '98.3'); fs.rmSync(path.join(run, 'da-cai')); const n = read('tin.txt').length; await say('hoimoi'); await until(async () => (await fresh()).startsWith('98.3')); assert.match(sh(`cat ${VER}`), /98\.2/);
  await say('dem'); await until(() => /98\.3/.test(sh(`cat ${VER}`)), 30000); await see((x) => x.foot === 'Đã cập nhật lên 98.3.'); assert.doesNotMatch(read('tin.txt').slice(n), /HOI/); assert.match(read('cfg/may-chu.json'), /"Night":true/);
});
test('không có lỗi ngầm; thoát app thì không để lại gì', opt, async () => {
  assert.doesNotMatch(read('tin.txt'), /LOI LUONG/); await say('thoat').catch(() => {}); await until(() => app.exitCode !== null); await until(() => !fs.existsSync(path.join(base, 'giu')));
});
