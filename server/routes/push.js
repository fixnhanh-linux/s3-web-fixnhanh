import { Router } from 'express';
import { db, log, setSetting, settings } from '../db.js';
import { requireAdmin } from '../auth.js';
import { EVENTS, channels, lastError, offEvents, sendNow, telegram } from '../alert.js';
import { config } from '../config.js';
import { report, reportSetting, setReport } from '../report.js';
import { fail, hit, randomToken } from '../util.js';

/* Quản trị: nối Telegram / ntfy để nhận báo tin trên điện thoại. */
const r = Router();
r.use('/admin/push', requireAdmin);
const drop = (...keys) => { for (const k of keys) db.run('DELETE FROM settings WHERE k=?', k); };

r.get('/admin/push', (_req, res) => {
  const s = settings();
  res.json({
    telegram: s.tg_token ? { bot: s.tg_bot, who: s.tg_chat ? s.tg_who : null, link: s.tg_chat ? null : `https://t.me/${s.tg_bot}?start=${s.tg_code}`, code: s.tg_chat ? null : s.tg_code } : null,
    ntfy: s.ntfy_topic ? { topic: s.ntfy_topic, url: `${config.ntfyUrl}/${s.ntfy_topic}` } : null,
    report: reportSetting(),
    events: Object.entries(EVENTS).map(([id, label]) => ({ id, label, on: !offEvents().includes(id) })), error: channels().some((c) => c.name === lastError?.name) ? lastError : null,
  });
});
const busy = (req) => hit(`push:${req.user.id}`, 20, 60000);
const nice = (p) => p.catch((e) => fail(400, e.message));
r.put('/admin/push/telegram', async (req, res) => {
  busy(req);
  const token = String(req.body.token || '').trim();
  if (!/^\d{5,20}:[\w-]{30,60}$/.test(token)) fail(400, 'Mã bot không đúng dạng. Mã có dạng 123456789:AAE... do @BotFather gửi.');
  const me = await nice(telegram('getMe', {}, token));
  drop('tg_chat', 'tg_who');
  setSetting('tg_token', token); setSetting('tg_bot', String(me.username).replace(/\W/g, '')); setSetting('tg_code', randomToken(9));
  log(req, req.user.id, 'admin.settings', `Telegram: @${me.username}`);
  res.json({ ok: true });
});
// Chỉ nhận cuộc trò chuyện đã gửi đúng mã, nên người lạ nhắn cho bot cũng không nhận được tin.
r.post('/admin/push/telegram/link', async (req, res) => {
  busy(req);
  const s = settings();
  if (!s.tg_token) fail(400, 'Nhập mã bot trước.');
  const list = await nice(telegram('getUpdates', { offset: -100, allowed_updates: ['message'] }));
  const m = (list || []).map((u) => u.message).reverse().find((x) => x?.text?.split(/\s+/).includes(s.tg_code));
  if (!m) fail(409, `Chưa thấy tin nhắn của bạn. Mở bot và bấm Bắt đầu (Start), hoặc gửi cho bot dòng: ${s.tg_code}`);
  setSetting('tg_chat', m.chat.id); setSetting('tg_who', String(m.chat.title || [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || m.chat.username || 'Telegram').slice(0, 100));
  drop('tg_code');
  await nice(telegram('sendMessage', { chat_id: m.chat.id, text: `Đã nối với ${s.site_name}. Từ giờ báo tin quan trọng sẽ tới đây.` }));
  log(req, req.user.id, 'admin.settings', 'Telegram: đã nối');
  res.json({ ok: true });
});
r.delete('/admin/push/telegram', (req, res) => { drop('tg_token', 'tg_bot', 'tg_code', 'tg_chat', 'tg_who'); log(req, req.user.id, 'admin.settings', 'Telegram: đã gỡ'); res.json({ ok: true }); });
// Ai biết tên kênh ntfy đều đọc được, nên tên là mã ngẫu nhiên do máy chủ tạo.
r.post('/admin/push/ntfy', (req, res) => { setSetting('ntfy_topic', `fixnhanh-${randomToken(15)}`); log(req, req.user.id, 'admin.settings', 'ntfy: đã bật'); res.json({ ok: true }); });
r.delete('/admin/push/ntfy', (req, res) => { drop('ntfy_topic'); log(req, req.user.id, 'admin.settings', 'ntfy: đã gỡ'); res.json({ ok: true }); });
r.post('/admin/push/test', async (req, res) => { busy(req); await sendNow(`Tin thử từ ${settings().site_name}. Bạn nhận được tin này là đã nối đúng.`); res.json({ ok: true }); });
r.put('/admin/push/events', (req, res) => {
  const on = Array.isArray(req.body.on) ? req.body.on : fail(400, 'Dữ liệu gửi lên không hợp lệ.');
  setSetting('push_off', Object.keys(EVENTS).filter((k) => !on.includes(k)).join(','));
  log(req, req.user.id, 'admin.settings', 'Loại tin báo');
  res.json({ ok: true });
});
r.put('/admin/push/report', (req, res) => {
  const { on, hour } = req.body; if (typeof on !== 'boolean' || !Number.isInteger(hour) || hour < 0 || hour > 23) fail(400, 'Giờ không hợp lệ.');
  setReport(on, hour); log(req, req.user.id, 'admin.settings', on ? `Báo cáo hằng ngày lúc ${hour} giờ` : 'Tắt báo cáo hằng ngày'); res.json({ ok: true });
});
r.post('/admin/push/report/send', async (req, res) => { busy(req); await sendNow(report()); res.json({ ok: true }); });
export default r;
