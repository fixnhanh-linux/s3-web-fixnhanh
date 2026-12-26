import { channels, sendNow } from './alert.js';
import { db, setSetting, settings } from './db.js';
import { daySum } from './guard.js';
import { machine } from './machine.js';
import { read } from './update.js';

/* Báo cáo mỗi ngày một tin, gửi qua Telegram hoặc ntfy. Giờ Việt Nam. Không có email hay tên khách trong tin. */
const VN = 7 * 3600000, local = (t = Date.now()) => new Date(t + VN).toISOString(), n = (q, ...a) => db.get(q, ...a).n;
const gb = (b) => { const a = Math.abs(b); return a >= 1024 ** 4 ? `${(b / 1024 ** 4).toFixed(2)} TB` : a >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`; };
const at = (t) => { const d = local(t); return `${d.slice(11, 16)} ${d.slice(8, 10)}/${d.slice(5, 7)}`; };
export function report(now = Date.now()) {
  const day = now - 864e5, bytes = n('SELECT COALESCE(SUM(used_bytes),0) n FROM buckets'), old = db.get("SELECT SUM(bytes) n FROM usage_history WHERE day=(SELECT MAX(day) FROM usage_history WHERE day<date('now','localtime'))").n, out = [`${settings().site_name}: báo cáo ngày ${local(now).slice(8, 10)}/${local(now).slice(5, 7)}`];
  out.push(`Khách: ${n("SELECT COUNT(*) n FROM users WHERE role='user' AND status<>'deleting'")}, mới trong 24 giờ: ${n("SELECT COUNT(*) n FROM users WHERE role='user' AND created_at>?", day)}`);
  out.push(`Dữ liệu: ${gb(bytes)}${old == null ? '' : `, ${bytes >= old ? 'tăng' : 'giảm'} ${gb(Math.abs(bytes - old))} so với hôm trước`}`);
  const wait = [[n("SELECT COUNT(*) n FROM users WHERE status='pending'"), 'khách chờ duyệt'], [n("SELECT COUNT(*) n FROM plan_requests WHERE status='pending'"), 'yêu cầu nâng gói'], [n("SELECT COUNT(*) n FROM reports WHERE status='open'"), 'báo cáo vi phạm']].filter(([c]) => c); out.push(wait.length ? `Đang chờ bạn: ${wait.map((x) => x.join(' ')).join(', ')}` : 'Không có việc nào chờ bạn');
  const a = daySum(day); out.push(`Lượt vào: ${a.hits.toLocaleString('vi-VN')}. ${a.attacks ? `Bị gửi dồn dập ${a.attacks} đợt, chặn ${a.blocked} địa chỉ` : a.blocked ? `Đã chặn ${a.blocked} địa chỉ` : 'Không có tấn công'}`);
  const m = machine(), d = read('o-dia.json');
  if (m && now - m.at < 864e5) {
    const g = m.gaps.filter((x) => x.from * 1000 > day), lost = g.reduce((a, x) => a + Math.max(0, (x.to || now / 1000) - x.from), 0); out.push(g.length ? `Trang bị ngắt ${g.length} lần, tổng ${lost < 60 ? 'dưới 1' : Math.round(lost / 60)} phút` : 'Trang không bị ngắt lần nào');
    out.push(m.backup ? `Sao lưu gần nhất: ${at(m.backup)}${now - m.backup > 7 * 864e5 ? ', đã quá 7 ngày' : ''}` : 'Chưa có bản sao lưu nào');
    if (d) { const bad = [...(d.disks || []), ...(d.raids || [])].filter((x) => x?.bad).map((x) => String(x.name).slice(0, 60)); out.push(bad.length ? `Ổ đĩa cần xem: ${bad.join(', ')}` : 'Ổ đĩa: tốt'); }
  }
  return out.join('\n');
}
export const reportSetting = () => { const s = settings(); return { on: s.report_on === '1', hour: Number(s.report_hour ?? 8) }; };
export function setReport(on, hour) { setSetting('report_on', on ? 1 : 0); setSetting('report_hour', hour); const t = local(); if (Number(t.slice(11, 13)) >= hour) setSetting('report_last', t.slice(0, 10)); } // qua giờ hôm nay rồi thì bắt đầu từ mai
export async function checkReport(now = Date.now()) {
  const { on, hour } = reportSetting(), t = local(now), day = t.slice(0, 10); if (!on || Number(t.slice(11, 13)) < hour || settings().report_last === day || !channels().length) return false;
  setSetting('report_last', day); await sendNow(report(now)); return true;
}
export function startReports() { setInterval(() => checkReport().catch((e) => console.error('report', e.message)), 60000).unref(); }
