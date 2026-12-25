using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

namespace FixNhanh {
/** Gắn và gỡ ổ đĩa bằng bộ kết nối ổ mạng có sẵn của Windows (dịch vụ WebClient). */
static class Mount {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] class NetRes { public int Scope, Type, Display, Usage; public string Local, Remote, Comment, Provider; }
  [DllImport("mpr.dll", CharSet = CharSet.Unicode)] static extern int WNetAddConnection2W(NetRes r, string pass, string user, int flags);
  [DllImport("mpr.dll", CharSet = CharSet.Unicode)] static extern int WNetCancelConnection2W(string n, int flags, bool force);
  [DllImport("mpr.dll", CharSet = CharSet.Unicode)] static extern int WNetGetConnectionW(string local, StringBuilder remote, ref int n);
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern void SHChangeNotify(int e, int f, string a, IntPtr b);
  [DllImport("advapi32.dll")] static extern int EventRegister(ref Guid g, IntPtr cb, IntPtr ctx, out long h); [DllImport("advapi32.dll")] static extern int EventWrite(long h, ref Desc d, int n, IntPtr data); [DllImport("advapi32.dll")] static extern int EventUnregister(long h);
  [StructLayout(LayoutKind.Sequential)] struct Desc { public ushort Id; public byte Version, Channel, Level, Opcode; public ushort Task; public ulong Keyword; }
  public static string Letter = ""; const string Key = @"SYSTEM\CurrentControlSet\Services\WebClient\Parameters", Points = @"Software\Microsoft\Windows\CurrentVersion\Explorer\MountPoints2\";
  /** Cỡ file lớn nhất Windows cho đọc ghi qua ổ mạng kiểu này; mặc định chỉ 50 MB. */
  public static long Limit { get { using (var k = Registry.LocalMachine.OpenSubKey(Key)) { var v = k == null ? null : k.GetValue("FileSizeLimitInBytes"); return v is int ? (uint)(int)v : 50000000; } } }
  static string Remote(string l) { int n = 1000; var b = new StringBuilder(n); return WNetGetConnectionW(l, b, ref n) == 0 ? b.ToString() : ""; }
  public static string[] Letters() { var used = new HashSet<string>(Environment.GetLogicalDrives().Select(d => d.Substring(0, 2).ToUpperInvariant())); using (var k = Registry.CurrentUser.OpenSubKey("Network")) if (k != null) foreach (var n in k.GetSubKeyNames()) used.Add(n.ToUpperInvariant() + ":"); return "DEFGHIJKLMNOPQRSTUVWXYZ".Select(c => c + ":").Where(l => !used.Contains(l) || Stale(l)).ToArray(); }
  static bool Stale(string l) { return Remote(l).StartsWith(@"\\localhost@" + Config.Now.DrivePort + @"\" + Config.Now.DriveKey, StringComparison.OrdinalIgnoreCase) && Config.Now.DriveKey != "" && Letter == ""; }
  /** Dịch vụ thường chỉ chạy khi có app gọi; báo hiệu này đánh thức nó mà không cần quyền quản trị. */
  static void Wake() {
    ServiceController s; try { s = new ServiceController("WebClient"); if (s.Status == ServiceControllerStatus.Running) return; } catch (InvalidOperationException) { throw new Exception("Windows này thiếu dịch vụ WebClient nên chưa gắn được ổ đĩa."); }
    var g = new Guid("22B6D684-FA63-4578-87C9-EFFCBE6643C7"); long h; if (EventRegister(ref g, IntPtr.Zero, IntPtr.Zero, out h) == 0) { var d = new Desc { Id = 1, Level = 4 }; EventWrite(h, ref d, 0, IntPtr.Zero); EventUnregister(h); }
    try { s.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(10)); } catch (System.ServiceProcess.TimeoutException) { throw new Exception("Dịch vụ WebClient của Windows đang tắt. Mở Services, tìm WebClient, đặt kiểu chạy Manual rồi thử lại."); }
  }
  public static void On(string letter, string store, string label) {
    Wake(); if (Stale(letter)) WNetCancelConnection2W(letter, 0, true); var path = Config.Now.DriveKey + (store == "" ? "" : @"\" + store);
    using (var k = Registry.CurrentUser.CreateSubKey(Points + "##localhost@" + Dav.Port + "#" + path.Replace('\\', '#'))) k.SetValue("_LabelFromReg", label);
    int e = 0; for (int i = 0; i < 5; i++) { e = WNetAddConnection2W(new NetRes { Type = 1, Local = letter, Remote = @"\\localhost@" + Dav.Port + @"\" + path }, null, null, 4); if (e != 67 && e != 53) break; System.Threading.Thread.Sleep(1500); } if (e != 0) throw new Exception(e == 85 || e == 1202 ? "Chữ cái " + letter + " đang được dùng. Hãy chọn chữ khác." : e == 67 || e == 53 ? "Windows đang tạm nhớ là không có kho này, thường do vừa có người thử xoá kho trên ổ đĩa. Đợi khoảng một phút rồi gắn lại." : "Windows chưa gắn được ổ đĩa. " + new Win32Exception(e).Message);
    Letter = letter; SHChangeNotify(0x100, 5, letter + "\\", IntPtr.Zero);
  }
  /** false: còn file đang mở trên ổ. */
  public static bool Off(bool force) { if (Letter == "") return true; int e = WNetCancelConnection2W(Letter, 0, force); if (e != 0 && e != 2250 && !force) return false; SHChangeNotify(0x80, 5, Letter + "\\", IntPtr.Zero); Letter = ""; return true; }
}
partial class KhoForm {
  NotifyIcon tray; bool leaving, quiet, told; ToolStripMenuItem trayState;
  bool Mounted { get { return Mount.Letter != ""; } }
  /** Mở cùng Windows: chạy ngầm, chỉ gắn ổ đĩa. */
  public KhoForm(bool hidden) : this() { quiet = hidden; }
  protected override void SetVisibleCore(bool v) { if (quiet && v) { quiet = false; if (!IsHandleCreated) CreateHandle(); BeginInvoke((Action)(() => { if (In) Begin(); else Front(); })); v = false; } base.SetVisibleCore(v); }
  void Front() { Show(); if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Activate(); Native.SetForegroundWindow(Handle); }
  void Exit() { leaving = true; Close(); leaving = false; }
  void Tray(bool on) {
    if (Ui.Test != null) return; if (!on) { if (tray != null) tray.Visible = false; return; }
    if (tray == null) {
      var m = new ContextMenuStrip { ShowImageMargin = false, Font = new Font("Segoe UI", 9.5f) }; trayState = (ToolStripMenuItem)m.Items.Add(""); trayState.Enabled = false; m.Items.Add("Mở FixNhanh Kho", null, (s, e) => Front()); m.Items.Add("Mở ổ đĩa", null, (s, e) => Ui.Open(Mount.Letter + "\\")); m.Items.Add("Gỡ ổ đĩa", null, async (s, e) => { Config.Now.DriveOn = false; Config.Now.Save(); await DriveStop(false); if (!Mounted && !Visible) Front(); }); m.Items.Add(new ToolStripSeparator()); m.Items.Add("Thoát", null, (s, e) => Exit()); m.Opening += (s, e) => trayState.Text = DriveState();
      tray = new NotifyIcon { Icon = Ui.AppIcon, ContextMenuStrip = m }; tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) Front(); };
    }
    tray.Text = "FixNhanh Kho, ổ " + Mount.Letter; tray.Visible = true;
  }
  void Tell(string m) { if (IsDisposed || !IsHandleCreated) return; BeginInvoke((Action)(() => { if (Ui.Test != null) Ui.Test("BAO " + m); else if (tray != null && tray.Visible) tray.ShowBalloonTip(8000, App.Name, m, ToolTipIcon.Info); else Ui.Error(m); })); }
  public static string DriveState() { var l = Vault.Waiting(); int bad = l.Count(p => p.Error != null); return Mount.Letter == "" ? "Chưa gắn ổ đĩa" : "Ổ " + Mount.Letter + " " + (l.Count == 0 ? "đã gửi hết lên kho" : "còn " + l.Count.ToString("N0") + " file chờ gửi" + (bad > 0 ? ", " + bad.ToString("N0") + " file lỗi" : "")); }
  public async Task<bool> DriveStart(string letter, string store) {
    var c = Config.Now; if (c.DriveKey == "") { var b = new byte[16]; using (var r = System.Security.Cryptography.RandomNumberGenerator.Create()) r.GetBytes(b); c.DriveKey = BitConverter.ToString(b).Replace("-", "").ToLowerInvariant(); } if (Mounted && !await DriveStop(false)) return false; Vault.Notice = Tell; Vault.Changed = () => dirty = true;
    try { var who = last; await Task.Run(() => { Vault.Open(who); Dav.Start(c.DrivePort == 0 ? 48731 : c.DrivePort, c.DriveKey); c.DrivePort = Dav.Port; Mount.On(letter, store, store == "" ? App.Name : store); }); c.DriveLetter = letter; c.DriveStore = store; c.DriveOn = true; c.Save(); Tray(true); return true; }
    catch (Exception e) { Dav.Stop(); Ui.Error(e.Message); return false; }
  }
  public async Task<bool> DriveStop(bool force) {
    if (!Mounted) { Dav.Stop(); return true; } if (!await Task.Run(() => Mount.Off(force))) { if (!Ui.Ask("Còn file đang mở trên ổ " + Mount.Letter + " hoặc cửa sổ thư mục của ổ này. File chưa lưu sẽ mất. Vẫn gỡ?")) return false; await Task.Run(() => Mount.Off(true)); } Dav.Stop(); Tray(false); return true;
  }
  async void DriveBack() { var c = Config.Now; if (!c.DriveOn || Mounted || !In) return; var l = Mount.Letters(); if (l.Length == 0) return; await DriveStart(l.Contains(c.DriveLetter) ? c.DriveLetter : l[0], buckets.Any(b => b.Name == c.DriveStore) ? c.DriveStore : ""); }
  void DriveBox() { using (var f = new DriveForm(this, buckets.Select(b => b.Name).ToArray())) f.ShowDialog(this); }
}
class DriveForm : Dlg {
  public DriveForm(KhoForm main, string[] stores) : base("Gắn thành ổ đĩa") {
    Title("Gắn kho thành ổ đĩa Windows"); Note("Kho hiện trong This PC như một ổ đĩa. Mở và lưu file bằng phần mềm nào cũng được, app tự gửi lên kho.");
    var letters = Mount.Letters().Concat(Mount.Letter == "" ? new string[0] : new[] { Mount.Letter }).Distinct().OrderBy(x => x).ToArray(); var c = Config.Now; var want = Mount.Letter != "" ? Mount.Letter : c.DriveLetter; var let = Row("Chữ cái ổ đĩa", Combo(letters, Math.Max(0, Array.IndexOf(letters, want))), 90); var what = Row("Hiện kho", Combo(new[] { "Tất cả kho" }.Concat(stores).ToArray(), 1 + Array.IndexOf(stores, c.DriveStore)));
    var auto = Row(null, new CheckBox { Text = "Tự gắn khi mở máy", AutoSize = true, Checked = Setup.AutoStart, Visible = Setup.Installed || Ui.Test != null }); long lim = Mount.Limit; Note("Cần FixNhanh Kho chạy thì ổ mới dùng được. Đóng cửa sổ thì app vẫn chạy ngầm cạnh đồng hồ. Xoá file trên ổ không vào Recycle Bin; kho có giữ bản cũ thì lấy lại ở Thùng rác của kho."); var state = Note("");
    var big = Btn("Cho phép file tới 4 GB", null); big.Visible = lim < 4000000000; Button on = null, off = null, go = null; var lbl = big.Visible ? Row("Windows đang chặn file trên " + Dlg1.Big(lim), big) : null;
    big.Click += async (s, e) => { big.Enabled = false; state.Text = "Windows sẽ hỏi quyền quản trị..."; try { await Task.Run(() => { var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("cmd.exe", "/d /c reg add HKLM\\SYSTEM\\CurrentControlSet\\Services\\WebClient\\Parameters /v FileSizeLimitInBytes /t REG_DWORD /d 4294967295 /f") { Verb = "runas", UseShellExecute = true, WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden }); p.WaitForExit(); }); } catch (Win32Exception) { } if (IsDisposed) return; bool ok = Mount.Limit > 4000000000; state.Text = ok ? "Đã cho phép. Khởi động lại máy để có hiệu lực." : "Chưa đổi được, Windows cần quyền quản trị."; big.Enabled = !ok; };
    Action show = () => { bool m = Mount.Letter != ""; on.Text = m ? "Gắn lại" : "Gắn ổ đĩa"; off.Visible = go.Visible = m; state.Text = m ? KhoForm.DriveState() + "." : ""; };
    on = Btn("Gắn ổ đĩa", async () => { if (let.SelectedItem == null) return; on.Enabled = false; state.Text = "Đang gắn, lần đầu có thể mất vài giây..."; var st = what.SelectedIndex <= 0 ? "" : (string)what.SelectedItem; bool ok = await main.DriveStart((string)let.SelectedItem, st); if (ok && Ui.Test == null && Setup.Installed) Setup.AutoStart = auto.Checked; if (IsDisposed) return; on.Enabled = true; show(); if (ok) Ui.OpenDrive(Mount.Letter + "\\"); }, true);
    off = Btn("Gỡ ổ đĩa", async () => { if (await main.DriveStop(false)) { c.DriveOn = false; c.Save(); if (Ui.Test == null && Setup.Installed) Setup.AutoStart = false; } if (!IsDisposed) show(); }); go = Btn("Mở ổ đĩa", () => Ui.OpenDrive(Mount.Letter + "\\")); foreach (var b in new[] { on, go, off, Btn("Đóng", Close) }) Foot.Controls.Add(b); AcceptButton = on;
    var t = new System.Windows.Forms.Timer { Interval = 1000 }; t.Tick += (s, e) => { if (on.Enabled && Mount.Letter != "") state.Text = KhoForm.DriveState() + "."; }; t.Start(); FormClosed += (s, e) => t.Dispose(); show();
  }
}
}
