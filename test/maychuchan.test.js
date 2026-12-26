import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { until } from './helpers.js';
import { base, opt, read, say, see, sh } from './maychu-gia.js';

const wait = (ok) => until(async () => { const t = (await say('xempha')).split('|'); return t[0] === 'False' && ok(t) && t; }, 20000).catch(async (e) => { throw new Error(`${e.message}\n${await say('xempha')}\n${read('tin.txt')}`); }), ran = (x) => sh('cat /tro-ly').includes(x);
test('thẻ Chống phá: số liệu, chặn, bỏ chặn, siết chặt; địa chỉ lạ không vào dòng lệnh', opt, async () => {
  await see((x) => x.head.startsWith('Trang đang chạy')); await say('the 7'); const t = await wait((x) => x[4]?.includes('203.0.113.9')); assert.match(t.slice(2).join('|'), /không có tấn công\|Web 1[.,]500, cổng S3 20 lượt mỗi phút, từ 3 địa chỉ\. Đang chặn 0/); assert.match(t[4], /192\.168\.1\.5,3,0,9,Mạng nội bộ/); assert.match(t[4], /Chặn,198\.51\.100\.7,160 lượt/);
  await say(`ve ${path.join(base, 'pha.png')}`); if (process.env.HINH) { fs.copyFileSync(path.join(base, 'pha.png'), path.join(process.env.HINH, 'pha.png')); await say('the 0'); await say(`ve ${path.join(base, 'dau.png')}`); fs.copyFileSync(path.join(base, 'dau.png'), path.join(process.env.HINH, 'dau.png')); await say('the 7'); }
  await wait(() => true); await say('chonpha 203.0.113.9'); await say('ip 1.2.3.4;touch${IFS}/la 24'); await say('nutpha Chặn'); await wait((x) => /không hợp lệ/.test(x[1])); assert.ok(!ran('chan ')); sh('test ! -e /la');
  await say('ip 203.0.113.9 24'); await say('nutpha Chặn'); await wait((x) => x[1] === 'Đã chặn 203.0.113.9.' && /Chặn tới khi bỏ/.test(x[4])); assert.ok(ran('chan 203.0.113.9 24')); await say('chonpha 203.0.113.9'); await say('nutpha Bỏ chặn'); await wait((x) => /^Đã bỏ chặn/.test(x[1]) && !/Chặn tới/.test(x[4])); await say('nutpha Siết chặt'); await wait((x) => /Đã siết chặt/.test(x[1])); assert.ok(ran('siet 1')); assert.doesNotMatch(read('tin.txt'), /LOI LUONG/);
});
