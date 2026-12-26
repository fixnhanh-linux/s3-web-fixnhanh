import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Router } from 'express';
import { alertAdmins } from './alert.js';
import { requireAdmin } from './auth.js';
import { config } from './config.js';
import { db, log, setSetting, settings } from './db.js';
import { fail, int, ipGroup } from './util.js';

/* Chống phá: đếm lượt vào theo từng địa chỉ, tạm chặn địa chỉ gửi dồn dập, ghi lại các đợt tấn công.
   Web đếm ngay tại đây. Cổng S3 do Caddy phục vụ: Caddy ghi s3.log, còn ta đặt file tên là địa chỉ vào thư mục chan để Caddy từ chối.
   Tấn công làm nghẽn đường truyền thì phải nhờ Cloudflare, phần này chỉ lo những gì đã tới được máy chủ. */
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, TICK = config.guardTick, CALM = config.guardCalm, STEPS = [15 * MIN, HOUR, 6 * HOUR, DAY], MAX_SEEN = 50000, MAX_BLOCKS = 5000;
export const MODES = { off: 'Tắt', watch: 'Chỉ theo dõi', block: 'Tự chặn' };
export const rules = () => { const s = settings(), n = (k, d) => Number(s[k]) || d; return { mode: Object.hasOwn(MODES, s.guard_mode) ? s.guard_mode : 'block', max: n('guard_max', 1200), bad: n('guard_bad', 150), total: n('guard_total', 6000), safe: (s.guard_safe || '').split(/\s+/).filter(Boolean), tight: n('guard_tight', 0) }; };
/** Địa chỉ trong nhà, hoặc cổng của Docker đứng thay cho mọi khách: chặn là chặn nhầm tất cả. */
const local = new net.BlockList();
for (const [a, n] of [['10.0.0.0', 8], ['127.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16], ['100.64.0.0', 10]]) local.addSubnet(a, n);
for (const [a, n] of [['fc00::', 7], ['fe80::', 10], ['::1', 128]]) local.addSubnet(a, n, 'ipv6');
export const isLocal = (ip) => { ip = String(ip).replace(/^::ffff:/i, '').replace(/::\/64$/, '::'); const v = net.isIP(ip); return !v || local.check(ip, v === 6 ? 'ipv6' : 'ipv4'); };
/** Địa chỉ người dùng gõ vào → dạng dùng để chặn. IPv6 tính cả dải /64. */
export function address(v) { const s = String(v ?? '').trim().toLowerCase().replace(/^::ffff:/, ''); const bare = s.replace(/\/64$/, ''); if (!net.isIP(bare) || (s !== bare && net.isIP(bare) !== 6)) fail(400, 'Địa chỉ IP không hợp lệ.'); return ipGroup(new net.SocketAddress({ address: bare, family: net.isIP(bare) === 6 ? 'ipv6' : 'ipv4' }).address); }

/* ---- Bộ đếm trong bộ nhớ ---- */
const seen = new Map(), blocks = new Map(), admins = new Map(), recent = [];
let cur = { web: 0, s3: 0, bad: 0, blocked: 0, bytes: 0, pub: 0 }, minute = null, attack = null, calm = 0, hits = [], tight = false, R = rules(), safe = new Set(), lastRate = { web: 0, s3: 0 };
const track = (g, ip) => {
  const now = Date.now(); let x = seen.get(g);
  if (!x) { if (seen.size >= MAX_SEEN) return null; seen.set(g, (x = { ip: g, ips: new Set(), at: now, n: 0, bad: 0, raw: 0, pn: 0, pbad: 0, praw: 0, bytes: 0, s3: 0, total: 0, path: '', ua: '', cc: '', told: 0, local: isLocal(ip) })); }
  const age = now - x.at; if (age >= MIN) { const near = age < 2 * MIN; x.pn = near ? x.n : 0; x.pbad = near ? x.bad : 0; x.praw = near ? x.raw : 0; x.n = x.bad = x.raw = 0; x.at = near ? x.at + MIN : now; }
  if (x.ips.size < 20) x.ips.add(ip); x.last = now; return x;
};
/** Số lượt trong 60 giây vừa qua, ước theo phút trước và phút này. */
const rate = (x, k, now = Date.now()) => { const age = now - x.at; return age >= 2 * MIN ? 0 : age >= MIN ? Math.round(x[k] * (1 - (age - MIN) / MIN)) : Math.round(x[k] + x[`p${k}`] * (1 - age / MIN)); };
/** Đường dẫn để xem lại: bỏ phần sau dấu hỏi và che các đoạn mã dài, vì đó có thể là liên kết riêng của khách. */
const clean = (u) => String(u).split('?')[0].slice(0, 300).split('/').map((s) => (/^[\w-]{16,}$/.test(s) ? `${s.slice(0, 4)}…` : s)).join('/').slice(0, 120);
const note = (o) => { recent.push(o); if (recent.length > 200) recent.shift(); };
const event = (kind, ip, text) => db.run('INSERT INTO guard_events(at,kind,ip,text) VALUES(?,?,?,?)', Date.now(), kind, ip, String(text).slice(0, 300));
const trusted = (g) => safe.has(g) || (admins.get(g) || 0) > Date.now();

function judge(x) {
  if (R.mode === 'off' || x.local || trusted(x.ip) || blocks.has(x.ip)) return;
  const max = tight ? Math.ceil(R.max / 4) : R.max, badMax = tight ? Math.ceil(R.bad / 4) : R.bad, n = rate(x, 'n'), b = rate(x, 'bad'); if (n <= max && b <= badMax) return;
  const why = n > max ? `${n} lượt trong một phút` : `${b} lượt bị từ chối trong một phút`, now = Date.now();
  if (R.mode === 'watch') { if (now - x.told > 10 * MIN) { x.told = now; event('cao', x.ip, `${why}, gần nhất ${x.path}`); } return; }
  if (blocks.size >= MAX_BLOCKS) return;
  const old = db.get('SELECT times FROM guard_blocks WHERE ip=?', x.ip), times = (old?.times || 0) + 1, len = STEPS[Math.min(times, STEPS.length) - 1];
  put(x.ip, now + len, why, 1, times); hits.push(now); event('chan', x.ip, `${why}, chặn ${len / MIN >= 60 ? `${len / HOUR} giờ` : `${len / MIN} phút`}. Gần nhất: ${x.path}`);
}
function put(ip, until, why, auto, times = 1) { db.run('INSERT INTO guard_blocks(ip,until,why,auto,times,at) VALUES(?,?,?,?,?,?) ON CONFLICT(ip) DO UPDATE SET until=excluded.until,why=excluded.why,auto=excluded.auto,times=excluded.times,at=excluded.at', ip, until, why, auto, times, Date.now()); blocks.set(ip, until); wall(); }

/* ---- Chặn ở cổng S3: mỗi địa chỉ một file rỗng ---- */
const wallDir = config.guardDir && path.join(config.guardDir, 'chan'); let walls = '';
function wall() {
  if (!wallDir) return; const want = new Set(); for (const g of blocks.keys()) { if (!g.includes(':')) want.add(g); else for (const ip of seen.get(g)?.ips || []) want.add(ip); }
  const key = [...want].sort().join(); if (key === walls) return;
  try { fs.mkdirSync(wallDir, { recursive: true }); for (const f of fs.readdirSync(wallDir)) if (!want.has(f)) fs.rmSync(path.join(wallDir, f)); for (const ip of want) if (net.isIP(ip)) try { fs.writeFileSync(path.join(wallDir, ip), ''); } catch (e) { console.error('guard', e.message); } walls = key; } catch (e) { console.error('guard', e.message); }
}
export function reload() {
  R = rules(); safe = new Set(R.safe); const now = Date.now(); tight = R.mode !== 'off' && (Boolean(attack) || R.tight > now);
  blocks.clear(); for (const b of db.all('SELECT ip,until FROM guard_blocks WHERE until=0 OR until>?', now)) blocks.set(b.ip, b.until);
  for (const s of db.all("SELECT DISTINCT s.ip FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.role='admin' AND u.status='active' AND s.expires_at>?", now)) if (s.ip) admins.set(ipGroup(s.ip), Math.max(admins.get(ipGroup(s.ip)) || 0, now + 10 * MIN)); wall();
}

export function shield(req, res, next) {
  const ip = String(req.ip || '').replace(/^::ffff:/, ''), g = ipGroup(ip), from = Date.now(), probe = req.path === '/healthz'; if (probe && isLocal(ip)) return next();
  const until = blocks.get(g), x = track(g, ip); if (x) { x.raw++; x.total++; } cur.web++; if (!x?.local) cur.pub++;
  if (until !== undefined && (until === 0 || until > from)) { cur.blocked++; res.set({ 'Cache-Control': 'no-store', ...(until && { 'Retry-After': Math.ceil((until - from) / 1000) }) }); const error = 'Địa chỉ mạng của bạn tạm bị chặn vì gửi quá nhiều yêu cầu. Thử lại sau, hoặc liên hệ quản trị viên.'; return req.path.startsWith('/api/') ? res.status(403).json({ error }) : res.status(403).type('text/plain; charset=utf-8').send(error); }
  const url = req.originalUrl, cc = config.trustProxy ? String(req.get('cf-ipcountry') || '').slice(0, 2).toUpperCase() : '', ua = String(req.get('user-agent') || '').slice(0, 160);
  res.once('close', () => {
    const st = res.statusCode, bad = !req.user && [401, 403, 404, 429].includes(st), out = Number(res.getHeader('content-length')) || 0; if (bad) cur.bad++; cur.bytes += out;
    if (req.user?.role === 'admin') admins.set(g, Date.now() + DAY);
    const p = clean(url); note({ at: from, ip: g, cc, how: req.method, path: p, status: st, ua, web: 1 }); if (!x) return;
    // Khách đã đăng nhập tải lên hàng nghìn file nhỏ là chuyện thường, nên tính nhẹ hơn.
    x.n += req.user ? 0.2 : 1; if (bad) x.bad++; x.bytes += out; x.path = `${req.method} ${p}`; x.ua = ua; if (cc) x.cc = cc; judge(x);
  });
  next();
}

/* ---- Đọc nhật ký cổng S3 ---- */
const s3log = config.guardDir && path.join(config.guardDir, 's3.log'); let pos = null, ino = 0, rest = '';
export function readS3() {
  if (!s3log) return; let fd; try { fd = fs.openSync(s3log, 'r'); } catch { pos ??= 0; return; }
  try {
    const st = fs.fstatSync(fd); if (pos === null) { pos = st.size; ino = st.ino; return; } // lúc mới bật thì bỏ qua phần cũ
    if (st.ino !== ino || st.size < pos) { pos = 0; ino = st.ino; rest = ''; }
    const b = Buffer.alloc(1 << 20); for (let i = 0; i < 16; i++) { const n = fs.readSync(fd, b, 0, b.length, pos); if (!n) break; pos += n; const l = (rest + b.toString('latin1', 0, n)).split('\n'); rest = l.pop().slice(0, 100000); l.forEach(s3Line); }
    if (st.size - pos > 0) { pos = st.size; rest = ''; } // dồn quá nhiều thì bỏ bớt, đừng để việc đọc làm chậm trang
  } finally { fs.closeSync(fd); }
}
function s3Line(t) {
  let o; try { o = JSON.parse(Buffer.from(t, 'latin1').toString('utf8')); } catch { return; } const ip = String(o.request?.client_ip || '').replace(/^::ffff:/, ''); if (!net.isIP(ip)) return;
  const g = ipGroup(ip), st = Number(o.status) || 0, x = track(g, ip), bytes = (Number(o.size) || 0) + (Number(o.bytes_read) || 0), bad = st === 401 || st === 403; cur.s3++; cur.bytes += bytes; if (blocks.has(g)) { cur.blocked++; if (x) { x.s3++; x.total++; } return; }
  if (bad) { cur.bad++; if (!x?.local) cur.pub++; } const p = clean(o.request.uri || ''); note({ at: Math.round((Number(o.ts) || Date.now() / 1000) * 1000), ip: g, cc: x?.cc || '', how: String(o.request.method).slice(0, 8), path: p, status: st, ua: '', web: 0 }); if (!x) return;
  // Phần mềm sao lưu gửi rất nhiều lượt hợp lệ, nên ở cổng S3 chỉ tính lượt bị từ chối (sai key, dò kho).
  x.s3++; x.total++; x.bytes += bytes; if (bad) x.bad++; x.path = `${o.request.method} ${p}`; judge(x);
}

/* ---- Mỗi nhịp: tính tốc độ cả trang, nhận ra đợt tấn công, ghi số liệu ---- */
const top = (n) => [...seen.values()].map((x) => ({ ip: x.ip, cc: x.cc, rate: rate(x, 'raw'), bad: rate(x, 'bad'), s3: x.s3, total: x.total, bytes: x.bytes, path: x.path, ua: x.ua, last: x.last, local: x.local, mine: (admins.get(x.ip) || 0) > Date.now(), blocked: blocks.has(x.ip) })).sort((a, b) => b.rate - a.rate || b.total - a.total).slice(0, n);
const COLS = ['web', 's3', 'bad', 'blocked', 'bytes'];
const save = (m) => { if (m.web + m.s3) db.run(`INSERT INTO traffic(at,web,s3,bad,blocked,bytes,ips) VALUES(?,?,?,?,?,?,?) ON CONFLICT(at) DO UPDATE SET ${COLS.map((c) => `${c}=${c}+excluded.${c}`).join(',')},ips=max(ips,excluded.ips)`, m.at, m.web, m.s3, m.bad, m.blocked, m.bytes, m.ips); };
export function tick(now = Date.now()) {
  readS3(); const c = cur; cur = { web: 0, s3: 0, bad: 0, blocked: 0, bytes: 0, pub: 0 }; const per = MIN / TICK, pub = Math.round(c.pub * per); lastRate = { web: Math.round(c.web * per), s3: Math.round(c.s3 * per) };
  for (const [g, x] of seen) if (now - x.last > 15 * MIN) seen.delete(g); for (const [g, t] of admins) if (t < now) admins.delete(g);
  const at = Math.floor(now / MIN) * MIN, live = [...seen.values()].filter((x) => now - x.last < MIN).length; if (minute?.at !== at) minute = { at }; save({ at, ...c, ips: live });
  hits = hits.filter((t) => now - t < 5 * MIN); const hot = R.mode !== 'off' && (pub > R.total || hits.length >= 10);
  if (hot && !attack) {
    const id = Number(db.run('INSERT INTO attacks(at,peak,ips,blocked,total,top) VALUES(?,?,?,0,0,?)', now, pub, live, '[]').lastInsertRowid); attack = { id, at: now, peak: 0, ips: 0, blocked: 0, total: 0 }; event('dot', '', `${pub} lượt mỗi phút từ ${live} địa chỉ`);
    alertAdmins('attack', 'Trang đang bị gửi dồn dập', `${pub} lượt mỗi phút từ ${live} địa chỉ. ${R.mode === 'block' ? 'Trang đang tự siết chặt và chặn.' : 'Đang chỉ theo dõi, chưa chặn.'} Nếu trang chậm, bật Under Attack Mode trong Cloudflare.`, '/admin/guard');
  }
  if (attack) {
    attack.peak = Math.max(attack.peak, pub); attack.ips = Math.max(attack.ips, live); attack.total += c.pub; attack.blocked += c.blocked; calm = hot || pub > R.total / 2 ? 0 : calm + TICK;
    db.run('UPDATE attacks SET peak=?,ips=?,blocked=?,total=?,top=CASE WHEN ?=0 THEN ? ELSE top END WHERE id=?', attack.peak, attack.ips, attack.blocked, attack.total, calm, JSON.stringify(top(5).filter((x) => !x.local).map((x) => ({ ip: x.ip, cc: x.cc, rate: x.rate }))), attack.id);
    if (calm >= CALM) { const mins = Math.max(1, Math.round((now - attack.at) / MIN)), t = `Kéo dài ${mins} phút, cao nhất ${attack.peak} lượt mỗi phút, đã chặn ${attack.blocked} lượt.`; db.run('UPDATE attacks SET ended=? WHERE id=?', now, attack.id); event('het', '', t); alertAdmins('attack', 'Đợt gửi dồn dập đã dừng', t, '/admin/guard'); attack = null; calm = 0; hits = []; }
  }
  reload(); try { const f = path.join(config.dataDir, 'chong-pha.json'); fs.writeFileSync(`${f}.tam`, JSON.stringify(now_())); fs.renameSync(`${f}.tam`, f); } catch (e) { console.error('guard', e.message); }
}
const now_ = () => ({ at: Date.now(), rate: lastRate, ips: [...seen.values()].filter((x) => Date.now() - x.last < MIN).length, attack: attack && { at: attack.at, peak: attack.peak, blocked: attack.blocked }, tight, top: top(30) });
export function startGuard() {
  db.run('UPDATE attacks SET ended=at WHERE ended IS NULL'); reload(); readS3(); const once = () => { try { tick(); } catch (e) { console.error('guard', e.message); } }; setInterval(once, TICK).unref();
  const tidy = () => { const now = Date.now(); db.run('DELETE FROM traffic WHERE at<?', now - 8 * DAY); db.run('DELETE FROM guard_events WHERE at<? OR id<=(SELECT COALESCE(MAX(id),0)-20000 FROM guard_events)', now - 90 * DAY); db.run('DELETE FROM attacks WHERE at<?', now - 365 * DAY); db.run('DELETE FROM guard_blocks WHERE until>0 AND until<?', now - 7 * DAY); }; tidy(); setInterval(tidy, HOUR).unref();
}

/* ---- Việc dùng chung cho web Quản trị và app Máy Chủ ---- */
export function block(ip, hours, mine) {
  const g = address(ip); if (isLocal(g)) fail(400, 'Đây là địa chỉ trong mạng nội bộ, chặn sẽ chặn nhầm cả máy chủ và khách khác.'); if (mine && g === ipGroup(mine)) fail(400, 'Đây là địa chỉ bạn đang dùng.'); if (![0, 1, 24, 168, 720].includes(hours)) fail(400, 'Thời gian chặn không hợp lệ.');
  put(g, hours ? Date.now() + hours * HOUR : 0, 'Quản trị viên chặn', 0); event('chan', g, `Quản trị viên chặn ${hours ? `${hours} giờ` : 'tới khi bỏ'}`); return g;
}
export function unblock(ip) { const g = address(ip); if (!db.run('DELETE FROM guard_blocks WHERE ip=?', g).changes) fail(404, 'Địa chỉ này không bị chặn.'); const x = seen.get(g); if (x) x.n = x.bad = x.pn = x.pbad = 0; event('bo', g, 'Quản trị viên bỏ chặn'); reload(); return g; }
export function tighten(on) { setSetting('guard_tight', on ? Date.now() + HOUR : 0); event('siet', '', on ? 'Bật siết chặt trong 1 giờ' : 'Tắt siết chặt'); reload(); }
export function setMode(m) { if (typeof m !== 'string' || !Object.hasOwn(MODES, m)) fail(400, 'Chế độ không hợp lệ.'); setSetting('guard_mode', m); event('chedo', '', MODES[m]); reload(); }
export const lists = (n = 100) => ({ blocks: db.all('SELECT ip,until,why,auto,times,at FROM guard_blocks WHERE until=0 OR until>? ORDER BY at DESC LIMIT 300', Date.now()), attacks: db.all('SELECT at,ended,peak,ips,blocked,total,top FROM attacks ORDER BY id DESC LIMIT 30').map((a) => ({ ...a, top: JSON.parse(a.top) })), events: db.all('SELECT at,kind,ip,text FROM guard_events ORDER BY id DESC LIMIT ?', n) });
/** Số liệu cho báo cáo hằng ngày. */
export const daySum = (from) => ({ attacks: db.get('SELECT COUNT(*) n FROM attacks WHERE at>?', from).n, blocked: db.get("SELECT COUNT(DISTINCT ip) n FROM guard_events WHERE kind='chan' AND at>?", from).n, hits: db.get('SELECT COALESCE(SUM(web+s3),0) n FROM traffic WHERE at>?', from).n });
function series(range) {
  const step = range === '7d' ? HOUR * 2 : range === '24h' ? 15 * MIN : MIN, span = range === '7d' ? 7 * DAY : range === '24h' ? DAY : HOUR, end = Math.floor(Date.now() / step) * step, from = end - span + step, got = new Map(db.all(`SELECT at/${step}*${step} t,SUM(web) web,SUM(s3) s3,SUM(bad) bad,SUM(blocked) blocked,SUM(bytes) bytes FROM traffic WHERE at>=? GROUP BY t`, from).map((r) => [r.t, r]));
  return Array.from({ length: span / step }, (_, i) => { const t = from + i * step, r = got.get(t); return [t, r?.web || 0, r?.s3 || 0, r?.bad || 0, r?.blocked || 0, r?.bytes || 0]; });
}

const r = Router(); r.use('/admin/guard', requireAdmin);
r.get('/admin/guard', (req, res) => { const day = db.get('SELECT COALESCE(SUM(web),0) web,COALESCE(SUM(s3),0) s3,COALESCE(SUM(blocked),0) blocked,COALESCE(SUM(bytes),0) bytes FROM traffic WHERE at>?', Date.now() - DAY), pub = [...seen.values()].some((x) => !x.local); res.json({ rules: R, me: ipGroup(req.ip), day, ...now_(), series: series(req.query.range), ...lists(), recent: recent.slice(-100).reverse(), s3on: Boolean(s3log && fs.existsSync(s3log)), blind: !pub && !config.trustProxy }); });
r.put('/admin/guard', (req, res) => {
  const b = req.body, max = int(b.max, 'Số lượt mỗi phút', { min: 60, max: 100000 }), bad = int(b.bad, 'Số lượt bị từ chối', { min: 20, max: 100000 }), total = int(b.total, 'Mức báo động', { min: 100, max: 10000000 }), list = [...new Set(String(b.safe ?? '').split(/[\s,;]+/).filter(Boolean).map(address))]; if (list.length > 200) fail(400, 'Tối đa 200 địa chỉ.');
  if (b.mode !== R.mode) setMode(b.mode); for (const [k, v] of Object.entries({ max, bad, total, safe: list.join('\n') })) setSetting(`guard_${k}`, v); reload(); log(req, req.user.id, 'admin.guard', `${MODES[b.mode]}, ${max} lượt mỗi phút`); res.json({ ok: true });
});
r.post('/admin/guard/block', (req, res) => { const ip = block(req.body.ip, req.body.hours, req.ip); log(req, req.user.id, 'admin.guard-block', ip); res.json({ ok: true, ip }); });
r.post('/admin/guard/unblock', (req, res) => { const ip = unblock(req.body.ip); log(req, req.user.id, 'admin.guard-unblock', ip); res.json({ ok: true }); });
r.post('/admin/guard/tight', (req, res) => { if (typeof req.body.on !== 'boolean') fail(400, 'Dữ liệu gửi lên không hợp lệ.'); tighten(req.body.on); log(req, req.user.id, 'admin.guard', req.body.on ? 'Siết chặt 1 giờ' : 'Tắt siết chặt'); res.json({ ok: true }); });
const KIND = { chan: 'Chặn', bo: 'Bỏ chặn', dot: 'Bắt đầu đợt', het: 'Hết đợt', cao: 'Gửi nhiều', siet: 'Siết chặt', chedo: 'Đổi chế độ' };
r.get('/admin/guard/export', (_req, res) => { const cell = (v) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`; res.attachment('nhat-ky-chong-pha.csv').type('text/csv; charset=utf-8').send(`\ufeffLúc,Việc,Địa chỉ,Chi tiết\r\n${db.all('SELECT at,kind,ip,text FROM guard_events ORDER BY id DESC').map((e) => [new Date(e.at + 7 * HOUR).toISOString().slice(0, 19).replace('T', ' '), KIND[e.kind] || e.kind, e.ip, e.text].map(cell).join(',')).join('\r\n')}`); });
export default r;
