using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("FixNhanh Chụp")]
[assembly: AssemblyProduct("FixNhanh Chụp")]
[assembly: AssemblyDescription("Chụp màn hình, gửi lấy link và tự sao lưu thư mục")]
[assembly: AssemblyCompany("FixNhanh")]
[assembly: AssemblyVersion("1.2.0.0")]
[assembly: AssemblyFileVersion("1.2.0.0")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.7.2", FrameworkDisplayName = ".NET Framework 4.7.2")]

namespace FixNhanh {
static class App {
  public const string Name = "FixNhanh Chụp", Id = "FixNhanhChup", Agent = "FixNhanh-Chup/1.2", Version = "1.2.0", About = "Chụp màn hình, gửi lấy link và tự sao lưu thư mục", StillOpen = "FixNhanh Chụp đang mở. Hãy thoát app ở biểu tượng cạnh đồng hồ rồi thử lại.",
    Removing = "Gỡ FixNhanh Chụp khỏi máy? Ảnh đã chụp và file đã sao lưu lên web vẫn được giữ, nhưng thư mục sẽ không tự sao lưu nữa.", Intro = "Chụp màn hình, gửi lấy link và tự sao lưu thư mục lên web.", Site = "trong Cài đặt.", Goes = "Ảnh gửi lấy link sẽ lên: ";
  public static readonly string[] Data = { "cau-hinh.json", "lien-ket.json", "sao-luu*" }; public static readonly string Offline = null; public static readonly bool Auto = true;
  public static string Home { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyPictures), "FixNhanh"); } }
}
static class Program {
  public static readonly int Wake = Native.RegisterWindowMessage("FixNhanhChup.Wake"), Quit = Native.RegisterWindowMessage("FixNhanhChup.Quit");
  const string Lock = @"Local\FixNhanhChup";
  public static bool Running() { bool made; using (var m = new Mutex(false, Lock, out made)) return !made; }
  [STAThread] static int Main(string[] a) {
    Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
    Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
    Application.ThreadException += (s, e) => Ui.Error("Có lỗi: " + e.Exception.Message);
    if (a.Contains("--go-cai-dat")) return Setup.Uninstall(a.Contains("--im-lang"));
    if (a.Contains("--cai-dat-ngay")) return Setup.Silent(a.Contains("--khong-khoi-dong"));
    if (!Setup.Installed && !a.Contains("--chay-thu")) using (var f = new SetupForm()) { if (f.ShowDialog() != DialogResult.Retry) return 0; }
    bool made;
    using (var m = new Mutex(true, Lock, out made)) {
      if (!made) { Native.PostMessage((IntPtr)0xffff, Wake, IntPtr.Zero, IntPtr.Zero); return 0; } // đang chạy rồi: nhờ nó mở chụp vùng
      Config.Load(); Application.Run(new Tray(a.Contains("--khoi-dong"))); GC.KeepAlive(m);
    }
    return 0;
  }
}
class Tray : ApplicationContext {
  class Ears : NativeWindow { public Action<int> Key; public Action Woke, Quit; readonly Queue<Action> work = new Queue<Action>(); public Ears() { CreateHandle(new CreateParams { Caption = "FixNhanhChup" }); }
    /** Chuyển việc từ luồng sao lưu về luồng giao diện. */
    public void Post(Action a) { lock (work) work.Enqueue(a); Native.PostMessage(Handle, 0x8001, IntPtr.Zero, IntPtr.Zero); }
    protected override void WndProc(ref Message m) { if (m.Msg == 0x312) Key((int)m.WParam); else if (m.Msg == 0x8001) { Action a = null; lock (work) if (work.Count > 0) a = work.Dequeue(); if (a != null) a(); } else if (m.Msg == Program.Wake) Woke(); else if (m.Msg == Program.Quit) Quit(); base.WndProc(ref m); } }
  const string Backups = "*sao-luu";
  static Tray me; readonly NotifyIcon icon; readonly Ears ears = new Ears(); readonly List<Action> keys = new List<Action>(); string click; Rectangle lastArea; bool busy;

