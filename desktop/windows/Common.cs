using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;

/* Phần dùng chung của hai app. Mỗi app tự khai báo lớp App (tên, mã, câu chữ) và Program. */
namespace FixNhanh {
static class Ui {
  public static readonly Color Brand = Color.FromArgb(37, 99, 196), Mark = Color.FromArgb(155, 220, 255);
  public static float Scale { get { using (var g = Graphics.FromHwnd(IntPtr.Zero)) return g.DpiX / 96f; } }
  public static int Px(int n) { return (int)Math.Round(n * Scale); }
  static Icon icon; public static Icon AppIcon { get { return icon ?? (icon = Icon.ExtractAssociatedIcon(System.Reflection.Assembly.GetExecutingAssembly().Location)); } }
  public static void Open(string p) { try { Process.Start(new ProcessStartInfo(p) { UseShellExecute = true }); } catch (Exception e) { Error(e.Message); } }
  public static void OpenDrive(string p) { if (Test != null) Test("MO " + p); else Open(p); }
  public static bool Yes = false; public static Action<string> Test = null; // bài kiểm tra ghi lại thay vì hiện hộp thoại
  public static void Error(string m) { if (Test != null) { Test(m); return; } MessageBox.Show(m, App.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
  public static bool Ask(string m) { if (Test != null) { Test(m); return Yes; } return MessageBox.Show(m, App.Name, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes; }
}
/** Khung chung cho các hộp thoại: một cột nhãn, một cột ô nhập, tự giãn theo cỡ chữ của Windows. */
class Dlg : Form {
  protected readonly TableLayoutPanel Grid = new TableLayoutPanel { ColumnCount = 2, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Dock = DockStyle.Top };
  protected readonly FlowLayoutPanel Foot = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Bottom, FlowDirection = FlowDirection.RightToLeft };
  public Dlg(string title) {
    Text = title; Icon = Ui.AppIcon; Font = new Font("Segoe UI", 9.75f); BackColor = Color.White; AutoScaleMode = AutoScaleMode.None; StartPosition = FormStartPosition.CenterScreen; FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; MinimizeBox = false;
    Padding = new Padding(Ui.Px(20)); AutoSize = true; AutoSizeMode = AutoSizeMode.GrowAndShrink; Foot.Padding = new Padding(0, Ui.Px(14), 0, 0);
    var all = new TableLayoutPanel { ColumnCount = 1, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Dock = DockStyle.Fill }; all.Controls.Add(Grid); all.Controls.Add(Foot); Controls.Add(all); Foot.Anchor = AnchorStyles.Right;
  }
  /** Màn hình thấp hơn hộp thoại thì cho cuộn, để nút bấm không bị khuất. */
  protected override void OnLoad(EventArgs e) { base.OnLoad(e); Fit(Screen.FromControl(this).WorkingArea); }
  public Panel Scroller;
  public void Fit(Rectangle a) { if (Height <= a.Height || Scroller != null) return; int w = Width; AutoSize = false; var all = Controls[0]; all.Controls.Remove(Foot); all.Dock = DockStyle.Top; Scroller = new Panel { Dock = DockStyle.Fill, AutoScroll = true }; Controls.Remove(all); Scroller.Controls.Add(all); Foot.Anchor = AnchorStyles.None; Foot.Dock = DockStyle.Bottom; Controls.Add(Scroller); Controls.Add(Foot); // nút luôn ở dưới, chỉ phần giữa cuộn
    Size = new Size(w + SystemInformation.VerticalScrollBarWidth, a.Height); Location = new Point(a.X + (a.Width - Width) / 2, a.Y); }
  /** App nào muốn bọc ô chữ bằng khung riêng thì đặt ở đây. */
  public static Func<TextBox, Control> Wrap; public static Action<ComboBox> Dress;
  protected T Row<T>(string label, T c, int width = 330) where T : Control {
    if (!(c is CheckBox) && !(c is Panel) && !(c is Button)) c.Width = Ui.Px(width); c.Margin = new Padding(Ui.Px(3), Ui.Px(4), 0, Ui.Px(4)); c.AccessibleName = label ?? c.Text;
    Grid.Controls.Add(new Label { Text = label ?? "", AutoSize = true, Anchor = AnchorStyles.Left, Margin = new Padding(0, Ui.Px(4), Ui.Px(16), Ui.Px(4)) }); var t = c as TextBox; var cb = c as ComboBox; if (cb != null && Dress != null) Dress(cb); Grid.Controls.Add(Wrap != null && t != null && !t.Multiline && t.BorderStyle != BorderStyle.None ? Wrap(t) : c); return c;
  }
  protected void Title(string t) { var l = new Label { Text = t, AutoSize = true, Font = new Font(Font.FontFamily, 11.5f, FontStyle.Bold), ForeColor = Ui.Brand, Margin = new Padding(0, Ui.Px(Grid.Controls.Count == 0 ? 0 : 14), 0, Ui.Px(4)) }; Grid.Controls.Add(l); Grid.SetColumnSpan(l, 2); }
  protected Label Note(string t) { var l = new Label { Text = t, AutoSize = true, MaximumSize = new Size(Ui.Px(500), 0), ForeColor = Color.FromArgb(82, 96, 126), Margin = new Padding(0, Ui.Px(2), 0, Ui.Px(6)) }; Grid.Controls.Add(l); Grid.SetColumnSpan(l, 2); return l; }
  /** App nào muốn kiểu nút riêng thì thay ở đây. */
  public static Func<Button> NewButton = () => new Button();
  public static Button Btn(string t, Action a, bool main = false) {
    var b = NewButton(); b.Text = t; b.AutoSize = true; b.AutoSizeMode = AutoSizeMode.GrowAndShrink; b.FlatStyle = FlatStyle.Flat; b.Padding = new Padding(Ui.Px(10), Ui.Px(4), Ui.Px(10), Ui.Px(4)); b.Margin = new Padding(Ui.Px(8), 0, 0, 0); b.BackColor = main ? Ui.Brand : Color.FromArgb(228, 236, 250); b.ForeColor = main ? Color.White : Color.FromArgb(28, 42, 72); b.Cursor = Cursors.Hand;
    b.FlatAppearance.BorderSize = 0; if (a != null) b.Click += (s, e) => a(); return b;
  }
  protected static ComboBox Combo(string[] items, int i) { var c = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList }; c.Items.AddRange(items); c.SelectedIndex = Math.Max(0, Math.Min(items.Length - 1, i)); return c; }
}
class LoginForm : Dlg {
  readonly TextBox mail, pass, code, site; readonly Button go; readonly Label err;
  /** pick: cho sửa địa chỉ web ngay tại đây. */
  public LoginForm(string why = null, bool pick = false) : base("Đăng nhập") {
    if (pick) { Note(why); site = Row("Địa chỉ web", new TextBox { Text = Config.Now.Server }); } else Note("Đăng nhập " + Config.Now.Server + (why ?? " để link đã gửi hiện trong tài khoản của bạn.")); mail = Row("Email", new TextBox { Text = Config.Now.Email }); pass = Row("Mật khẩu", new TextBox { UseSystemPasswordChar = true }); code = Row("Mã 2 bước", new TextBox()); Note("Chỉ nhập mã nếu tài khoản bật xác thực 2 bước. App không lưu mật khẩu."); err = Note(""); err.ForeColor = Color.FromArgb(178, 34, 52); if (pick) Shown += (s, e) => (mail.Text == "" ? mail : pass).Focus();
    go = Btn("Đăng nhập", Go, true); Foot.Controls.Add(go); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = go;
  }
  async void Go() {
    go.Enabled = false; err.Text = ""; var bad = await Enter(site == null ? null : site.Text, mail.Text, pass.Text, code.Text); if (IsDisposed) return; if (bad == null) { DialogResult = DialogResult.OK; return; }
    go.Enabled = true; err.Text = bad == NeedCode ? "Nhập mã 6 số trong ứng dụng xác thực." : bad; if (bad == NeedCode) code.Focus();
  }
  public const string NeedCode = "2fa";
  /** Đăng nhập và lưu phiên. Trả về null khi xong, NeedCode khi cần mã 2 bước, còn lại là câu báo lỗi. */
  public static async Task<string> Enter(string site, string mail, string pass, string code) {
    var c = Config.Now; var was = c.Server; var to = was; bool done = false; if (site != null) { to = Config.CleanUrl(site); if (string.IsNullOrEmpty(to)) return "Địa chỉ web không hợp lệ."; }
    Uri u = new Uri(to); if (u.Scheme == "http" && !u.IsLoopback && !Ui.Ask("Trang này không dùng https nên mật khẩu có thể bị người khác trong mạng đọc được. Vẫn đăng nhập?")) return "";
    if (to != was) { c.Server = to; c.SetSession(null); }
    try {
      string sid = null; var body = new { email = mail, password = pass, code = code.Trim() == "" ? null : code.Trim(), portal = "user" };
      var r = await Task.Run(() => Api.Call("POST", "/login", body, out sid)); if (r.ContainsKey("need2fa")) return NeedCode;
      if (sid == null) return "Máy chủ không trả về phiên đăng nhập."; c.SetSession(sid); c.Email = mail.Trim(); c.Save(); done = true; return null;
    } catch (Exception e) { return e.Message; } finally { if (!done && c.Server != was) c.Server = was; }
  }
}
static class Files {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode, Pack = 4)] struct FindData { public uint Attr; public long A, B, C; public uint H, L, Tag, R; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string Alt; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr FindFirstFileW(string p, out FindData d);
  [DllImport("kernel32.dll")] static extern bool FindClose(IntPtr h);
  /** Lối tắt sang chỗ khác (symlink, junction) thì bỏ qua để khỏi chạy vòng. Thư mục OneDrive cũng là reparse point nhưng vẫn phải theo. */
  public static bool Link(string p) { FindData d; var h = FindFirstFileW(p, out d); if (h == (IntPtr)(-1)) return true; FindClose(h); return d.Tag == 0xA000000C || d.Tag == 0xA0000003; }
  /** Dạng \\?\ để dùng được đường dẫn dài hơn 260 ký tự. */
  public static string Long(string p) { return p.StartsWith(@"\\?\") ? p : p.StartsWith(@"\\") ? @"\\?\UNC\" + p.Substring(2) : @"\\?\" + p; }
  static readonly Dictionary<string, string> Types = "jpg image/jpeg,jpeg image/jpeg,png image/png,gif image/gif,webp image/webp,bmp image/bmp,svg image/svg+xml,mp4 video/mp4,webm video/webm,mov video/quicktime,mp3 audio/mpeg,m4a audio/mp4,wav audio/wav,pdf application/pdf,txt text/plain,md text/plain,csv text/csv,json application/json,zip application/zip,docx application/vnd.openxmlformats-officedocument.wordprocessingml.document,xlsx application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,pptx application/vnd.openxmlformats-officedocument.presentationml.presentation".Split(',').ToDictionary(x => "." + x.Split(' ')[0], x => x.Split(' ')[1]);
  public static string Type(string n) { string t; return Types.TryGetValue(Path.GetExtension(n).ToLowerInvariant(), out t) ? t : "application/octet-stream"; }
}
}
