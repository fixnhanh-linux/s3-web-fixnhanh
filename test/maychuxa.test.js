import assert from 'node:assert/strict';
import { test } from 'node:test';
import { until } from './helpers.js';
import { opt, poll, read, see, sh } from './maychu-gia.js';

const D = '/web/data/cap-nhat', web = (f) => { try { return JSON.parse(sh(`cat ${D}/${f} 2>/dev/null || true`)); } catch { return null; } };
let k = 0; const ask = async (o) => { const id = (++k).toString(16).padStart(16, '0'); sh(`printf '%s' '${JSON.stringify({ id, ...o })}' >${D}/viec`); return until(async () => { await poll(); const x = web('viec-xong.json'); return x?.id === id && x.state !== 'lam' && x; }, 40000).catch((e) => { throw new Error(`${e.message} ${JSON.stringify(web('viec-xong.json'))} ${read('tin.txt')}`); }); };
test('app gửi số liệu máy lên web', opt, async () => {
  await see((x) => x.head.startsWith('Trang đang chạy')); const m = await until(async () => { await poll(); return web('may.json'); }); assert.ok(m.mem[1] > 1000 && m.cpu >= 0 && m.cpu <= 100); assert.deepEqual([m.auto, m.hour, m.keep, m.twin], [false, '03:00', 7, '']); assert.ok(m.days.length <= 1);
});
test('web bấm sao lưu, khởi động lại, đổi lịch, dọn, khám', opt, async () => {
  const a = await ask({ job: 'saoluu' }); assert.equal(a.state, 'xong', a.text); sh('ls /var/backups/fixnhanh/fixnhanh-*.tar.gz && test ! -e /web/data/cap-nhat/viec'); await until(async () => { await poll(); return web('may.json').copies.length === 1; }, 30000); assert.ok(Math.abs(web('may.json').copies[0].at - Date.now()) < 120000, 'giờ bản lưu đúng dù Linux đặt múi giờ khác');
  sh(': >/viec'); assert.equal((await ask({ job: 'khoidong' })).text, 'Đã khởi động lại.'); assert.match(sh('cat /viec'), /compose restart/);
  assert.equal((await ask({ job: 'lich', on: true, hour: '22:00', keep: 14 })).text, 'Tự sao lưu lúc 22:00 mỗi ngày, giữ 14 bản.'); sh('grep -q "15:00:00 UTC" /etc/systemd/system/fixnhanh-backup.timer && grep -q "auto-run 14" /etc/systemd/system/fixnhanh-backup.service'); assert.equal((await ask({ job: 'lich', on: false })).text, 'Đã tắt lịch sao lưu.'); sh('test ! -e /lich');
  sh("sed -i 's/=scan/=tunnel,scan/' /opt/fixnhanh-s3/.env; : >/viec"); assert.equal((await ask({ job: 'tunnel' })).text, 'Đã nối lại Tunnel.'); assert.match(sh('cat /viec'), /compose restart proxy tunnel/); await until(async () => { await poll(); return web('may.json').tunnel?.state === 'running'; }, 30000); sh("sed -i 's/=tunnel,scan/=scan/' /opt/fixnhanh-s3/.env");
  assert.equal((await ask({ job: 'don' })).text, 'Đã dọn, lấy lại 1.2GB.'); assert.equal((await ask({ job: 'kham' })).state, 'xong'); assert.ok(web('kham.json').list.some((x) => x.level === 'tot' && x.name === 'Trang web'));
});
test('việc lạ hoặc tham số lạ không chạy gì; lỗi thì nói rõ và không hiện hộp thoại chờ người bấm', opt, async () => {
  assert.equal((await ask({ job: 'lich', on: true, hour: '$(touch /la)', keep: 7 })).state, 'loi'); const last = web('viec-xong.json').id;
  for (const x of ['{"id":"00000000000000ff","job":"touch /la"}', '{"id":"x; touch /la","job":"kham"}', 'hỏng']) { sh(`printf '%s' '${x}' >${D}/viec`); await until(async () => { await poll(); return sh(`test -e ${D}/viec && echo co || true`) === ''; }); } await poll(); assert.equal(web('viec-xong.json').id, last); sh('test ! -e /la');
  const n = read('tin.txt').length; sh('touch /hong'); const x = await ask({ job: 'khoidong' }); assert.equal(x.state, 'loi'); assert.match(x.text, /khong bat duoc/); sh('rm /hong'); assert.doesNotMatch(read('tin.txt').slice(n), /không xong/); assert.doesNotMatch(read('tin.txt'), /LOI LUONG/);
});
