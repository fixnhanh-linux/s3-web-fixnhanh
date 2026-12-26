using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace FixNhanh {
/** Thẻ Nhịp VPS: trông web cho thuê VPS chạy cùng máy. Mọi việc đi qua lệnh `fixnhanh vps` trong deploy/linux/install.sh. */
class VpsPage : Page {
  readonly Label head; readonly ListView list; readonly Pill open, admin, onoff, again, save, logs, link, name; readonly Prefs p; readonly Timer clock = new Timer { Interval = 1000 }; DateTime next = DateTime.MinValue; Dictionary<string, string> v = new Dictionary<string, string>(); bool there, asked, mine; int bad; bool? fine;
  public string Sum { get { return head.Text + "|" + string.Join(";", list.Items.Cast<ListViewItem>().Select(i => i.Text + "," + (i.SubItems.Count > 1 ? i.SubItems[1].Text : ""))); } }
  public VpsPage(MainForm m, int w, int h, Prefs prefs) : base(m, w, h) {
    p = prefs; head = Title("Web Nhịp VPS"); Line(Ui.Px(24)).Text = "Web cho thuê VPS chạy cùng máy này. Dữ liệu và cách cài riêng, không lẫn với kho S3."; list = List(Ui.Px(300), "Tình trạng web Nhịp VPS", new[] { "Mục", "Tình trạng" }, new[] { 28, 72 });
    open = Make("Mở trang", "\uE774", () => Ui.Open(Get("url")), true); admin = Make("Quản trị", "\uE7EF", () => Ui.Open(Get("url") + "/admin")); onoff = Make("Tắt web", "\uE7E8", Toggle); again = Make("Khởi động lại", Skin.Again, () => { if (Ui.Ask("Khởi động lại web Nhịp VPS? Khách bị ngắt vài giây. VPS của khách vẫn chạy.")) Do1("Đang khởi động lại...", "restart", 200, "Đã khởi động lại."); }); Row(open, admin, onoff, again);
    save = Make("Sao lưu", "\uE74E", Backup); logs = Make("Nhật ký", Skin.Lines, () => { using (var f = new LogForm(Main.Distro, "fixnhanh vps logs", "Nhật ký Nhịp VPS")) f.ShowDialog(Main); }); link = Make("Nối kho S3", "\uE71B", Link); name = Make("Tên miền", Skin.Link, Domain); Row(save, logs, link, name);
    clock.Tick += (s, e) => { if (DateTime.Now >= next && Main.Last != null && Main.Last.Local && !Main.Busy) Load1(); }; clock.Start(); Disposed += (s, e) => clock.Dispose(); VisibleChanged += (s, e) => { if (Visible) { next = DateTime.MinValue; Show1(); } }; Show1();
  }
  string Get(string k) { string x; return v.TryGetValue(k, out x) ? x : ""; } bool Up { get { return Get("ok") == "1"; } } bool Running { get { return Get("state") == "running" || Get("state") == "restarting"; } }
  void Show1() {
    if (!there) { head.Text = "Web Nhịp VPS"; Fill(list, new ListViewItem[0], asked ? "Chưa thấy web Nhịp VPS trong WSL" : "Đang tìm..."); } else {
      head.Text = Up ? "Nhịp VPS đang chạy" : Running ? "Nhịp VPS chưa trả lời" : "Nhịp VPS đang tắt"; head.ForeColor = Up || !Running ? Skin.Ink : Board.Of(Mood.Bad); var l = new List<ListViewItem>(); Action<string, string, bool> add = (k, t, warn) => l.Add(new ListViewItem(new[] { k, t }) { Name = k, ToolTipText = t, ForeColor = warn ? Board.Of(Mood.Warn) : Skin.Ink }); Func<string, long> n = k => { long x; return long.TryParse(Get(k), out x) ? x : 0; };
      bool pub = Get("url").StartsWith("https://"); add("Địa chỉ", Get("url") + (pub ? "" : " (chỉ mở được trên máy này, bấm Tên miền để khách vào được)"), !pub);
      if (Get("users") != "") { add("Khách", n("users").ToString("N0"), false); add("VPS", n("vps").ToString("N0") + (n("error") > 0 ? ", " + n("error") + " đang lỗi" : ""), n("error") > 0); add("Chờ bạn xử lý", n("topups") + n("tickets") == 0 ? "Không có" : string.Join(", ", new[] { n("topups") > 0 ? n("topups") + " khoản nạp chờ duyệt" : null, n("tickets") > 0 ? n("tickets") + " yêu cầu hỗ trợ" : null }.Where(x => x != null)), n("topups") + n("tickets") > 0); add("Cho thuê kho S3", Get("s3") == "" ? "Chưa nối. Bấm Nối kho S3 để khách thuê S3 ngay trong web VPS" : "Đã nối với " + Get("s3"), Get("s3") == ""); }
      long b = n("backup"); long last = Math.Max(b, p.VpsBackup); add("Sao lưu gần nhất", last == 0 ? "Chưa có. Bật Tự sao lưu ở mục Trang S3 thì web này cũng được chép kèm" : Unix(last).ToString("HH:mm dd/MM/yyyy") + ", " + Ago(Unix(last)), last == 0 || (DateTime.Now - Unix(last)).TotalDays > 7); add("Thư mục cài", Get("dir"), false); Fill(list, l, "");
    } Buttons();
  }
  void Buttons() { bool ok = there && !Busy1; open.Enabled = admin.Enabled = ok && Up; onoff.Enabled = ok; onoff.Text = Running ? "Tắt web" : "Bật web"; again.Enabled = ok && Running; save.Enabled = link.Enabled = ok && Up; link.Text = Get("s3") == "" ? "Nối kho S3" : "Nối lại S3"; name.Enabled = ok && Up && Main.Last != null && Main.Last.Tunnel; logs.Enabled = there; }
  public async void Load1(string after = null) {
    if (Busy1 || !Ready()) return; bool full = Visible && Main.Visible; next = DateTime.Now.AddSeconds(!there && asked ? 120 : full ? 15 : 60); Busy1 = mine = true; try {
      var r = await Wsl.Bash(Main.Distro, "fixnhanh vps status" + (full || !asked ? "" : " ngan"), 60); if (IsDisposed) return; bool old = r.Text.Contains("Dung: sudo fixnhanh status"); asked = true;
      if (!r.Text.Contains("\nstate=") && !r.Text.StartsWith("state=")) { if (r.Text.Contains("Chua thay web Nhip VPS") || old) { there = false; fine = null; } if (old && full) Say("Trang đang ở bản cũ. Hãy bấm Cập nhật để dùng mục này.", true); else if (full) Say(""); } else {
        there = true; var d = r.Text.Split('\n').Select(x => x.Trim()).Where(x => x.IndexOf('=') > 0).GroupBy(x => x.Substring(0, x.IndexOf('='))).ToDictionary(g => g.Key, g => g.Last().Substring(g.Key.Length + 1)); if (!full) foreach (var k in new[] { "users", "vps", "error", "topups", "tickets", "s3" }) if (Get(k) != "" && !d.ContainsKey(k)) d[k] = Get(k); v = d;
        // Web tự tắt giữa chừng thì báo một lần; người dùng bấm tắt thì thôi.
        bad = Up ? 0 : bad + 1; if (Up) { if (fine == false) Main.Alarm("Web Nhịp VPS đã chạy lại."); fine = true; } else if (Running && fine == true && bad >= 2) { fine = false; Main.Alarm("Web Nhịp VPS không trả lời. Mở mục Nhịp VPS trong app, bấm Khởi động lại hoặc xem Nhật ký."); } else if (!Running) fine = null;
      }
    } finally { Busy1 = mine = false; } Show1(); if (after != null) Say(after);
  }
  /** Đang hỏi tình trạng thì không tính là bận, để app vẫn thoát và cập nhật được. */ public bool Working { get { return Busy1 && !mine; } }
  async void Do1(string what, string job, int seconds, string done, Action then = null) {
    for (int i = 0; i < 100 && mine; i++) await System.Threading.Tasks.Task.Delay(100); if (Busy1 || Main.Busy || IsDisposed) { Say("Đang bận việc khác, thử lại sau ít giây.", true); return; } Busy1 = true; Buttons(); Say(what); var r = await Wsl.Bash(Main.Distro, "fixnhanh vps " + job, seconds); if (IsDisposed) return; Busy1 = false; fine = null; bad = 0;
    if (r.Ok) { if (then != null) then(); Load1(done); } else { var l = r.Text.Split('\n').Select(x => x.Trim()).Where(x => x != "").ToList(); Say((l.LastOrDefault(x => x.StartsWith("[LOI]")) ?? l.LastOrDefault() ?? "Mã lỗi " + r.Code).Replace("[LOI] ", "Lỗi: "), true); Buttons(); next = DateTime.Now.AddSeconds(10); }
  }
  public void Toggle() { if (Running && !Ui.Ask("Tắt web Nhịp VPS? Khách không vào web được cho tới khi bật lại. VPS của khách vẫn chạy, nhưng gia hạn và nạp tiền phải chờ.")) return; if (Running) Do1("Đang tắt...", "stop", 120, "Đã tắt web Nhịp VPS."); else Do1("Đang bật...", "start", 300, "Đã bật web Nhịp VPS."); }
  public void Backup() {
    var dir = MainForm.AskDir(Main, Directory.Exists(p.Folder) ? p.Folder : App.Home); if (dir == null) return; var to = Wsl.PathOf(dir); if (to == null) { Ui.Error("Hãy chọn thư mục trên ổ của máy này, không chọn ổ mạng."); return; }
    Do1("Đang sao lưu...", "backup " + Wsl.Quote(to), 1800, "Đã sao lưu vào " + dir + ". File chứa khoá và dữ liệu khách, hãy cất kỹ.", () => { p.VpsBackup = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds; p.Save(); });
  }
  public void Link() { if (Ui.Ask("Nối kho S3 vào web Nhịp VPS?\n\nKhách của web VPS thuê được kho S3 ngay trong đó. App tự tạo khoá kết nối cho hai bên. Trang S3 có thể ngắt vài giây.")) Do1("Đang nối hai web...", "link", 300, "Đã nối. Vào Quản trị của web VPS, mục Lưu trữ S3, thêm gói và đặt giá."); }
  public async void Domain() {
    if (!Ui.Ask("Cho web Nhịp VPS một tên miền, ví dụ vps.fixcham.cloud?\n\nTrong cửa sổ đen hiện ra, bạn gõ tên miền rồi mở đường dẫn Cloudflare để đăng nhập. Dùng chung đường nối của trang S3, tên miền cũ giữ nguyên.")) return;
    var r = await Wsl.Bash(Main.Distro, "printf '%s\\n' 'fixnhanh vps domain' 'echo; read -rp \"Nhan Enter de dong cua so.\"' >/root/ten-mien-vps.sh", 30); if (IsDisposed) return; if (!r.Ok) { Say(r.Text, true); return; } try { MainForm.Console1(Main.Distro, "/root/ten-mien-vps.sh"); Say("Làm tiếp trong cửa sổ đen vừa mở."); } catch (Exception e) { Ui.Error(e.Message); }
  }
}
}
