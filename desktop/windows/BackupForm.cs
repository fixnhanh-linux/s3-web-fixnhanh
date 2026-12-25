using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Danh sách thư mục đang tự sao lưu. */
class BackupForm : Form {
  readonly ListView list; readonly Label who, now; readonly Button log, pause, add; readonly System.Windows.Forms.Timer tick = new System.Windows.Forms.Timer { Interval = 700 };
  public BackupForm() {
    Text = "Tự sao lưu thư mục"; Icon = Ui.AppIcon; Font = new Font("Segoe UI", 9.75f); BackColor = Color.White; AutoScaleMode = AutoScaleMode.None; Size = new Size(Ui.Px(860), Ui.Px(480)); MinimumSize = new Size(Ui.Px(680), Ui.Px(340)); StartPosition = FormStartPosition.CenterScreen;
    var top = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, ColumnCount = 2, Padding = new Padding(Ui.Px(14), Ui.Px(12), Ui.Px(14), Ui.Px(8)) }; top.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); top.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
    who = new Label { AutoSize = true, Font = new Font(Font, FontStyle.Bold), Anchor = AnchorStyles.Left }; log = Dlg.Btn("", Login); top.Controls.Add(who); top.Controls.Add(log);
    var note = new Label { AutoSize = true, MaximumSize = new Size(Ui.Px(790), 0), ForeColor = Color.FromArgb(82, 96, 126), Margin = new Padding(Ui.Px(3), Ui.Px(6), 0, 0), Text = "File mới và file vừa sửa tự lên kho sau vài giây. Xoá file trên máy không xoá bản đã lưu trên web." }; top.Controls.Add(note); top.SetColumnSpan(note, 2);
    list = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, HideSelection = false, BorderStyle = BorderStyle.None, MultiSelect = false, ShowItemToolTips = true };
    list.Columns.Add("Thư mục trên máy", Ui.Px(300)); list.Columns.Add("Nơi lưu trên web", Ui.Px(240)); list.Columns.Add("Tình trạng", Ui.Px(290)); list.DoubleClick += (s, e) => With(Problems);
    typeof(Control).GetProperty("DoubleBuffered", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).SetValue(list, true, null); // khỏi nháy khi cập nhật
    now = new Label { Dock = DockStyle.Bottom, AutoSize = false, Height = Ui.Px(26), Padding = new Padding(Ui.Px(16), Ui.Px(4), 0, 0), ForeColor = Color.FromArgb(82, 96, 126), AutoEllipsis = true };
    var bar = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true, Padding = new Padding(Ui.Px(8), Ui.Px(6), Ui.Px(8), Ui.Px(12)) }; pause = Dlg.Btn("", () => { Backup.Paused = !Backup.Paused; Draw(); });
    foreach (var b in new[] { add = Dlg.Btn("Thêm thư mục", Add, true), Dlg.Btn("Sao lưu ngay", () => { Backup.Paused = false; Backup.Now(); Draw(); }), pause, Dlg.Btn("File chưa gửi được", () => With(Problems)), Dlg.Btn("Mở trên web", () => With(w => Tray.Open(w.F.Server + "/b/" + w.F.Bucket + "?p=" + Uri.EscapeDataString(w.F.Prefix)))), Dlg.Btn("Bỏ thư mục", () => With(Remove)) }) bar.Controls.Add(b);
    Controls.Add(list); Controls.Add(top); Controls.Add(now); Controls.Add(bar); tick.Tick += (s, e) => Draw(); tick.Start(); FormClosed += (s, e) => tick.Dispose(); Draw();
  }
  protected override void OnResize(EventArgs e) { base.OnResize(e); if (list != null) { int w = list.ClientSize.Width - list.Columns[1].Width - Ui.Px(290); if (w > Ui.Px(150)) { list.Columns[0].Width = w; list.Columns[2].Width = Ui.Px(286); } } }
  void Draw() {
    var c = Config.Now; bool on = c.Session != ""; who.Text = on ? c.Email : "Đăng nhập để bắt đầu sao lưu"; log.Text = on ? "Đăng xuất" : "Đăng nhập"; pause.Text = Backup.Paused ? "Chạy tiếp" : "Tạm dừng"; add.Enabled = on;
    var all = Backup.All(); if (list.Items.Count != all.Count || all.Where((w, i) => list.Items[i].Tag != w).Any()) { list.Items.Clear(); foreach (var w in all) list.Items.Add(new ListViewItem(new[] { w.F.Path, w.F.Bucket + "/" + w.F.Prefix.TrimEnd('/'), "" }) { Tag = w, ToolTipText = w.F.Path }); if (list.Items.Count > 0) list.Items[0].Selected = true; }
    for (int i = 0; i < all.Count; i++) { var s = Backup.State(all[i]); if (list.Items[i].SubItems[2].Text != s) list.Items[i].SubItems[2].Text = s; }
    var f = Backup.Current; int cloud = all.Sum(w => w.Cloud);
    now.Text = all.Count == 0 ? "Chưa có thư mục nào. Bấm Thêm thư mục để chọn." : f != null ? "Đang gửi " + f + (Backup.Percent > 0 && Backup.Percent < 100 ? ", " + Backup.Percent + "%" : "") : cloud > 0 ? "Bỏ qua " + cloud + " file chỉ nằm trên OneDrive, chưa tải về máy này." : "";
  }
  void With(Action<Backup.Watch> a) { if (list.SelectedItems.Count == 0) { Ui.Error("Hãy chọn một thư mục trong danh sách trước."); return; } a((Backup.Watch)list.SelectedItems[0].Tag); }
  void Login() {
    var c = Config.Now; if (c.Session != "") { if (!Ui.Ask("Đăng xuất? Sao lưu sẽ dừng cho tới khi bạn đăng nhập lại.")) return; try { Api.Call("POST", "/logout"); } catch { } c.SetSession(null); c.Save(); Draw(); return; }
    using (var f = new LoginForm(" để sao lưu vào kho của bạn.")) f.ShowDialog(this); if (c.Session != "") Backup.Now(); Draw();
  }
  void Add() { using (var f = new BackupAdd()) if (f.ShowDialog(this) == DialogResult.OK) Backup.Now(); Draw(); }
  void Remove(Backup.Watch w) { if (Ui.Ask("Ngừng sao lưu " + w.F.Path + "?\n\nFile trên máy và file đã lên web đều được giữ nguyên.")) { Backup.Remove(w); Draw(); } }
  void Problems(Backup.Watch w) {
    var l = Backup.Problems(w); if (l.Count == 0) { MessageBox.Show(this, "Không có file nào bị lỗi.", "FixNhanh Chụp"); return; }
    using (var f = new Form { Text = "File chưa gửi được", Icon = Ui.AppIcon, Font = Font, Size = new Size(Ui.Px(720), Ui.Px(380)), StartPosition = FormStartPosition.CenterParent, AutoScaleMode = AutoScaleMode.None, BackColor = Color.White, MinimizeBox = false }) {
      var v = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, BorderStyle = BorderStyle.None, ShowItemToolTips = true }; v.Columns.Add("File", Ui.Px(340)); v.Columns.Add("Lý do", Ui.Px(350)); foreach (var k in l.Take(1000)) v.Items.Add(new ListViewItem(new[] { k.Key, k.Value }) { ToolTipText = k.Key + "\n" + k.Value });
      f.Controls.Add(v); f.ShowDialog(this);
    }
  }
}
/** Chọn thư mục và nơi lưu. */
class BackupAdd : Dlg {
  readonly TextBox path, name; readonly ComboBox bucket; readonly CheckBox old, auto; readonly Label info; readonly Button ok; readonly List<string> names = new List<string>(); int round; double free = -1;
  const string New = "Tạo kho mới cho máy này";
  public BackupAdd(string start = "") : base("Thêm thư mục sao lưu") {
    Title("Thư mục cần sao lưu");
    var fp = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = Padding.Empty }; path = new TextBox { ReadOnly = true, BackColor = Color.White, Width = Ui.Px(270), AccessibleName = "Thư mục trên máy" }; fp.Controls.Add(path); fp.Controls.Add(Btn("Chọn", Choose)); Row("Trên máy", fp); info = Note("Gồm cả thư mục con. Bỏ qua file ẩn và file tạm.");
    Title("Nơi lưu trên web"); bucket = Row("Kho", Combo(new[] { New }, 0)); bucket.Name = "kho"; name = Row("Tên thư mục", new TextBox { MaxLength = 200 }); Note("Kho mới giữ lại bản cũ của file bị sửa trong 30 ngày. Bản cũ cũng tính vào dung lượng.");
    old = Row(null, new CheckBox { Text = "Gửi cả file đang có trong thư mục", Checked = true, AutoSize = true }); auto = Row(null, new CheckBox { Text = "Tự chạy khi mở máy", Checked = true, AutoSize = true, Visible = Setup.Installed && !Setup.AutoStart });
    ok = Btn("Bắt đầu sao lưu", Go, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok; if (start != "") Use(start);
    Shown += async (s, e) => { try {
      var me = await Task.Run(() => Api.Call("GET", "/me")); var u = (Dictionary<string, object>)me["usage"]; free = Convert.ToDouble(((Dictionary<string, object>)me["plan"])["quota_bytes"]) - Convert.ToDouble(u["bytes"]) - Convert.ToDouble(u["pending"]);
      var l = await Task.Run(() => Api.List("/buckets")); if (IsDisposed) return; foreach (Dictionary<string, object> b in l) { names.Add((string)b["name"]); bucket.Items.Add((string)b["name"]); }
      var used = Backup.All().Where(Mine).Select(w => w.F.Bucket).LastOrDefault() ?? names.FirstOrDefault(n => n.StartsWith("sao-luu-" + Slug(Environment.MachineName) + "-")); if (used != null && names.Contains(used)) bucket.SelectedItem = used; if (path.Text != "") Measure();
    } catch (Exception x) { if (!IsDisposed) { info.Text = x.Message; info.ForeColor = Color.FromArgb(178, 34, 52); } } };
  }
  static bool Mine(Backup.Watch w) { return Backup.Mine(w.F); }
  void Choose() { using (var d = new FolderBrowserDialog { Description = "Chọn thư mục cần tự sao lưu", SelectedPath = path.Text, ShowNewFolderButton = false }) if (d.ShowDialog(this) == DialogResult.OK) Use(d.SelectedPath); }
  void Use(string p) {
    var why = Backup.Refuse(p); if (why != null) { Ui.Error(why); return; }
    path.Text = p; var n = Path.GetFileName(p.TrimEnd('\\')); name.Text = Environment.MachineName + "/" + (n == "" ? "O-" + p[0] : n); Measure();
  }
  /** Đếm trước để khách biết có đủ chỗ không. */
  async void Measure() {
    int mine = ++round; var p = path.Text; info.ForeColor = Color.FromArgb(82, 96, 126); info.Text = "Đang đếm file...";
    var r = await Task.Run(() => Backup.Count(p, () => mine != round || IsDisposed)); if (mine != round || IsDisposed) return;
    bool full = free >= 0 && r.Value > free; info.Text = r.Key.ToString("N0") + " file, " + Size(r.Value) + (free < 0 ? "." : ". Kho còn trống " + Size(free) + (full ? ", không đủ cho tất cả." : ".")); if (full) info.ForeColor = Color.FromArgb(178, 34, 52);
  }
  static new string Size(double n) { var u = new[] { "B", "KB", "MB", "GB", "TB" }; int i = 0; n = Math.Max(0, n); while (n >= 1024 && i < 4) { n /= 1024; i++; } return n.ToString(i == 0 ? "0" : "0.#") + " " + u[i]; }
  public static string Slug(string s) { var b = new StringBuilder(); foreach (var ch in s.Normalize(NormalizationForm.FormD).ToLowerInvariant()) if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')) b.Append(ch); else if (ch == '-' || ch == ' ' || ch == '_') b.Append('-'); var t = b.ToString().Trim('-'); return t == "" ? "may" : t.Substring(0, Math.Min(20, t.Length)).Trim('-'); }
  bool busy; protected override void OnFormClosing(FormClosingEventArgs e) { if (busy && e.CloseReason == CloseReason.UserClosing) e.Cancel = true; base.OnFormClosing(e); } // đang tạo kho thì chờ xong mới đóng
  async void Go() {
    if (busy) return;
    if (path.Text == "") { Choose(); return; }
    var dest = string.Join("/", name.Text.Replace('\\', '/').Split('/').Select(x => x.Trim()).Where(x => x != "")); if (dest == "" || dest.Split('/').Any(x => x == "." || x == "..")) { Ui.Error("Nhập tên thư mục trên web."); return; }
    var why = Backup.Refuse(path.Text); if (why != null) { Ui.Error(why); return; }
    var f = new BackupFolder { Path = path.Text, Prefix = dest + "/" }; var pick = bucket.SelectedIndex == 0 ? null : (string)bucket.SelectedItem; bool all = old.Checked; busy = true; ok.Enabled = false; ok.Text = "Đang chuẩn bị...";
    try {
      if (pick == null) { pick = "sao-luu-" + Slug(Environment.MachineName) + "-" + Guid.NewGuid().ToString("N").Substring(0, 5); await Task.Run(() => { Api.Call("POST", "/buckets", new { name = pick, versioning = true }); Api.Call("PATCH", "/buckets/" + pick, new { noncurrentDays = 30 }); }); }
      f.Bucket = pick; var d = await Task.Run(() => Api.Call("GET", "/buckets/" + pick + "/objects?prefix=" + Uri.EscapeDataString(f.Prefix)));
      if (((ICollection)d["files"]).Count + ((ICollection)d["folders"]).Count > 0) { f.Verify = true; if (!Ui.Ask("Trên web đã có thư mục \"" + dest + "\".\n\nNếu đó là bản sao lưu cũ của chính thư mục này, bấm Yes: file giống nhau không gửi lại, file khác sẽ bị thay bằng bản trên máy.\nBấm No để đặt tên khác.")) { name.Focus(); return; } }
      await Task.Run(() => Backup.Add(f, all)); if (auto.Visible && auto.Checked) Setup.AutoStart = true; busy = false; DialogResult = DialogResult.OK;
    } catch (Exception e) { Ui.Error("Chưa thêm được: " + e.Message); } finally { busy = false; if (!IsDisposed && !Disposing) { ok.Enabled = true; ok.Text = "Bắt đầu sao lưu"; } }
  }
}
}