  public Tray(bool quiet) {
    me = this; icon = new NotifyIcon { Icon = Ui.AppIcon, Text = "FixNhanh Chụp", Visible = true };
    icon.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) Soon(Region); };
    icon.BalloonTipClicked += (s, e) => { if (click == Backups) Once(() => new BackupForm()); else if (click != null) Open(click); };
    ears.Key = i => { if (i < keys.Count) Soon(keys[i], 10); }; ears.Woke = () => Soon(Region); ears.Quit = Exit;
    var bad = Bind(); Menu();
    Backup.Tell = (t, x) => ears.Post(() => Tell(t, x, Backups)); Backup.Start();
    if (bad != "") Tell("Phím tắt đang bị app khác dùng", bad + ". Đổi phím trong Cài đặt.", null);
    else if (!quiet) Tell("FixNhanh Chụp đang chạy", "Nhấn " + Config.Now.KeyRegion + " hoặc bấm biểu tượng này để chụp.", null);
  }
  public static void Open(string p) { Ui.Open(p); }
  void Tell(string title, string text, string open) { click = open; icon.ShowBalloonTip(4000, title, text, ToolTipIcon.None); }
  public static void Sent(Link k) {
    try { Clipboard.SetText(k.Url); } catch { }
    Config.AddLink(k); if (me != null) me.Tell("Đã chép link", k.Url + "\nHết hạn " + k.Expires.ToString("HH:mm dd/MM/yyyy"), k.Url);
  }
  public static string Rebind() { if (me == null) return ""; var b = me.Bind(); me.Menu(); return b; }
  public static void Pause() { if (me != null) for (int i = 0; i < 6; i++) Native.UnregisterHotKey(me.ears.Handle, i); }
  string Bind() {
    var c = Config.Now; Pause(); for (int i = 0; i < 6; i++) Native.UnregisterHotKey(ears.Handle, i); keys.Clear(); var bad = new List<string>();
    var all = new[] { new KeyValuePair<string, Action>(c.KeyRegion, Region), new KeyValuePair<string, Action>(c.KeyFull, Full), new KeyValuePair<string, Action>(c.KeyWindow, Window), new KeyValuePair<string, Action>(c.KeyScroll, ScrollShot), new KeyValuePair<string, Action>(c.KeyLink, RegionLink), new KeyValuePair<string, Action>(c.KeyColor, PickColor) };
    foreach (var k in all) { uint mod, vk; int id = keys.Count; keys.Add(k.Value); if (string.IsNullOrEmpty(k.Key)) continue; if (!Hot.Parse(k.Key, out mod, out vk) || !Native.RegisterHotKey(ears.Handle, id, mod, vk)) bad.Add(k.Key); }
    return string.Join(", ", bad);
  }
  void Menu() {
    var c = Config.Now; var m = new ContextMenuStrip { ShowImageMargin = false, Font = new Font("Segoe UI", 9.5f) };
    Func<string, string, Action, ToolStripMenuItem> it = (t, k, a) => { var i = new ToolStripMenuItem(t) { ShortcutKeyDisplayString = k }; i.Click += (s, e) => Soon(a); return i; };
    m.Items.Add(it("Chụp một vùng", c.KeyRegion, Region)); m.Items.Add(it("Chụp cửa sổ đang mở", c.KeyWindow, Window)); m.Items.Add(it("Chụp toàn màn hình", c.KeyFull, Full)); m.Items.Add(it("Chụp cuộn trang dài", c.KeyScroll, ScrollShot)); m.Items.Add(it("Chụp lại vùng trước", "", Again));
    var later = new ToolStripMenuItem("Chụp sau"); foreach (var n in new[] { 3, 5, 10 }) { var v = n; later.DropDownItems.Add(it(v + " giây", "", () => Later(v))); } ((ToolStripDropDownMenu)later.DropDown).ShowImageMargin = false; m.Items.Add(later);
    m.Items.Add(new ToolStripSeparator()); m.Items.Add(it("Chụp vùng rồi lấy link", c.KeyLink, RegionLink)); m.Items.Add(it("Gửi file lấy link...", "", SendFile)); m.Items.Add(it("Link đã gửi", "", () => Once(() => new LinksForm()))); m.Items.Add(new ToolStripSeparator()); m.Items.Add(it("Tự sao lưu thư mục...", "", () => Once(() => new BackupForm())));
    m.Items.Add(new ToolStripSeparator()); m.Items.Add(it("Sửa ảnh có sẵn...", "", OpenImage)); m.Items.Add(it("Sửa ảnh vừa sao chép", "", FromClipboard)); m.Items.Add(it("Lấy mã màu", c.KeyColor, PickColor)); m.Items.Add(it("Mở thư mục ảnh", "", () => { Directory.CreateDirectory(Config.Now.Folder); Open(Config.Now.Folder); }));
    m.Items.Add(new ToolStripSeparator()); m.Items.Add(it("Mở trang web", "", () => Open(Config.Now.Server))); m.Items.Add(it("Đổi phím tắt...", "", () => { Once(() => new SettingsForm()); Application.OpenForms.OfType<SettingsForm>().First().FocusKeys(); })); m.Items.Add(it("Cài đặt", "", () => Once(() => new SettingsForm()))); m.Items.Add(it("Thoát", "", Exit));
    var old = icon.ContextMenuStrip; icon.ContextMenuStrip = m; if (old != null) old.Dispose();
  }
  static void Once<T>(Func<T> make) where T : Form { var f = Application.OpenForms.OfType<T>().FirstOrDefault(); if (f == null) { f = make(); f.Show(); } if (f.WindowState == FormWindowState.Minimized) f.WindowState = FormWindowState.Normal; f.Activate(); }
  /** Chờ menu và thông báo biến khỏi màn hình rồi mới chụp. */
  void Soon(Action a, int ms = 220) { var t = new System.Windows.Forms.Timer { Interval = ms }; t.Tick += (s, e) => { t.Stop(); t.Dispose(); if (busy) return; busy = true; try { a(); } catch (Exception x) { Ui.Error("Chưa chụp được: " + x.Message); } finally { busy = false; } }; t.Start(); }
  void Exit() { icon.Visible = false; Backup.Stop(); icon.Dispose(); ExitThread(); }

  /** Chụp rồi hiện nút ngay tại chỗ. */
  bool Quick(Rectangle preset) {
    if (Config.Now.After != 3) return false;
    Rectangle r; Bitmap b; List<Shape> shapes; var act = Overlay.Quick(preset, out r, out b, out shapes); if (act == Act.None) return true;
    var c = Config.Now; lastArea = r; c.Save(); // nhớ màu và nét vừa dùng
    string path = null; if (act != Act.Edit && (c.AutoSave || act == Act.Save)) try { path = Shot.Save(b); } catch (Exception e) { Tell("Không lưu được ảnh", e.Message, null); if (act == Act.Save) { b.Dispose(); return true; } }
    if (act == Act.Link) { Send(b); return true; }
    if (act == Act.Edit) { var ed = new Editor(b, null, shapes); ed.Show(); ed.Activate(); return true; }
    if (act == Act.Copy || c.AutoCopy) try { Shot.Copy(b); } catch { Tell("Chưa sao chép được", "Clipboard đang bị app khác giữ.", null); if (act == Act.Copy) { b.Dispose(); return true; } }
    if (act == Act.Pin) { new Pin(b).Show(); return true; }
    b.Dispose(); Tell(act == Act.Save ? "Đã lưu ảnh" : "Đã sao chép ảnh", path ?? "Dán bằng Ctrl+V.", path); return true;
  }
  void Region() { if (Quick(Rectangle.Empty)) return; Rectangle r; var b = Overlay.TakeRegion(out r); if (b != null) { lastArea = r; Done(b, Config.Now.After); } }
  void RegionLink() { Rectangle r; var b = Overlay.TakeRegion(out r); if (b != null) { lastArea = r; Done(b, 2); } }
  void Full() { if (Quick(SystemInformation.VirtualScreen)) return; Done(Shot.Screen(SystemInformation.VirtualScreen, Config.Now.Cursor), Config.Now.After); }
  void Window() { var r = Rectangle.Intersect(Native.WindowBounds(Native.GetForegroundWindow()), SystemInformation.VirtualScreen); if (r.Width < 2 || r.Height < 2) return; lastArea = r; if (Quick(r)) return; Done(Shot.Screen(r, Config.Now.Cursor), Config.Now.After); }
  void Again() { var r = Rectangle.Intersect(lastArea, SystemInformation.VirtualScreen); if (r.Width < 2) { Region(); return; } if (Quick(r)) return; Done(Shot.Screen(r, Config.Now.Cursor), Config.Now.After); }
  void ScrollShot() {
    Rectangle r; if (!Overlay.Area("Chọn phần trang cần chụp cuộn, không lấy thanh menu của app. App sẽ tự cuộn xuống. Esc: dừng", out r)) return;
    if (r.Height < 80) { Ui.Error("Vùng chọn quá thấp để cuộn. Hãy chọn vùng cao hơn."); return; }
    Thread.Sleep(150); string note; var b = Stitcher.Run(r, out note); Done(b, Config.Now.After); if (note != null) Tell("Chụp cuộn", note, null);
  }
  void Later(int sec) {
    var f = new CountForm(sec); f.FormClosed += (s, e) => { if (f.Finished) Soon(Region, 150); }; f.Show();
  }
  void Done(Bitmap b, int after) {
    var c = Config.Now; string path = null;
    if (c.AutoSave) try { path = Shot.Save(b); } catch (Exception e) { Tell("Không lưu được ảnh", e.Message, null); }
    if (after == 2) { Send(b); return; }
    if (c.AutoCopy || after == 1) try { Shot.Copy(b); } catch { Tell("Chưa sao chép được", "Clipboard đang bị app khác giữ.", null); }
    if (after == 1) { Tell("Đã sao chép ảnh", path ?? "Dán bằng Ctrl+V.", path); b.Dispose(); return; }
    var ed = new Editor(b, path); ed.Show(); ed.Activate(); Native.SetForegroundWindow(ed.Handle);
  }
  async void Send(Bitmap b) {
    var c = Config.Now; Tell("Đang gửi ảnh", c.Server, null);
    try { byte[] d; using (b) d = Shot.Encode(b, c.Format, c.Quality); Sent(await Api.UploadAsync(Shot.NewName(c.Format), d, c.Format == "jpg" ? "image/jpeg" : "image/png", null, null)); }
    catch (Exception e) { Tell("Chưa gửi được ảnh", e.Message, null); }
  }
  async void SendFile() {
    string p; using (var d = new OpenFileDialog { Title = "Chọn file để gửi lấy link" }) { if (d.ShowDialog() != DialogResult.OK) return; p = d.FileName; }
    var name = Path.GetFileName(p); Tell("Đang gửi file", name, null);
    try { Sent(await Api.UploadFileAsync(p, null, n => { try { icon.Text = "Đang gửi " + n + "%"; } catch { } })); } catch (Exception e) { Tell("Chưa gửi được file", e.Message, null); } finally { icon.Text = "FixNhanh Chụp"; }
  }
  void OpenImage() { using (var d = new OpenFileDialog { Filter = "Ảnh|*.png;*.jpg;*.jpeg;*.bmp;*.gif", InitialDirectory = Directory.Exists(Config.Now.Folder) ? Config.Now.Folder : null }) if (d.ShowDialog() == DialogResult.OK) new Editor(Shot.LoadCopy(d.FileName)).Show(); }
  void FromClipboard() { using (var i = Clipboard.GetImage()) { if (i == null) { Tell("Chưa có ảnh", "Hãy sao chép một ảnh trước.", null); return; } new Editor(Shot.ToBitmap(i)).Show(); } }
  void PickColor() { Color k; if (Overlay.PickColor(out k)) { var h = Overlay.Hex(k); Clipboard.SetText(h); Tell("Đã chép mã màu", h + "   rgb(" + k.R + ", " + k.G + ", " + k.B + ")", null); } }
}
class CountForm : Form {
  int left; public bool Finished; readonly Label l;
  public CountForm(int n) {
    left = n; FormBorderStyle = FormBorderStyle.None; TopMost = true; ShowInTaskbar = false; BackColor = Ui.Brand; ForeColor = Color.White; Size = new Size(Ui.Px(110), Ui.Px(110)); StartPosition = FormStartPosition.Manual; AutoScaleMode = AutoScaleMode.None;
    var a = Screen.FromPoint(Cursor.Position).WorkingArea; Location = new Point(a.Right - Width - Ui.Px(24), a.Bottom - Height - Ui.Px(24));
    l = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 56 * Ui.Scale, FontStyle.Bold, GraphicsUnit.Pixel), Text = n + "" }; l.Click += (s, e) => Close(); Controls.Add(l);
    var t = new System.Windows.Forms.Timer { Interval = 1000 }; t.Tick += (s, e) => { if (--left > 0) l.Text = left + ""; else { t.Stop(); Finished = true; Close(); } }; t.Start(); FormClosed += (s, e) => t.Dispose();
  }
  protected override bool ShowWithoutActivation { get { return true; } }
}
}
