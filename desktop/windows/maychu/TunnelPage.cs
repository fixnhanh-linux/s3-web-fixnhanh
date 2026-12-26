using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Thẻ Tunnel: đường nối ra Internet qua Cloudflare và các tên miền đi qua đó. Mọi việc đi qua lệnh `fixnhanh tunnel`. */
class TunnelPage : Page {
  class Host { public string Name, To, Kind, State = "Đang thử..."; public bool Bad; }
  readonly Label head, info; readonly ListView list; readonly Pill again, onoff, add, drop, open, logs, main, cloud; readonly Timer clock = new Timer { Interval = 1000 }; readonly Prefs p; DateTime next = DateTime.MinValue; Dictionary<string, string> v = new Dictionary<string, string>(); List<Host> hosts = new List<Host>(); bool asked, mine;
  /** Vào thử một địa chỉ như khách. Trả về mã HTTP, 0 là không tới được. */ public static Func<string, int> Hit = u => { DateTime end; return ToolPage.Hit(u, out end); };
  public static Func<Form, string[]> AskHost = o => { using (var f = new HostForm()) return f.ShowDialog(o) == DialogResult.OK ? f.Answer : null; };
  public string Sum { get { return head.Text + "|" + info.Text.Replace("\n", " ") + "|" + string.Join(";", hosts.Select(h => h.Name + "," + h.To + "," + h.State)); } }
  public TunnelPage(MainForm m, int w, int h, Prefs prefs) : base(m, w, h) {
    p = prefs; head = Title("Cloudflare Tunnel"); info = Line(Ui.Px(46)); list = List(Ui.Px(286), "Tên miền đi qua Tunnel", new[] { "Tên miền", "Dẫn tới", "Khách vào" }, new[] { 34, 36, 30 }); list.SelectedIndexChanged += (s, e) => Buttons(); list.DoubleClick += (s, e) => OpenIt();
    again = Make("Nối lại", Skin.Again, () => { if (Ui.Ask("Nối lại Tunnel? Khách vào bằng tên miền bị ngắt vài giây.")) Do1("Đang nối lại...", "restart", 120, "Đã nối lại.", () => Off(false)); }, true); onoff = Make("Tắt Tunnel", "\uE7E8", Toggle); add = Make("Thêm tên miền", "\uE710", Add); drop = Make("Bỏ tên miền", Skin.Bin, Drop); Row(again, onoff, add, drop);
    open = Make("Mở trang", "\uE774", OpenIt); logs = Make("Nhật ký", Skin.Lines, () => { using (var f = new LogForm(Main.Distro, MainForm.Here + "docker compose logs --no-color --no-log-prefix -t --tail 300 tunnel", "Nhật ký Tunnel")) f.ShowDialog(Main); }); main = Make("Đổi tên miền S3", Skin.Link, () => Main.Domain()); cloud = Make("Cloudflare", "\uE753", () => Ui.Open("https://dash.cloudflare.com")); Row(open, logs, main, cloud);
    clock.Tick += (s, e) => { if (DateTime.Now >= next && Main.Last != null && Main.Last.Site && !Main.Busy) Load1(); }; clock.Start(); Disposed += (s, e) => clock.Dispose(); VisibleChanged += (s, e) => { if (Visible) { next = DateTime.MinValue; Show1(); } }; Show1();
  }
  string Get(string k) { string x; return v.TryGetValue(k, out x) ? x : ""; } bool On { get { return Get("on") == "1"; } } bool Up { get { return Get("state") == "running" || Get("state") == "restarting"; } }
  Host Picked { get { return list.SelectedItems.Count == 0 ? null : list.SelectedItems[0].Tag as Host; } }
  void Off(bool off) { p.NetOff = off; p.Save(); }
  static string Where(Host h) { return h.Kind == "web" ? "Trang S3" : h.Kind == "s3" ? "Cổng nhận file S3" : h.Kind == "vps" ? "Web Nhịp VPS" : h.To.Replace("host.docker.internal", "máy này"); }
  void Show1() {
    int n; bool some = int.TryParse(Get("links"), out n); if (!On) { head.Text = "Cloudflare Tunnel"; head.ForeColor = Skin.Ink; info.Text = !asked ? "Đang xem..." : "Trang chưa nối tên miền. Bấm Nối tên miền để khách vào được từ Internet, không cần mở cổng modem."; } else {
      bool good = Get("state") == "running" && (!some || n > 0); head.Text = !Up ? "Tunnel đang tắt" : good ? "Tunnel đang nối" : "Tunnel chưa nối được tới Cloudflare"; head.ForeColor = good || !Up ? Skin.Ink : Board.Of(Mood.Bad); long t; var l = new List<string>(); if (Up && some) l.Add(n + " đường nối" + (Get("where") == "" ? "" : " qua " + Get("where").ToUpperInvariant())); if (Up && long.TryParse(Get("since"), out t)) l.Add("chạy từ " + Unix(t).ToString("HH:mm dd/MM")); if (Get("ver") != "") l.Add("cloudflared " + Get("ver"));
      info.Text = (Up ? string.Join(", ", l) : "Khách không vào được bằng tên miền. Trong mạng nhà vẫn vào được bằng địa chỉ của máy này.") + (Get("id") == "" ? "" : "\nMã tunnel: " + Get("id"));
    }
    Fill(list, hosts.Select(h => new ListViewItem(new[] { h.Name, Where(h), h.State }) { Name = h.Name, Tag = h, ToolTipText = h.Name + " dẫn tới " + h.To, ForeColor = h.Bad ? Board.Of(Mood.Bad) : Skin.Ink }), !asked ? "Đang xem..." : "Chưa có tên miền nào"); Buttons();
  }
  void Buttons() {
    bool ok = asked && !Busy1 && !Main.Busy && Main.Last != null && Main.Last.Site; var h = Picked; again.Enabled = ok && On && Up; onoff.Enabled = ok && On; onoff.Text = Up || !On ? "Tắt Tunnel" : "Bật Tunnel"; add.Enabled = ok && On && Up; drop.Enabled = ok && On && h != null && h.Kind == "khac"; open.Enabled = h != null; logs.Enabled = asked && On; main.Enabled = ok; main.Text = On ? "Đổi tên miền S3" : "Nối tên miền";
  }
  void OpenIt() { var h = Picked; if (h != null) Ui.Open("https://" + h.Name); }
  public static string Say1(int code) { return code == 0 ? "Không vào được" : code == 530 ? "Tunnel chưa nối" : code == 502 || code == 504 ? "Web phía sau không trả lời" : code >= 500 ? "Báo lỗi " + code : "Vào được"; }
  public async void Load1(string after = null) {
    if (Busy1 || !Ready()) return; bool full = Visible && Main.Visible; next = DateTime.Now.AddSeconds(full ? 20 : 300); Busy1 = mine = true; try {
      var r = await Wsl.Bash(Main.Distro, "fixnhanh tunnel status", 60); if (IsDisposed) return; if (!Regex.IsMatch(r.Text, @"(^|\n)on=[01]")) { if (full) Say(r.Text.Contains("sudo fixnhanh status") ? "Trang đang ở bản cũ. Hãy bấm Cập nhật để dùng mục này." : "Chưa đọc được tình trạng Tunnel. " + r.Text.Trim().Split('\n').Last(), true); return; }
      var d = new Dictionary<string, string>(); var l = new List<Host>(); foreach (var x in r.Text.Split('\n').Select(x => x.Trim())) { int i = x.IndexOf('='); if (i < 1) continue; var k = x.Substring(0, i); var t = x.Substring(i + 1).Trim(); if (k == "host") { var a = t.Split('|'); if (a.Length == 3 && Regex.IsMatch(a[0], @"\A[a-z0-9.-]+\z")) l.Add(new Host { Name = a[0], To = a[1], Kind = a[2] }); } else d[k] = t; }
      foreach (var h in l) { var was = hosts.FirstOrDefault(x => x.Name == h.Name); if (was != null) { h.State = was.State; h.Bad = was.Bad; } } v = d; hosts = l; asked = true; if (Up && p.NetOff) Off(false); Show1();
      if (On && Up) await Task.WhenAll(l.Select(async h => { int c = await Task.Run(() => Hit("https://" + h.Name + (h.Kind == "web" || h.Kind == "vps" ? "/healthz" : "/"))); h.State = Say1(c); h.Bad = c == 0 || c >= 500; })); else foreach (var h in l) { h.State = "Tunnel đang tắt"; h.Bad = false; }
    } finally { Busy1 = mine = false; } if (IsDisposed) return; Show1(); if (after != null) Say(after); else if (Note1.Text.StartsWith("Trang đang ở bản cũ") || Note1.Text.StartsWith("Chưa đọc được")) Say("");
  }
  /** Cho trang Quản trị xem từ xa. */
  public Dictionary<string, object> Live() { int n; int.TryParse(Get("links"), out n); return !On ? null : new Dictionary<string, object> { { "state", Get("state") }, { "links", Get("links") == "" && Up ? 1 : n }, { "where", Get("where") }, { "hosts", hosts.Select(h => new Dictionary<string, object> { { "name", h.Name }, { "to", Where(h) }, { "state", h.State }, { "bad", h.Bad } }).ToList() } }; }
  public bool Working { get { return Busy1 && !mine; } }
  async void Do1(string what, string job, int seconds, string done, Action then = null) {
    for (int i = 0; i < 300 && mine; i++) await Task.Delay(100); if (Busy1 || Main.Busy || IsDisposed) { Say("Đang bận việc khác, thử lại sau ít giây.", true); return; } Busy1 = true; Buttons(); Say(what); var r = await Wsl.Bash(Main.Distro, "fixnhanh tunnel " + job, seconds); if (IsDisposed) return; Busy1 = false;
    if (r.Ok) { if (then != null) then(); Load1(done); Main.CopiesSeen(); } else { Say(Why(r), true); Buttons(); }
  }
  public static string Why(Wsl.Result r) { var l = r.Text.Split('\n').Select(x => x.Trim()).Where(x => x != "").ToList(); return (l.LastOrDefault(x => x.StartsWith("[LOI]")) ?? l.LastOrDefault() ?? "Mã lỗi " + r.Code).Replace("[LOI] ", "Lỗi: "); }
  public void Toggle() {
    if (!Up) { Do1("Đang bật Tunnel...", "start", 180, "Đã bật Tunnel.", () => Off(false)); return; } if (!Ui.Ask("Tắt Tunnel?\n\nKhách không vào được bằng tên miền, kể cả web Nhịp VPS và web khác đi qua đây. Trang vẫn chạy trong mạng nhà. Khởi động lại trang thì Tunnel cũng tự bật lại.")) return;
    Off(true); Do1("Đang tắt Tunnel...", "stop", 120, "Đã tắt Tunnel.");
  }
  public async void Add() {
    var a = AskHost(Main); if (a == null) return; if (a.Length != 2 || !HostForm.Good(a[0], a[1])) { Say("Tên miền hoặc địa chỉ web không hợp lệ.", true); return; }
    if (!Ui.Ask("Đưa " + a[1] + " ra Internet tại https://" + a[0] + "?\n\nAi biết tên miền cũng mở được trang đó, nên web phải có đăng nhập và mật khẩu mạnh.\n\nTrong cửa sổ đen hiện ra, mở đường dẫn Cloudflare để đăng nhập.")) return;
    var line = "fixnhanh tunnel add " + Wsl.Quote(a[0]) + " " + Wsl.Quote(a[1]); var r = await Wsl.Bash(Main.Distro, "printf '%s\\n' " + Wsl.Quote(line) + " 'echo; read -rp \"Nhan Enter de dong cua so.\"' >/root/them-ten-mien.sh", 30); if (IsDisposed) return; if (!r.Ok) { Say(Why(r), true); return; } try { MainForm.Console1(Main.Distro, "/root/them-ten-mien.sh"); Say("Làm tiếp trong cửa sổ đen vừa mở. Xong thì tên miền tự hiện ở đây."); } catch (Exception e) { Ui.Error(e.Message); }
  }
  public void Drop() { var h = Picked; if (h == null || h.Kind != "khac" || !Ui.Ask("Bỏ " + h.Name + " khỏi Tunnel?\n\nTừ Internet không vào được web đó nữa. Web vẫn chạy như cũ. Bản ghi tên miền còn trong Cloudflare, bạn tự xoá ở đó nếu không dùng nữa.")) return; Do1("Đang bỏ " + h.Name + "...", "remove " + Wsl.Quote(h.Name), 120, "Đã bỏ " + h.Name + "."); }
}
class HostForm : Dlg {
  public string[] Answer;
  public static bool Good(string h, string u) { return Regex.IsMatch(h, @"\A([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\z") && Regex.IsMatch(u, @"\Ahttps?://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?\z"); }
  public HostForm() : base("Thêm tên miền vào Tunnel") {
    Note("Dùng cho web khác chạy trên máy này hoặc máy trong cùng mạng. Tên miền phải thuộc tài khoản Cloudflare của bạn."); var a = Row("Tên miền", new TextBox { MaxLength = 200 }, 300); var b = Row("Địa chỉ web", new TextBox { MaxLength = 200 }, 300); Native.Hint(a, "web.tenmien.com"); Native.Hint(b, "http://192.168.1.10:8080"); Note("Địa chỉ web là địa chỉ bạn đang mở trong mạng nhà, không kèm phần sau cổng.");
    Func<string[]> read = () => { var h = a.Text.Trim().ToLowerInvariant(); if (h.StartsWith("https://")) h = h.Substring(8); var u = b.Text.Trim().TrimEnd('/'); if (u != "" && !u.Contains("://")) u = "http://" + u; return new[] { h.TrimEnd('/'), u }; };
    var ok = Btn("Tiếp tục", () => { Answer = read(); DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok; EventHandler see = (s, e) => { var x = read(); ok.Enabled = Good(x[0], x[1]); }; a.TextChanged += see; b.TextChanged += see; see(null, null);
  }
}
}
