using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;

namespace FixNhanh {
/** Thẻ Khách hàng: xem nhanh ai đang dùng bao nhiêu, duyệt và khoá. Việc khác làm trên web Quản trị. */
class PeoplePage : Page {
  class One { public long Id, Used, Quota, Files, Login; public string Mail, Name, Role, State, Plan; public bool Admin { get { return Role == "admin"; } } }
  readonly Label sum; readonly TextBox find; readonly ListView list; readonly Pill allow, stop, web, pass; List<One> all = new List<One>(); public string Sum { get { return sum.Text; } }
  public static Func<Form, string[], KeyValuePair<int, string>?> AskPass = (o, l) => { using (var f = new PassForm(l)) return f.ShowDialog(o) == DialogResult.OK ? new KeyValuePair<int, string>(f.Who, f.Pass) : (KeyValuePair<int, string>?)null; };
  public PeoplePage(MainForm m, int w, int h) : base(m, w, h) {
    Title("Khách hàng"); sum = Line(Ui.Px(40)); find = new TextBox { AccessibleName = "Tìm khách" }; var box = new Field(find, Skin.Search) { Bounds = new Rectangle(0, Y, w - Ui.Px(120), Ui.Px(34)) }; Controls.Add(box); Native.Hint(find, "Tìm theo email hoặc tên"); var again = Make("Tải lại", Skin.Again, () => Load1()); again.SetBounds(w - Ui.Px(110), Y, Ui.Px(110), Ui.Px(34)); Y += Ui.Px(46); find.TextChanged += (s, e) => Show1();
    list = List(h - Y - Ui.Px(92), "Danh sách khách", new[] { "Email", "Gói", "Đã dùng", "File", "Vào gần nhất", "Tình trạng" }, new[] { 32, 11, 21, 9, 15, 12 }); list.SelectedIndexChanged += (s, e) => Buttons();
    allow = Make("Duyệt, mở khoá", "\uE73E", () => Change("active")); stop = Make("Khoá", "\uE72E", () => Change("banned")); web = Make("Quản lý trên web", "\uE774", () => { if (Main.Last != null) Ui.OpenDrive(Main.Last.Url + "/admin/users"); }); pass = Make("Quên mật khẩu", "\uE8D7", Reset); Row(allow, stop, web, pass); VisibleChanged += (s, e) => { if (Visible) Load1(); }; Buttons();
  }
  One Picked { get { return list.SelectedItems.Count == 0 ? null : list.SelectedItems[0].Tag as One; } }
  void Buttons() { var u = Picked; bool ok = !Busy1 && u != null && !u.Admin; allow.Enabled = ok && u.State != "active"; stop.Enabled = ok && u.State != "banned"; pass.Enabled = !Busy1 && all.Any(x => x.Admin); web.Enabled = Main.Last != null && Main.Last.Local; }
  void Show1() { var q = find.Text.Trim(); Fill(list, all.Where(u => q == "" || u.Mail.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0 || u.Name.IndexOf(q, StringComparison.CurrentCultureIgnoreCase) >= 0).Select(u => new ListViewItem(new[] { u.Mail, u.Plan, Disks.Size(u.Used) + " / " + Disks.Size(u.Quota), u.Files.ToString("N0"), u.Login == 0 ? "Chưa lần nào" : Ago(Unix(u.Login / 1000)), u.Admin ? "Quản trị" : u.State == "pending" ? "Chờ duyệt" : u.State == "banned" ? "Bị khoá" : u.Used >= u.Quota ? "Hết chỗ" : "Đang dùng" }) { Tag = u, Name = u.Id.ToString(), ToolTipText = u.Name, ForeColor = u.State == "banned" ? Skin.Pale : u.State == "pending" || u.Used >= u.Quota ? Board.Of(Mood.Warn) : Skin.Ink }), all.Count == 0 ? "Chưa có ai" : "Không tìm thấy"); Buttons(); }
  public async void Load1(string after = null) {
    if (Busy1 || !Ready()) return; Busy1 = true; Buttons(); Say("Đang tải..."); string bad = null; try {
      var o = await Aide.Ask(Main.Distro, "khach"); if (IsDisposed) return; all = ((object[])o["users"]).Cast<Dictionary<string, object>>().Select(x => new One { Id = Aide.Num(x, "id"), Mail = Aide.Str(x, "email"), Name = Aide.Str(x, "name"), Role = Aide.Str(x, "role"), State = Aide.Str(x, "status"), Plan = Aide.Str(x, "plan"), Used = Aide.Num(x, "used"), Quota = Aide.Num(x, "quota"), Files = Aide.Num(x, "files"), Login = Aide.Num(x, "login") }).ToList();
      var wait = new[] { new { n = Aide.Num(o, "pending"), t = "khách chờ duyệt" }, new { n = Aide.Num(o, "requests"), t = "yêu cầu nâng gói" }, new { n = Aide.Num(o, "reports"), t = "báo cáo vi phạm" } }.Where(x => x.n > 0).Select(x => x.n + " " + x.t).ToArray(); sum.Text = Aide.Num(o, "total") + " tài khoản, đang giữ " + Aide.Num(o, "files").ToString("N0") + " file, " + Disks.Size(Aide.Num(o, "bytes")) + ".\n" + (wait.Length == 0 ? "Không có việc nào chờ bạn." : "Đang chờ bạn: " + string.Join(", ", wait) + "."); if (Aide.Num(o, "total") > all.Count) after = after ?? "Chỉ hiện " + all.Count + " khách dùng nhiều nhất. Xem hết trên web.";
    } catch (Exception e) { bad = e.Message; } finally { Busy1 = false; } if (IsDisposed) return; Show1(); Say(bad ?? after ?? "", bad != null);
  }
  async void Do1(string what, string job, string input, Func<string, string> done) { if (Busy1) return; Busy1 = true; Buttons(); Say(what); string bad = null, ok = null; try { var o = await Aide.Ask(Main.Distro, job, input); ok = done(Aide.Str(o, "email")); } catch (Exception e) { bad = e.Message; } Busy1 = false; if (IsDisposed) return; if (bad != null) { Say(bad, true); Buttons(); } else Load1(ok); }
  public void Change(string to) { var u = Picked; if (u == null || u.Admin) return; bool off = to == "banned"; if (off && !Ui.Ask("Khoá " + u.Mail + "?\n\nKhách bị đăng xuất; key S3, kho công khai và liên kết chia sẻ ngừng chạy. Dữ liệu vẫn giữ, mở khoá lại được.")) return; Do1(off ? "Đang khoá..." : "Đang mở...", "trangthai " + u.Id + " " + to, null, m => (off ? "Đã khoá " : "Đã mở ") + m + "."); }
  /** Dùng khi không vào được trang Quản trị. Người gõ mật khẩu là người đang ngồi ở máy chủ. */
  public void Reset() { var l = all.Where(x => x.Admin).ToList(); if (l.Count == 0) return; var r = AskPass(Main, l.Select(x => x.Mail).ToArray()); if (r == null) return; Do1("Đang đặt mật khẩu...", "matkhau " + l[r.Value.Key].Id, r.Value.Value, m => "Đã đặt mật khẩu mới cho " + m + ". Mọi thiết bị cũ bị đăng xuất."); }
}
class PassForm : Dlg {
  public int Who; public string Pass;
  public PassForm(string[] mails) : base("Đặt lại mật khẩu quản trị") {
    Note("Dùng khi quên mật khẩu hoặc mất điện thoại có mã 2 bước. Xác thực 2 bước bị tắt, mọi thiết bị đang đăng nhập bị đăng xuất."); var who = Row("Tài khoản", Combo(mails, 0), 300); var a = Row("Mật khẩu mới", new TextBox { UseSystemPasswordChar = true, MaxLength = 200 }, 300); var b = Row("Gõ lại", new TextBox { UseSystemPasswordChar = true, MaxLength = 200 }, 300); var why = Note("Ít nhất 8 ký tự."); var ok = Btn("Đặt mật khẩu", () => { Who = who.SelectedIndex; Pass = a.Text; DialogResult = DialogResult.OK; }, true); ok.Enabled = false; Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
    EventHandler see = (s, e) => { ok.Enabled = a.Text.Length >= 8 && a.Text == b.Text; why.Text = a.Text.Length < 8 ? "Ít nhất 8 ký tự." : a.Text != b.Text ? "Hai lần gõ chưa giống nhau." : "Được rồi."; }; a.TextChanged += see; b.TextChanged += see;
  }
}
}
