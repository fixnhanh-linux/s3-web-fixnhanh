using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace FixNhanh {
/** Thẻ Chống phá: ai đang gửi dồn dập, ai đang bị chặn. Việc đếm và chặn do server/guard.js làm, app tắt vẫn chạy. */
class GuardPage : Page {
  readonly Label head, sum; readonly ListView who, log; readonly Pill block, free, tight, web; readonly ComboBox mode; readonly Timer clock = new Timer { Interval = 1000 }; DateTime next = DateTime.MinValue; bool filling, isTight, known;
  static readonly string[] Ids = { "block", "watch", "off" }; public string Sum { get { return head.Text + "|" + sum.Text.Replace("\n", " "); } }
  public static Func<Form, string, string> AskIp = (o, was) => { using (var f = new BlockForm(was)) return f.ShowDialog(o) == DialogResult.OK ? f.Answer : null; };
  public GuardPage(MainForm m, int w, int h) : base(m, w, h) {
    head = Title("Chống phá, theo dõi DDoS"); mode = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList }; mode.Items.AddRange(new object[] { "Tự chặn", "Chỉ theo dõi", "Tắt" }); mode.SelectedIndex = 0; mode.AccessibleName = "Chế độ chống phá"; mode.SetBounds(w - Ui.Px(140), 0, Ui.Px(140), Ui.Px(26)); Controls.Add(mode); mode.BringToFront(); mode.SelectedIndexChanged += (s, e) => { if (!filling) Do1("Đang đổi...", "chedo " + Ids[mode.SelectedIndex], "Đã đổi chế độ."); }; sum = Line(Ui.Px(44));
    who = List(Ui.Px(196), "Địa chỉ gửi nhiều và đang bị chặn", new[] { "Địa chỉ", "Mỗi phút", "Bị từ chối", "15 phút", "Tình trạng", "Gần nhất" }, new[] { 23, 11, 12, 10, 19, 25 }); who.SelectedIndexChanged += (s, e) => Buttons();
    block = Make("Chặn", "\uE72E", Block); free = Make("Bỏ chặn", "\uE785", () => { var ip = Picked; if (ip != null) Do1("Đang bỏ chặn...", "bochan " + ip, "Đã bỏ chặn " + ip + "."); }); tight = Make("Siết chặt 1 giờ", "\uE83D", Tight); web = Make("Xem trên web", "\uE774", () => { if (Main.Last != null) Ui.OpenDrive(Main.Last.Url + "/admin/guard"); }); Row(block, free, tight, web);
    Title("Nhật ký"); log = List(h - Y - Ui.Px(30), "Nhật ký chống phá", new[] { "Lúc", "Việc", "Địa chỉ", "Chi tiết" }, new[] { 17, 14, 21, 48 });
    clock.Tick += (s, e) => { if (Visible && Main.Visible && DateTime.Now >= next) Load1(); }; clock.Start(); Disposed += (s, e) => clock.Dispose(); VisibleChanged += (s, e) => { if (Visible) Load1(); }; Buttons();
  }
  string Picked { get { return who.SelectedItems.Count == 0 || who.SelectedItems[0].Name == "" ? null : who.SelectedItems[0].Name; } } bool Held { get { return who.SelectedItems.Count > 0 && (string)who.SelectedItems[0].Tag == "chan"; } }
  void Buttons() { bool ok = known && !Busy1; block.Enabled = ok && !Held; free.Enabled = ok && Held; tight.Enabled = ok && mode.SelectedIndex != 2; tight.Text = isTight ? "Tắt siết chặt" : "Siết chặt 1 giờ"; web.Enabled = Main.Last != null && Main.Last.Local; mode.Enabled = ok; }
  static object[] Rows(Dictionary<string, object> o, string k) { object v; return o.TryGetValue(k, out v) && v is object[] ? (object[])v : new object[0]; }
  static string Kind(string k) { switch (k) { case "chan": return "Chặn"; case "bo": return "Bỏ chặn"; case "dot": return "Bắt đầu đợt"; case "het": return "Hết đợt"; case "cao": return "Gửi nhiều"; case "siet": return "Siết chặt"; case "chedo": return "Đổi chế độ"; default: return k; } }
  public async void Load1(string after = null) {
    next = DateTime.Now.AddSeconds(10); if (Busy1 || Main.Busy || !Ready() || Main.Last == null || !Main.Last.Local) return; Busy1 = true; string bad = null; try {
      var o = await Aide.Ask(Main.Distro, "chongpha"); if (IsDisposed) return; known = true; object v; var live = o.TryGetValue("live", out v) ? v as Dictionary<string, object> : null; long now = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds; if (live != null && Math.Abs(now - Aide.Num(live, "at")) > 120000) live = null; filling = true; mode.SelectedIndex = Math.Max(0, Array.IndexOf(Ids, Aide.Str(o, "mode"))); filling = false; isTight = Aide.Num(o, "tight") > now;
      var held = Rows(o, "blocks").Cast<Dictionary<string, object>>().ToList(); var top = live == null ? new List<Dictionary<string, object>>() : Rows(live, "top").Cast<Dictionary<string, object>>().ToList(); var fight = live != null && live.TryGetValue("attack", out v) ? v as Dictionary<string, object> : null; var rate = live != null && live.TryGetValue("rate", out v) ? v as Dictionary<string, object> : null;
      head.Text = fight != null ? "Trang đang bị gửi dồn dập" : mode.SelectedIndex == 2 ? "Chống phá đang tắt" : "Chống phá: không có tấn công"; head.ForeColor = fight != null ? Board.Of(Mood.Bad) : Skin.Ink;
      sum.Text = (rate == null ? "Chưa có số liệu." : "Web " + Aide.Num(rate, "web").ToString("N0") + ", cổng S3 " + Aide.Num(rate, "s3").ToString("N0") + " lượt mỗi phút, từ " + Aide.Num(live, "ips").ToString("N0") + " địa chỉ. Đang chặn " + held.Count + ".") + "\n" + (fight != null ? "Từ " + Unix(Aide.Num(fight, "at") / 1000).ToString("HH:mm") + ", cao nhất " + Aide.Num(fight, "peak").ToString("N0") + " lượt mỗi phút. Trang chậm thì bật Under Attack Mode trong Cloudflare." : isTight ? "Đang siết chặt: mỗi địa chỉ chỉ được gửi một phần tư mức thường." : "Tấn công làm nghẽn cả đường mạng thì cần Cloudflare chặn giúp.");
      var byIp = top.ToDictionary(x => Aide.Str(x, "ip")); var ban = new HashSet<string>(held.Select(x => Aide.Str(x, "ip"))); Func<Dictionary<string, object>, string, string> n = (x, k) => x == null ? "" : Aide.Num(x, k).ToString("N0");
      Fill(who, held.Take(100).Select(b => { var ip = Aide.Str(b, "ip"); Dictionary<string, object> x; byIp.TryGetValue(ip, out x); long until = Aide.Num(b, "until"); return new ListViewItem(new[] { ip, n(x, "rate"), n(x, "bad"), n(x, "total"), until == 0 ? "Chặn tới khi bỏ" : "Chặn tới " + Unix(until / 1000).ToString("HH:mm dd/MM"), x == null ? "" : Aide.Str(x, "path") }) { Name = ip, Tag = "chan", ForeColor = Board.Of(Mood.Bad), ToolTipText = Aide.Str(b, "why") }; })
        .Concat(top.Where(x => !ban.Contains(Aide.Str(x, "ip"))).Select(x => new ListViewItem(new[] { Aide.Str(x, "ip"), n(x, "rate"), n(x, "bad"), n(x, "total"), Aide.Str(x, "local") == "True" ? "Mạng nội bộ" : Aide.Str(x, "mine") == "True" ? "Quản trị viên" : "Bình thường", Aide.Str(x, "path") }) { Name = Aide.Str(x, "ip"), Tag = "", ToolTipText = (Aide.Str(x, "cc") + " " + Aide.Str(x, "ua")).Trim() })), "Chưa có lượt nào");
      Fill(log, Rows(o, "events").Cast<Dictionary<string, object>>().Select(x => { var k = Aide.Str(x, "kind"); return new ListViewItem(new[] { Unix(Aide.Num(x, "at") / 1000).ToString("HH:mm dd/MM"), Kind(k), Aide.Str(x, "ip"), Aide.Str(x, "text") }) { Name = Aide.Num(x, "at") + k + Aide.Str(x, "ip"), ToolTipText = Aide.Str(x, "text"), ForeColor = k == "dot" ? Board.Of(Mood.Bad) : Skin.Ink }; }), "Chưa chặn ai");
    } catch (Exception e) { bad = e.Message.Contains("Không có việc này") ? "Trang đang ở bản cũ. Hãy bấm Cập nhật để dùng mục này." : e.Message; } finally { Busy1 = false; } if (IsDisposed) return; Buttons(); if (bad != null || after != null) Say(bad ?? after, bad != null);
  }
  async void Do1(string what, string job, string done) { if (Busy1) return; Busy1 = true; Buttons(); Say(what); string bad = null; try { await Aide.Ask(Main.Distro, job); } catch (Exception e) { bad = e.Message; } Busy1 = false; if (IsDisposed) return; if (bad != null) { Say(bad, true); Load1(bad); Say(bad, true); } else Load1(done); }
  public void Tight() { if (!isTight && !Ui.Ask("Siết chặt trong 1 giờ?\n\nMỗi địa chỉ chỉ được gửi một phần tư mức bình thường. Dùng khi thấy trang bị phá.")) return; Do1(isTight ? "Đang tắt..." : "Đang siết chặt...", "siet " + (isTight ? "0" : "1"), isTight ? "Đã tắt siết chặt." : "Đã siết chặt trong 1 giờ."); }
  /** Chỉ chữ số, chữ a-f, dấu chấm, hai chấm và gạch chéo mới đi vào dòng lệnh. */
  public void Block() { var a = AskIp(Main, Picked ?? ""); if (a == null) return; if (!Regex.IsMatch(a, @"\A[0-9a-fA-F:./]{3,50} \d{1,3}\z")) { Say("Địa chỉ IP không hợp lệ.", true); return; } Do1("Đang chặn...", "chan " + a, "Đã chặn " + a.Split(' ')[0] + "."); }
}
class BlockForm : Dlg {
  public string Answer; static readonly int[] Hours = { 1, 24, 168, 720, 0 };
  public BlockForm(string ip) : base("Chặn địa chỉ IP") {
    Note("Người ở địa chỉ này không vào được web và kho S3. Mạng di động thường dùng chung một địa chỉ cho nhiều người."); var a = Row("Địa chỉ", new TextBox { Text = ip, MaxLength = 50 }, 260); var h = Row("Chặn trong", Combo(new[] { "1 giờ", "1 ngày", "7 ngày", "30 ngày", "Tới khi tôi bỏ" }, 1), 260);
    var ok = Btn("Chặn", () => { Answer = a.Text.Trim() + " " + Hours[h.SelectedIndex]; DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok; EventHandler see = (s, e) => { System.Net.IPAddress x; ok.Enabled = System.Net.IPAddress.TryParse(a.Text.Trim().Replace("::/64", "::"), out x); }; a.TextChanged += see; see(null, null);
  }
}
}
