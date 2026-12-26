using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Hộp đăng nhập: chỉ hỏi email và mật khẩu; mã 2 bước hiện ra khi cần. Địa chỉ web được ẩn, người quản trị bấm F8 để đổi. */
class KhoLoginForm : Form {
  readonly TableLayoutPanel grid; readonly TextBox mail, pass, code, site; readonly Pill go; readonly Label err; readonly Control[] codeRow, siteRow, mailRow, passRow; readonly TextBox url, akey, skey, room, zone; readonly Control[] urlRow, akeyRow, skeyRow, roomRow, zoneRow; readonly Pill[] tabs; readonly Label roomNote; bool s3; FlowLayoutPanel links;
  readonly ComboBox seats; readonly Control[] seatRow; readonly CheckBox keep; readonly Func<Task<bool>> before; LinkLabel forget;
  public KhoLoginForm(string why, bool byKey = false, Func<Task<bool>> before = null) {
    this.before = before;
    Text = "Đăng nhập"; Icon = Ui.AppIcon; Font = new Font("Segoe UI", 9.75f); BackColor = Color.White; ForeColor = Skin.Ink; AutoScaleMode = AutoScaleMode.None; StartPosition = FormStartPosition.CenterParent; FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = MinimizeBox = false; ShowInTaskbar = false;
    int w = Ui.Px(340); grid = new TableLayoutPanel { ColumnCount = 1, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(Ui.Px(36), Ui.Px(28), Ui.Px(36), Ui.Px(24)) };
    grid.Controls.Add(new Logo(52)); grid.Controls.Add(new Label { Text = "Đăng nhập", AutoSize = true, Anchor = AnchorStyles.None, Font = new Font(Font.FontFamily, 16f, FontStyle.Bold), Margin = new Padding(0, Ui.Px(12), 0, 0) });
    grid.Controls.Add(new Label { Text = why, AutoSize = true, MaximumSize = new Size(w, 0), Anchor = AnchorStyles.None, TextAlign = ContentAlignment.MiddleCenter, ForeColor = Skin.Mute, Margin = new Padding(0, Ui.Px(4), 0, Ui.Px(14)) });
    Func<string, TextBox, Control[]> row = (label, box) => { box.AccessibleName = label; box.Width = w; box.Margin = new Padding(0, 0, 0, Ui.Px(12)); var l = new Label { Text = label, AutoSize = true, Margin = new Padding(0, 0, 0, Ui.Px(5)), Font = new Font("Segoe UI Semibold", 9.5f) }; var f = new Field(box) { Height = Ui.Px(38) }; grid.Controls.Add(l); grid.Controls.Add(f); return new Control[] { l, f }; };
    var bar = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Anchor = AnchorStyles.None, Margin = new Padding(0, 0, 0, Ui.Px(14)) }; tabs = new[] { "Tài khoản", "Khoá S3" }.Select((t, i) => { var p = (Pill)Dlg.Btn(t, () => Turn(i == 1)); p.AutoSize = false; p.Size = new Size((w - Ui.Px(6)) / 2, Ui.Px(34)); p.Margin = new Padding(i * Ui.Px(6), 0, 0, 0); p.TabStop = false; bar.Controls.Add(p); return p; }).ToArray(); if (before == null) grid.Controls.Add(bar); // đang mở một kho thì hộp này chỉ để thêm khoá
    seats = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = w, AccessibleName = "Khoá đã lưu", Margin = new Padding(0, 0, 0, Ui.Px(12)) }; seats.Items.Add("Nhập khoá mới"); foreach (var x in Config.Now.S3Saved) seats.Items.Add(S3.Call(x)); Skin.Dress(seats); seatRow = new Control[] { new Label { Text = "Khoá đã lưu", AutoSize = true, Margin = new Padding(0, 0, 0, Ui.Px(5)), Font = new Font("Segoe UI Semibold", 9.5f) }, seats }; grid.Controls.AddRange(seatRow);
    site = new TextBox { Text = Config.Now.Server }; siteRow = row("Địa chỉ web", site); mail = new TextBox { Text = Config.Now.Email }; mailRow = row("Email", mail); pass = new TextBox { UseSystemPasswordChar = true }; passRow = row("Mật khẩu", pass); var pf = (Field)passRow[1]; code = new TextBox { MaxLength = 20 }; codeRow = row("Mã 2 bước", code);
    var c0 = Config.Now; url = new TextBox { Text = c0.S3Url }; urlRow = row("Địa chỉ S3", url); akey = new TextBox { Text = c0.S3Key }; akeyRow = row("Access key", akey); skey = new TextBox { UseSystemPasswordChar = true }; skeyRow = row("Secret key", skey); room = new TextBox { Text = c0.S3Bucket, MaxLength = 255 }; roomRow = row("Tên kho (không bắt buộc)", room); zone = new TextBox { Text = c0.S3Region, MaxLength = 40 }; zoneRow = row("Vùng", zone);
    roomNote = new Label { Text = "Để trống tên kho để thấy mọi kho mà khoá này mở được.", AutoSize = true, MaximumSize = new Size(w, 0), ForeColor = Skin.Mute, Margin = new Padding(0, 0, 0, Ui.Px(10)) }; grid.Controls.Add(roomNote);
    keep = new CheckBox { Text = "Nhớ khoá này trên máy", AccessibleName = "Nhớ khoá này trên máy", AutoSize = true, Margin = new Padding(Ui.Px(2), 0, 0, Ui.Px(10)) }; grid.Controls.Add(keep);
    forget = new LinkLabel { Text = "Quên khoá này", AutoSize = true, LinkColor = Ui.Brand, ActiveLinkColor = Ui.Brand, LinkBehavior = LinkBehavior.HoverUnderline, Margin = new Padding(0, 0, 0, Ui.Px(10)), Visible = false }; grid.Controls.Add(forget);
    seats.SelectedIndexChanged += (s, e) => Pick(); forget.LinkClicked += (s, e) => { int i = seats.SelectedIndex; if (i < 1) return; Config.Now.S3Saved.RemoveAt(i - 1); Config.Now.Save(); seats.SelectedIndex = 0; seats.Items.RemoveAt(i); Turn(true); };
    // Nút con mắt để xem lại mật khẩu vừa gõ
    var eye = new Pill { Icon = "\uE7B3", Text = Skin.Icons ? "" : "Hiện", FlatStyle = FlatStyle.Flat, BackColor = Color.White, ForeColor = Skin.Mute, Size = new Size(Ui.Px(Skin.Icons ? 32 : 52), Ui.Px(30)), AccessibleName = "Hiện mật khẩu", Cursor = Cursors.Hand, TabStop = false }; eye.FlatAppearance.BorderSize = 0; pf.Tail = eye.Width - Ui.Px(4); pf.Controls.Add(eye); eye.Location = new Point(pf.Width - eye.Width - Ui.Px(4), (pf.Height - eye.Height) / 2);
    var tip = new ToolTip(); tip.SetToolTip(eye, "Hiện mật khẩu"); eye.Click += (s, e) => { pass.UseSystemPasswordChar = !pass.UseSystemPasswordChar; bool on = !pass.UseSystemPasswordChar; eye.Icon = on ? "\uED1A" : "\uE7B3"; eye.AccessibleName = on ? "Ẩn mật khẩu" : "Hiện mật khẩu"; tip.SetToolTip(eye, eye.AccessibleName); eye.Invalidate(); pass.Focus(); pass.SelectionStart = pass.TextLength; }; Disposed += (s, e) => tip.Dispose();
    err = new Label { AutoSize = true, MaximumSize = new Size(w, 0), ForeColor = Color.FromArgb(178, 34, 52), Margin = new Padding(0, 0, 0, Ui.Px(10)), Visible = false, UseMnemonic = false }; grid.Controls.Add(err);
    go = (Pill)Dlg.Btn("Đăng nhập", Go, true); go.AutoSize = false; go.Size = new Size(w, Ui.Px(42)); go.Margin = new Padding(0, Ui.Px(4), 0, Ui.Px(16)); go.Font = new Font("Segoe UI Semibold", 10.5f); grid.Controls.Add(go); AcceptButton = go;
    var pair = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Anchor = AnchorStyles.None, Margin = Padding.Empty }; Func<Control, string, Action, LinkLabel> link = (into, t, a) => { var l = new LinkLabel { Text = t, AutoSize = true, Anchor = AnchorStyles.None, LinkColor = Ui.Brand, ActiveLinkColor = Ui.Brand, LinkBehavior = LinkBehavior.HoverUnderline, Margin = new Padding(0, 0, 0, Ui.Px(8)), UseMnemonic = false }; l.LinkClicked += (s, e) => a(); into.Controls.Add(l); return l; };
    links = pair; grid.Controls.Add(pair); var lost = link(pair, "Quên mật khẩu?", () => Web("/forgot")); var make = link(pair, "Tạo tài khoản", () => Web("/register")); lost.Margin = make.Margin = new Padding(Ui.Px(10), 0, Ui.Px(10), Ui.Px(8)); Uri u; bool known = Uri.TryCreate(Config.Now.Server, UriKind.Absolute, out u); Show1(codeRow, false); Show1(siteRow, !known); Show1(zoneRow, zone.Text != ""); Turn(byKey || c0.S3Last || before != null); { int i = c0.S3Saved.FindIndex(x => x.Url == c0.S3Url && x.Key == c0.S3Key && x.Bucket == c0.S3Bucket); if (before != null) { url.Text = c0.S3Url; akey.Text = room.Text = zone.Text = ""; Show1(zoneRow, false); i = -1; } seats.SelectedIndex = i + 1; } for (int i = 0; i < grid.Controls.Count; i++) grid.SetCellPosition(grid.Controls[i], new TableLayoutPanelCellPosition(0, i)); Controls.Add(grid); Fit(); Shown += async (s, e) => { Fit(); First();
      // Trang chưa bật gửi thư hoặc đang đóng đăng ký thì không mời bấm vào
      try { var c = await Task.Run(() => Api.Call("GET", "/config")); if (IsDisposed) return; lost.Visible = !false.Equals(c["mail"]); make.Visible = !false.Equals(c["registration"]); if (url.Text == "" && !url.Focused) url.Text = c["s3Url"] as string ?? ""; Fit(); } catch (Exception) { } };
  }
  void Pick() {
    int i = seats.SelectedIndex; forget.Visible = s3 && i > 0; if (i > 0) { var x = Config.Now.S3Saved[i - 1]; url.Text = x.Url; akey.Text = x.Key; skey.Text = Config.Unseal(x.Secret) ?? ""; room.Text = x.Bucket; zone.Text = x.Region; keep.Checked = true; } else if (Visible) { akey.Text = skey.Text = room.Text = zone.Text = ""; keep.Checked = false; }
    if (s3) Show1(zoneRow, zone.Text != ""); if (Visible) { Fit(); if (i < 1) First(); else go.Focus(); }
  }
  void First() { (s3 ? url.Text == "" ? url : akey.Text == "" ? akey : skey : site.Visible ? site : mail.Text == "" ? mail : pass).Focus(); }
  /** Đổi giữa đăng nhập bằng tài khoản web và bằng khoá S3. */
  void Turn(bool on) {
    s3 = on; err.Text = ""; err.Visible = false; foreach (var l in new[] { mailRow, passRow }) Show1(l, !on); if (on) { Show1(codeRow, false); Show1(siteRow, false); } foreach (var l in new[] { urlRow, akeyRow, skeyRow, roomRow }) Show1(l, on); Show1(zoneRow, on && zone.Text != ""); roomNote.Visible = keep.Visible = on; links.Visible = !on; Show1(seatRow, on && seats.Items.Count > 1); forget.Visible = on && seats.SelectedIndex > 0;
    for (int i = 0; i < 2; i++) { bool me = (i == 1) == on; tabs[i].BackColor = me ? Ui.Brand : Skin.Tint; tabs[i].ForeColor = me ? Color.White : Skin.Ink; tabs[i].Invalidate(); } Fit(); if (Visible) First();
  }
  async void Keys1() {
    foreach (var x in new[] { new { B = url, T = "Nhập địa chỉ S3." }, new { B = akey, T = "Nhập Access key." }, new { B = skey, T = "Nhập Secret key." } }) if (x.B.Text.Trim() == "") { Say(x.T); x.B.Focus(); return; }
    Busy(true); var bad = await S3.Enter(url.Text, akey.Text, skey.Text, room.Text, zone.Visible ? zone.Text : "", keep.Checked, before); if (IsDisposed) return; if (bad.Key == null) { DialogResult = DialogResult.OK; return; }
    Busy(false); if (bad.Value == "region") Show1(zoneRow, true); Say(bad.Key); (bad.Value == "region" ? zone : bad.Value == "bucket" ? room : skey).Focus();
  }
  void Busy(bool on) { go.Enabled = !on; foreach (var t in tabs) t.Enabled = !on; go.Text = on ? "Đang đăng nhập..." : "Đăng nhập"; if (on) Say(""); }
  static void Show1(Control[] l, bool on) { foreach (var c in l) c.Visible = on; }
  /** Hộp cao vừa nội dung; màn hình thấp thì cho cuộn. */
  void Fit() { var z = grid.GetPreferredSize(Size.Empty); grid.Size = z; int most = Screen.FromControl(this).WorkingArea.Height - (Height - ClientSize.Height); AutoScroll = z.Height > most; int old = Height; ClientSize = new Size(z.Width + (AutoScroll ? SystemInformation.VerticalScrollBarWidth : 0), Math.Min(z.Height, most)); if (Visible) { var a = Screen.FromControl(this).WorkingArea; Top = Math.Max(a.Top, Math.Min(a.Bottom - Height, Top - (Height - old) / 2)); } }
  void Web(string path) { var s = Config.CleanUrl(site.Text); if (string.IsNullOrEmpty(s)) Say("Địa chỉ web không hợp lệ."); else Ui.Open(s + path); }
  void Say(string t) { err.Text = t; err.Visible = t != ""; Fit(); }
  protected override bool ProcessCmdKey(ref Message m, Keys k) { if (k == Keys.Escape) { Close(); return true; } if (k == Keys.F8 && !s3) { Show1(siteRow, true); Fit(); site.Focus(); site.SelectAll(); return true; } return base.ProcessCmdKey(ref m, k); }
  async void Go() {
    if (s3) { Keys1(); return; }
    if (mail.Text.Trim() == "") { Say("Nhập email của bạn."); mail.Focus(); return; } if (pass.Text == "") { Say("Nhập mật khẩu."); pass.Focus(); return; }
    Busy(true); var bad = await LoginForm.Enter(site.Text, mail.Text, pass.Text, code.Text); if (IsDisposed) return; if (bad == null) { Config.Now.S3Last = false; Config.Now.Save(); DialogResult = DialogResult.OK; return; }
    Busy(false); if (bad == LoginForm.NeedCode) { bool again = code.Visible && code.Text != ""; Show1(codeRow, true); Say(again ? "Mã chưa đúng. Nhập mã 6 số mới trong ứng dụng xác thực." : "Nhập mã 6 số trong ứng dụng xác thực."); code.Focus(); code.SelectAll(); return; } Say(bad); if (code.Visible && code.Text != "") { code.Focus(); code.SelectAll(); } else { pass.Focus(); pass.SelectAll(); }
  }
}
}
