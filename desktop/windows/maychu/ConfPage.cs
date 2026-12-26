using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Thẻ Cài đặt: lựa chọn của app, và những cài đặt của trang nằm trên máy chủ (email, quét virus). */
class ConfPage : Page {
  readonly CheckBox boot, awake, night, scan; readonly ListView list; readonly Pill mail, site, look, folder; readonly Prefs p; Dictionary<string, string> v = new Dictionary<string, string>(); bool filling, known;
  public static Func<Form, MailForm, Dictionary<string, string>> AskMail = (o, f) => { using (f) return f.ShowDialog(o) == DialogResult.OK ? f.Answer : null; };
  public string Sum { get { return scan.Checked + "|" + string.Join(";", list.Items.Cast<ListViewItem>().Select(i => i.Text + "," + (i.SubItems.Count > 1 ? i.SubItems[1].Text : ""))); } }
  public ConfPage(MainForm m, int w, int h, Prefs prefs) : base(m, w, h) {
    p = prefs; Title("App Máy Chủ"); boot = Tick("Tự chạy app khi mở máy, để trang tự lên sau khi đăng nhập Windows", x => Setup.AutoStart = x); awake = Tick("Không cho máy tự ngủ khi trang đang bật", x => { p.Awake = x; p.Save(); Native.Awake(x && p.On); }); night = Tick("Tự cập nhật lúc 4 giờ sáng khi có bản mới", x => { p.Night = x; p.Save(); }); Y += Ui.Px(10);
    Title("Trang S3"); scan = Tick("Quét virus file khách gửi lên (cần thêm khoảng 2 GB bộ nhớ)", Scan); Y += Ui.Px(4); list = List(Ui.Px(196), "Cài đặt của trang", new[] { "Mục", "Đang đặt" }, new[] { 28, 72 });
    mail = Make("Email gửi khách", "\uE715", Mail, true); site = Make("Cài đặt trên web", Skin.Gear, () => Ui.Open(Main.Last.Url + "/admin/settings")); look = Make("Tunnel, tên miền", Skin.Link, () => Main.Turn(9)); folder = Make("Thư mục của app", Skin.Open, () => Ui.OpenDrive(Config.Dir)); Row(mail, site, look, folder); Line(Ui.Px(44)).Text = "Tên trang, cho khách tự đăng ký, gói và liên hệ: chỉnh trong Cài đặt trên web. Lịch sao lưu ở mục Sao lưu, bộ nhớ WSL ở mục Tối ưu Windows.";
    VisibleChanged += (s, e) => { if (Visible) { Show1(); Load1(); } }; Show1();
  }
  CheckBox Tick(string t, Action<bool> a) { var c = new CheckBox { Text = t, AutoSize = true, UseMnemonic = false, Location = new Point(0, Y) }; c.CheckedChanged += (s, e) => { if (!filling) a(c.Checked); }; Controls.Add(c); Y += Ui.Px(28); return c; }
  string Get(string k) { string x; return v.TryGetValue(k, out x) ? x : ""; }
  void Show1() {
    filling = true; boot.Checked = Setup.AutoStart; boot.Enabled = Setup.Installed; awake.Checked = p.Awake; night.Checked = p.Night; scan.Checked = Get("CLAMAV_HOST") != ""; filling = false; var l = new List<ListViewItem>(); Action<string, string, bool> add = (k, t, warn) => l.Add(new ListViewItem(new[] { k, t }) { Name = k, ToolTipText = t, ForeColor = warn ? Board.Of(Mood.Warn) : Skin.Ink });
    if (known) { bool m = Get("SMTP_HOST") != ""; add("Địa chỉ trang", Get("APP_URL"), false); add("Địa chỉ S3", Get("S3_PUBLIC_URL"), false); add("Cổng trên máy này", Get("PORT"), false); add("Email gửi khách", m ? (Get("SMTP_USER") == "" ? Get("SMTP_FROM") : Get("SMTP_USER")) + " qua " + Get("SMTP_HOST") + ":" + Get("SMTP_PORT") : "Chưa đặt. Khách quên mật khẩu phải nhờ bạn đặt lại", !m); add("Phiên bản", "Trang " + Main.SiteVersion + ", app " + App.Version, false); } Fill(list, l, "Đang xem..."); Buttons();
  }
  void Buttons() { bool ok = known && !Busy1 && !Main.Busy && Main.Last != null && Main.Last.Local; scan.Enabled = mail.Enabled = ok; site.Enabled = Main.Last != null && Main.Last.Local; }
  public bool Working { get { return Busy1 && !mine; } } bool mine;
  public async void Load1(string after = null) {
    if (Busy1 || !Ready()) return; Busy1 = mine = true; try { var r = await Wsl.Bash(Main.Distro, "fixnhanh conf", 40); if (IsDisposed) return; if (!r.Text.Contains("PORT=")) { Say("Trang đang ở bản cũ. Hãy bấm Cập nhật để dùng mục này.", true); return; } v = r.Text.Split('\n').Select(x => x.Trim()).Where(x => x.IndexOf('=') > 0).GroupBy(x => x.Substring(0, x.IndexOf('='))).ToDictionary(g => g.Key, g => g.Last().Substring(g.Key.Length + 1)); known = true; if (after != null) Say(after); } finally { Busy1 = mine = false; if (!IsDisposed) Show1(); }
  }
  async Task<bool> Free() { for (int i = 0; i < 300 && mine; i++) await Task.Delay(100); if (!Busy1 && !Main.Busy && !IsDisposed) return true; Say("Đang bận việc khác, thử lại sau ít giây.", true); Show1(); return false; }
  async void Scan(bool on) {
    long ram; long.TryParse(Get("ram"), out ram); if (!Ui.Ask(on ? "Bật quét virus?\n\nTải khoảng 400 MB, lần đầu chờ vài phút. Trang ngắt vài giây." + (ram > 0 && ram < 3500 ? "\n\nWSL chỉ có " + Board.Gb(ram) + " bộ nhớ, trang có thể chậm hoặc tự tắt. Nên tăng lên từ 4 GB ở mục Tối ưu Windows trước." : "") : "Tắt quét virus?\n\nFile khách gửi qua Gửi file và Nhận file sẽ không được kiểm tra nữa. Trang ngắt vài giây.")) { Show1(); return; }
    if (!await Free()) return; Busy1 = true; Buttons(); Say(on ? "Đang bật quét virus..." : "Đang tắt quét virus..."); var r = await Wsl.Bash(Main.Distro, "fixnhanh conf scan " + (on ? "on" : "off"), 1800); if (IsDisposed) return; Busy1 = false; if (r.Ok) Load1(on ? "Đã bật. Vài phút đầu file gửi lên phải chờ tải mẫu virus." : "Đã tắt quét virus."); else { Say(TunnelPage.Why(r), true); Show1(); } Main.CopiesSeen();
  }
  public async void Mail() {
    var a = AskMail(Main, new MailForm(Get("SMTP_HOST"), Get("SMTP_PORT"), Get("SMTP_USER"), Get("SMTP_FROM"), Get("pass") == "1")); if (a == null || !await Free()) return; bool off = a["host"] == ""; if (off && !Ui.Ask("Tắt gửi email? Khách không tự lấy lại mật khẩu được và không cần xác minh email khi đăng ký.")) return; Busy1 = true; Buttons(); string bad = null;
    if (!off) { Say("Đang gửi thư thử tới " + a["to"] + "..."); try { await Aide.Ask(Main.Distro, "thumail", Updates.Json(a), 90); } catch (Exception e) { bad = e.Message.Contains("Không có việc này") ? "Trang đang ở bản cũ. Hãy bấm Cập nhật để dùng mục này." : e.Message; } if (IsDisposed) return; }
    if (bad == null) { Say("Đang lưu, trang ngắt vài giây..."); var t = "SMTP_HOST=" + a["host"] + "\nSMTP_PORT=" + a["port"] + "\nSMTP_USER=" + a["user"] + "\nSMTP_FROM=" + a["from"] + "\nSMTP_PASS=" + a["pass"] + "\n"; var r = await Wsl.Bash(Main.Distro, "echo " + Convert.ToBase64String(Encoding.UTF8.GetBytes(t)) + " | base64 -d | fixnhanh conf mail", 200); if (IsDisposed) return; if (!r.Ok) bad = TunnelPage.Why(r); }
    Busy1 = false; if (bad != null) { Say(bad, true); Show1(); } else Load1(off ? "Đã tắt gửi email." : "Đã lưu. Thư thử đã gửi tới " + a["to"] + ", xem cả mục thư rác."); Main.CopiesSeen();
  }
}
class MailForm : Dlg {
  public Dictionary<string, string> Answer; static readonly string[,] Known = { { "Gmail", "smtp.gmail.com", "587" }, { "Zoho Mail", "smtp.zoho.com", "465" }, { "Brevo", "smtp-relay.brevo.com", "587" }, { "Khác", "", "587" } };
  public MailForm(string host, string port, string user, string from, bool pass) : base("Email gửi khách") {
    Note("Trang dùng email này để gửi thư xác minh và đặt lại mật khẩu cho khách. Bật rồi thì khách đăng ký phải xác minh email."); int at = host == "" ? 0 : 3; for (int i = 0; i < 3; i++) if (Known[i, 1] == host) at = i;
    var kind = Row("Dịch vụ", Combo(Enumerable.Range(0, 4).Select(i => Known[i, 0]).ToArray(), at), 300); var h = Row("Máy chủ", new TextBox { Text = host == "" ? Known[0, 1] : host, MaxLength = 200 }, 300); var c = Row("Cổng", new TextBox { Text = port == "" ? "587" : port, MaxLength = 5 }, 90); var u = Row("Tài khoản", new TextBox { Text = user, MaxLength = 200 }, 300); var w = Row("Mật khẩu", new TextBox { UseSystemPasswordChar = true, MaxLength = 200 }, 300); if (pass) Native.Hint(w, "Để trống để giữ mật khẩu cũ"); var f = Row("Người gửi", new TextBox { Text = from, MaxLength = 200 }, 300); Native.Hint(f, "Để trống để dùng tài khoản trên"); var to = Row("Gửi thư thử tới", new TextBox { MaxLength = 200, Text = user.Contains("@") ? user : "" }, 300);
    Note("Gmail: bật xác minh 2 bước, rồi tạo mật khẩu ứng dụng ở myaccount.google.com/apppasswords và dán vào đây. Mật khẩu được lưu trên máy chủ, không gửi đi đâu khác."); kind.SelectedIndexChanged += (s, e) => { int i = kind.SelectedIndex; h.Text = Known[i, 1]; c.Text = Known[i, 2]; };
    Func<bool, Dictionary<string, string>> read = none => new Dictionary<string, string> { { "host", none ? "" : h.Text.Trim() }, { "port", c.Text.Trim() }, { "user", u.Text.Trim() }, { "pass", kind.SelectedIndex == 0 ? w.Text.Replace(" ", "") : w.Text }, { "from", f.Text.Trim() == "" ? u.Text.Trim() : f.Text.Trim() }, { "to", to.Text.Trim() } };
    var ok = Btn("Gửi thử và lưu", () => { Answer = read(false); DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); if (host != "") Foot.Controls.Add(Btn("Tắt gửi email", () => { Answer = read(true); DialogResult = DialogResult.OK; })); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
    EventHandler see = (s, e) => { int n; ok.Enabled = h.Text.Trim() != "" && int.TryParse(c.Text, out n) && n > 0 && n < 65536 && to.Text.Contains("@") && (u.Text.Trim() == "" ? f.Text.Contains("@") : pass || w.Text != ""); }; foreach (var x in new[] { h, c, u, w, f, to }) x.TextChanged += see; see(null, null);
  }
}
}
