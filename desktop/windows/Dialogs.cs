using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
class KeyBox : TextBox {
  public KeyBox(string v) { Text = v; ReadOnly = true; BackColor = Color.White; ShortcutsEnabled = false; }
  public Action Checked; public bool Taken;
  /** Thử đăng ký ngay để báo phím đang bị app khác giữ. */
  protected override void OnTextChanged(EventArgs e) {
    base.OnTextChanged(e); uint m, v; Taken = false; if (Text != "" && IsHandleCreated) { if (!Hot.Parse(Text, out m, out v) || !Native.RegisterHotKey(Handle, 99, m, v)) Taken = true; else Native.UnregisterHotKey(Handle, 99); }
    BackColor = Taken ? Color.FromArgb(255, 226, 226) : Color.White; if (Checked != null) Checked();
  }
  protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); if (!Taken) BackColor = Color.FromArgb(226, 237, 255); }
  protected override void OnLostFocus(EventArgs e) { base.OnLostFocus(e); if (!Taken) BackColor = Color.White; }
  void Take(Keys k) { if (k == Keys.Back || k == Keys.Delete) { Text = ""; return; } var s = Hot.Text(k); if (s != null) Text = s; }
  protected override bool ProcessCmdKey(ref Message m, Keys k) { if (k == Keys.Tab || k == (Keys.Tab | Keys.Shift) || k == Keys.Escape) return base.ProcessCmdKey(ref m, k); Take(k); return true; }
  protected override void OnKeyUp(KeyEventArgs e) { if (e.KeyCode == Keys.PrintScreen) Take(e.KeyData); } // PrintScreen chỉ báo khi thả phím
}
class SettingsForm : Dlg {
  static readonly int[] Whats = { 3, 0, 1, 2 };
  static readonly int[] Hrs = { 1, 24, 72, 168, 720 };
  readonly TextBox server, folder; readonly ComboBox after, format, hours; readonly CheckBox save, copy, cursor, auto; readonly KeyBox[] keys; readonly Label who, keyNote; readonly Button log;
  public SettingsForm() : base("Cài đặt FixNhanh Chụp") {
    var c = Config.Now;
    Title("Khi chụp xong"); after = Row("Làm gì", Combo(new[] { "Hiện nút ngay tại vùng chọn", "Mở cửa sổ sửa ảnh", "Chỉ sao chép ảnh", "Gửi lên web và chép link" }, Array.IndexOf(Whats, c.After))); copy = Row(null, new CheckBox { Text = "Luôn sao chép ảnh vừa chụp", Checked = c.AutoCopy, AutoSize = true }); save = Row(null, new CheckBox { Text = "Tự lưu ảnh vào thư mục", Checked = c.AutoSave, AutoSize = true });
    var fp = new FlowLayoutPanel { AutoSize = true, WrapContents = false }; folder = new TextBox { Text = c.Folder, Width = Ui.Px(230), AccessibleName = "Thư mục lưu ảnh" }; fp.Controls.Add(folder); fp.Controls.Add(Btn("Chọn", () => { using (var d = new FolderBrowserDialog { SelectedPath = folder.Text }) if (d.ShowDialog(this) == DialogResult.OK) folder.Text = d.SelectedPath; })); Row("Thư mục", fp);
    format = Row("Định dạng", Combo(new[] { "PNG, rõ nét nhất", "JPG, nhẹ hơn" }, c.Format == "jpg" ? 1 : 0)); cursor = Row(null, new CheckBox { Text = "Chụp cả con trỏ chuột", Checked = c.Cursor, AutoSize = true });
    Title("Phím tắt"); keyNote = Note(KeyHelp);
    keys = new[] { Row("Chụp một vùng", new KeyBox(c.KeyRegion)), Row("Toàn màn hình", new KeyBox(c.KeyFull)), Row("Cửa sổ đang mở", new KeyBox(c.KeyWindow)), Row("Cuộn trang dài", new KeyBox(c.KeyScroll)), Row("Chụp rồi lấy link", new KeyBox(c.KeyLink)), Row("Lấy mã màu", new KeyBox(c.KeyColor)) };
    foreach (var k in keys) k.Checked = CheckKeys;
    Title("Gửi lấy link"); server = Row("Địa chỉ web", new TextBox { Text = c.Server }); hours = Row("Giữ link trong", Combo(new[] { "1 giờ", "1 ngày", "3 ngày", "7 ngày", "30 ngày" }, Array.IndexOf(Hrs, c.Hours)));
    var lp = new FlowLayoutPanel { AutoSize = true, WrapContents = false }; who = new Label { AutoSize = true, Margin = new Padding(0, Ui.Px(8), 0, 0) }; log = Btn("", Login); lp.Controls.Add(who); lp.Controls.Add(log); Row("Tài khoản", lp); ShowWho();
    auto = Row(null, new CheckBox { Text = "Tự chạy khi mở máy", Checked = Setup.AutoStart, AutoSize = true, Enabled = Setup.Installed });
    var ok = Btn("Lưu", Save, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Đóng", Close)); Foot.Controls.Add(Btn("Về phím mặc định", () => { var d = new Config(); var v = new[] { d.KeyRegion, d.KeyFull, d.KeyWindow, d.KeyScroll, d.KeyLink, d.KeyColor }; for (int i = 0; i < 6; i++) keys[i].Text = v[i]; })); AcceptButton = ok;
    Tray.Pause(); FormClosed += (s, e) => Tray.Rebind(); // tạm nhả phím tắt để ô nhập bắt được
  }
  const string KeyHelp = "Bấm vào ô rồi nhấn phím mới, ví dụ F1 hoặc Ctrl+Alt+X. Nhấn Delete để bỏ phím.";
  void CheckKeys() {
    var bad = keys.Where(k => k.Taken).Select(k => k.Text).ToList(); var twice = keys.Select(k => k.Text).Where(t => t != "").GroupBy(t => t).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
    keyNote.Text = bad.Count > 0 ? "App khác đang dùng " + string.Join(", ", bad) + ". Hãy chọn phím khác." : twice.Count > 0 ? twice[0] + " đang được đặt cho hai chức năng." : KeyHelp; keyNote.ForeColor = bad.Count + twice.Count > 0 ? Color.FromArgb(178, 34, 52) : Color.FromArgb(82, 96, 126);
  }
  public void FocusKeys() { keys[0].Focus(); }
  void ShowWho() { var c = Config.Now; bool on = c.GetSession() != null; who.Text = on ? c.Email : "Chưa đăng nhập, vẫn gửi được"; log.Text = on ? "Đăng xuất" : "Đăng nhập"; }
  void Login() {
    var c = Config.Now; var u = Config.CleanUrl(server.Text); if (string.IsNullOrEmpty(u)) { Ui.Error("Địa chỉ web không hợp lệ."); return; }
    if (c.GetSession() != null) { try { Api.Call("POST", "/logout"); } catch { } c.SetSession(null); c.Email = ""; c.Save(); ShowWho(); return; }
    if (u != c.Server) { c.Server = u; c.Save(); }
    using (var f = new LoginForm()) f.ShowDialog(this); ShowWho();
  }
  void Save() {
    var c = Config.Now; var u = Config.CleanUrl(server.Text); if (string.IsNullOrEmpty(u)) { Ui.Error("Địa chỉ web không hợp lệ. Ví dụ: https://cloud.fixcham.cloud"); return; }
    var used = keys.Select(k => k.Text).Where(t => t != "").ToList(); if (used.Distinct().Count() != used.Count) { Ui.Error("Có hai chức năng dùng chung một phím tắt."); return; }
    try { Directory.CreateDirectory(folder.Text); } catch (Exception e) { Ui.Error("Không dùng được thư mục này: " + e.Message); return; }
    if (u != c.Server) { c.SetSession(null); c.Email = ""; } // phiên của web cũ không được gửi sang web mới
    c.Server = u; c.Folder = folder.Text; c.After = Whats[after.SelectedIndex]; c.AutoCopy = copy.Checked; c.AutoSave = save.Checked; c.Format = format.SelectedIndex == 1 ? "jpg" : "png"; c.Cursor = cursor.Checked; c.Hours = Hrs[hours.SelectedIndex];
    c.KeyRegion = keys[0].Text; c.KeyFull = keys[1].Text; c.KeyWindow = keys[2].Text; c.KeyScroll = keys[3].Text; c.KeyLink = keys[4].Text; c.KeyColor = keys[5].Text; c.Save();
    if (Setup.Installed) Setup.AutoStart = auto.Checked;
    var bad = Tray.Rebind(); if (bad != "") { Tray.Pause(); Ui.Error("Đã lưu, nhưng phím này đang bị app khác dùng: " + bad + (bad.Contains("PrintScreen") ? "\n\nTrên Windows 11: Cài đặt > Trợ năng > Bàn phím, tắt \"Dùng phím Print screen để mở chụp màn hình\"." : "")); return; }
    Close();
  }
}
class LinksForm : Form {
  readonly ListView list;
  public LinksForm() {
    Text = "Link đã gửi"; Icon = Ui.AppIcon; Font = new Font("Segoe UI", 9.75f); BackColor = Color.White; AutoScaleMode = AutoScaleMode.None; Size = new Size(Ui.Px(820), Ui.Px(480)); MinimumSize = new Size(Ui.Px(560), Ui.Px(300)); StartPosition = FormStartPosition.CenterScreen;
    list = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, HideSelection = false, BorderStyle = BorderStyle.None };
    list.Columns.Add("Tên", Ui.Px(230)); list.Columns.Add("Gửi lúc", Ui.Px(130)); list.Columns.Add("Hết hạn", Ui.Px(130)); list.Columns.Add("Link", Ui.Px(290)); list.DoubleClick += (s, e) => With(k => Tray.Open(k.Url));
    var bar = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true, Padding = new Padding(Ui.Px(10)) };
    bar.Controls.Add(Dlg.Btn("Sao chép link", () => With(k => Clipboard.SetText(k.Url)), true)); bar.Controls.Add(Dlg.Btn("Mở", () => With(k => Tray.Open(k.Url)))); bar.Controls.Add(Dlg.Btn("Xoá khỏi web", Remove)); Controls.Add(list); Controls.Add(bar); Fill();
  }
  void Fill() { list.Items.Clear(); foreach (var k in Config.Links()) { var old = k.Expires.ToLocalTime() < DateTime.Now; var i = new ListViewItem(new[] { k.Name, k.At.ToLocalTime().ToString("HH:mm dd/MM/yyyy"), old ? "Đã hết hạn" : k.Expires.ToLocalTime().ToString("HH:mm dd/MM/yyyy"), k.Url }) { Tag = k }; if (old) i.ForeColor = Color.Gray; list.Items.Add(i); } }
  void With(Action<Link> a) { if (list.SelectedItems.Count == 0) { Ui.Error("Hãy chọn một dòng trước."); return; } try { a((Link)list.SelectedItems[0].Tag); } catch (Exception e) { Ui.Error(e.Message); } }
  void Remove() {
    With(k => {
      if (k.Expires.ToLocalTime() > DateTime.Now) {
        if (!Ui.Ask("Xoá " + k.Name + " khỏi web? Người nhận sẽ không mở được link nữa. Ảnh trên máy vẫn còn.")) return;
        if (!k.Url.StartsWith(Config.Now.Server + "/", StringComparison.OrdinalIgnoreCase)) throw new Exception("Link này thuộc trang web khác. Hãy đổi lại địa chỉ web trong Cài đặt rồi xoá.");
        Api.Call("DELETE", "/public/drops/" + k.Token, new { manage = k.Manage });
      }
      var l = Config.Links(); l.RemoveAll(x => x.Token == k.Token); Config.SaveLinks(l); Fill();
    });
  }
}
}
