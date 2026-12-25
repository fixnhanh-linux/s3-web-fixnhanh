using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace FixNhanh {
/** Tự cài cho riêng người dùng Windows này, không cần quyền quản trị. */
static class Setup {
  const string Name = App.Name, Id = App.Id, RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", UnKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + Id;
  public static readonly string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Id), Exe = Path.Combine(Dir, Id + ".exe");
  static string Me { get { return Assembly.GetExecutingAssembly().Location; } }
  static string Menu { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk"); } }
  static string Desk { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Name + ".lnk"); } }
  public static bool Installed { get { return string.Equals(Me, Exe, StringComparison.OrdinalIgnoreCase); } }
  public static bool AutoStart {
    get { using (var k = Registry.CurrentUser.OpenSubKey(RunKey)) return k != null && k.GetValue(Id) != null; }
    set { using (var k = Registry.CurrentUser.CreateSubKey(RunKey)) if (value) k.SetValue(Id, "\"" + Exe + "\" --khoi-dong"); else k.DeleteValue(Id, false); }
  }
  [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IShellLinkW {
    void GetPath(IntPtr f, int n, IntPtr d, uint g); void GetIDList(out IntPtr p); void SetIDList(IntPtr p); void GetDescription(IntPtr s, int n);
    void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s); void GetWorkingDirectory(IntPtr s, int n); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetArguments(IntPtr s, int n); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s); void GetHotkey(out short k); void SetHotkey(short k); void GetShowCmd(out int c); void SetShowCmd(int c);
    void GetIconLocation(IntPtr s, int n, out int i); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i); void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r); void Resolve(IntPtr h, uint f); void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
  }
  /** Dùng thẳng giao diện Unicode của Windows: WScript.Shell báo lỗi với tên có dấu tiếng Việt. */
  static void Shortcut(string at) {
    var o = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("00021401-0000-0000-C000-000000000046"))); var l = (IShellLinkW)o;
    l.SetPath(Exe); l.SetWorkingDirectory(Dir); l.SetDescription(App.About);
    ((System.Runtime.InteropServices.ComTypes.IPersistFile)o).Save(at, true); Marshal.FinalReleaseComObject(o);
  }
  static void StopRunning() {
    if (!Program.Running()) return; Native.PostMessage((IntPtr)0xffff, Program.Quit, IntPtr.Zero, IntPtr.Zero);
    for (int i = 0; i < 50 && Program.Running(); i++) Thread.Sleep(100);
    if (Program.Running()) throw new Exception(App.StillOpen);
    Thread.Sleep(300);
  }
  public static void Install(bool auto, bool desktop) {
    StopRunning(); Directory.CreateDirectory(Dir); File.Copy(Me, Exe, true);
    Config.Load(); var url = Config.Embedded(); if (url != null && url != Config.Now.Server) { Config.Now.Server = url; if (Config.Now.Session != "s3") Config.Now.SetSession(null); Config.Now.Email = ""; } Config.Now.Save();
    Shortcut(Menu); if (desktop) Shortcut(Desk); AutoStart = auto;
    using (var k = Registry.CurrentUser.CreateSubKey(UnKey)) {
      k.SetValue("DisplayName", Name); k.SetValue("DisplayVersion", App.Version); k.SetValue("Publisher", "FixNhanh"); k.SetValue("DisplayIcon", Exe); k.SetValue("InstallLocation", Dir); k.SetValue("UninstallString", "\"" + Exe + "\" --go-cai-dat"); k.SetValue("QuietUninstallString", "\"" + Exe + "\" --go-cai-dat --im-lang");
      k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1); k.SetValue("EstimatedSize", (int)(new FileInfo(Exe).Length / 1024));
    }
  }
  public static int Silent(bool noAuto) { try { Install(App.Auto ? !noAuto : AutoStart, false); return 0; } catch { return 1; } }
  public static int Uninstall(bool quiet) {
    if (!quiet && !Ui.Ask(App.Removing)) return 0;
    try {
      StopRunning(); AutoStart = false; foreach (var f in new[] { Menu, Desk }) if (File.Exists(f)) File.Delete(f);
      Registry.CurrentUser.DeleteSubKeyTree(UnKey, false);
      if (Directory.Exists(Config.Dir)) foreach (var f in App.Data) foreach (var p in Directory.GetFiles(Config.Dir, f)) File.Delete(p); if (Directory.Exists(Config.Dir) && Directory.GetFileSystemEntries(Config.Dir).Length == 0) Directory.Delete(Config.Dir);
      // File đang chạy không tự xoá được mình: nhờ cmd xoá sau vài giây, chỉ đúng file này và thư mục nếu đã trống.
      if (Installed) Process.Start(new ProcessStartInfo("cmd.exe", "/d /c ping -n 3 127.0.0.1 >nul & del /q \"" + Exe + "\" & rmdir \"" + Dir + "\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
      if (!quiet) MessageBox.Show("Đã gỡ " + Name + ".", Name); return 0;
    } catch (Exception e) { if (!quiet) Ui.Error(e.Message); return 1; }
  }
}
class SetupForm : Dlg {
  public SetupForm() : base("Cài " + App.Name) {
    bool old = File.Exists(Setup.Exe); Title(old ? "Cập nhật " + App.Name : "Cài " + App.Name);
    Note(App.Intro + " Chỉ cài cho tài khoản Windows của bạn, không cần quyền quản trị."); var url = Config.Embedded(); if (url != null) Note(App.Goes + url);
    var auto = new CheckBox { Text = "Tự chạy khi mở máy", Checked = App.Auto ? !old || Setup.AutoStart : Setup.AutoStart, AutoSize = true, Visible = App.Auto }; var desk = new CheckBox { Text = "Tạo biểu tượng ngoài màn hình", Checked = !old, AutoSize = true }; foreach (var c in new[] { auto, desk }) { Grid.Controls.Add(c); Grid.SetColumnSpan(c, 2); }
    var ok = Btn(old ? "Cập nhật" : "Cài đặt", () => { try { Setup.Install(auto.Checked, desk.Checked); Process.Start(new ProcessStartInfo(Setup.Exe) { UseShellExecute = false }); DialogResult = DialogResult.OK; } catch (Exception e) { Ui.Error("Chưa cài được: " + e.Message); } }, true);
    Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Dùng thử, không cài", () => { DialogResult = DialogResult.Retry; })); AcceptButton = ok; ShowInTaskbar = true;
  }
}
}
