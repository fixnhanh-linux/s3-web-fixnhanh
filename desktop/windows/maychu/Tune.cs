using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;

namespace FixNhanh {
class Hog { public string Name, Why; public long Mb; public bool Keep; }
class Boot { public string Name, Kind, Command; public bool Machine, On; public string Label { get { return Kind == "StartupFolder" ? Path.GetFileNameWithoutExtension(Name) : Name; } } }
/** Các việc làm nhẹ Windows. Việc nào cũng trả lại được, trừ dọn rác. Không đụng tới diệt virus, Windows Update, mạng, app điều khiển từ xa hay WSL. */
static class Tune {
  // Bài kiểm tra đổi các chỗ này để không chạm vào máy thật.
  public static string Prefix = ""; public static string Temp = Path.GetTempPath(), Dumps = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CrashDumps"), WslFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".wslconfig");
  public static Func<string, int> Sc = a => Tool("sc.exe", a); public static Func<string, int> Raise = Elevate;
  static RegistryKey User { get { return Registry.CurrentUser; } } static RegistryKey Machine { get { return Prefix == "" ? Registry.LocalMachine : Registry.CurrentUser; } }
  static string At(bool machine, string path) { return Prefix == "" ? path : Prefix + (machine ? @"\May\" : @"\Nguoi\") + path; }
  public static RegistryKey Open(bool machine, string path) { return (machine ? Machine : User).OpenSubKey(At(machine, path)); } static RegistryKey Make(bool machine, string path) { return (machine ? Machine : User).CreateSubKey(At(machine, path)); }
  static int Tool(string exe, string args) { using (var p = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, exe), args) { UseShellExecute = false, CreateNoWindow = true })) { return p.WaitForExit(30000) ? p.ExitCode : -1; } }

  /* ---- Bộ nhớ ---- */
  [StructLayout(LayoutKind.Sequential)] struct MEM { public uint size, load; public ulong all, free, a, b, c, d, e; } [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx(ref MEM m);
  /** Bộ nhớ máy, tính bằng MB: đang dùng, tổng. */
  public static long[] Memory() { var m = new MEM { size = (uint)Marshal.SizeOf(typeof(MEM)) }; GlobalMemoryStatusEx(ref m); return new[] { (long)((m.all - m.free) >> 20), (long)(m.all >> 20) }; }
  public static long[] Disk() { try { var d = new DriveInfo(Path.GetPathRoot(Environment.SystemDirectory)); return new[] { (d.TotalSize - d.AvailableFreeSpace) >> 20, d.TotalSize >> 20 }; } catch (IOException) { return new long[2]; } }
  static readonly Regex remote = new Regex("^(ultraviewer|anydesk|teamviewer|tv_|rustdesk|remoting_|parsec|dwagent|vncserver|winvnc|tvnserver)", RegexOptions.IgnoreCase), server = new Regex("^(vmmem|wsl|vmwp|vmcompute|docker|com\\.docker)", RegexOptions.IgnoreCase), guard = new Regex("^(msmpeng|nissrv|securityhealth|avp|avast|avg|bdagent|bdservicehost|ekrn|egui|mbam|unikey|evkey|gotiengviet)", RegexOptions.IgnoreCase);
  /** Vì sao nên giữ app này. null: đóng được. */
  public static string KeepWhy(string name) { return remote.IsMatch(name) ? "Điều khiển từ xa" : server.IsMatch(name) ? "Đang chạy trang" : guard.IsMatch(name) ? "Bảo vệ, gõ chữ" : name.StartsWith("FixNhanhMayChu", StringComparison.OrdinalIgnoreCase) ? "App này" : null; }
  public static List<Hog> Hogs(int top) {
    int me; using (var p = Process.GetCurrentProcess()) me = p.SessionId; var win = Environment.GetFolderPath(Environment.SpecialFolder.Windows) + "\\"; var l = new Dictionary<string, Hog>(StringComparer.OrdinalIgnoreCase);
    foreach (var p in Process.GetProcesses()) using (p) try {
      if (p.Id < 8) continue; Hog h; if (!l.TryGetValue(p.ProcessName, out h)) l[p.ProcessName] = h = new Hog { Name = p.ProcessName, Why = KeepWhy(p.ProcessName) }; h.Mb += p.WorkingSet64 >> 20;
      if (h.Why == null) { if (p.SessionId != me) h.Why = "Của Windows"; else { string path = null; try { path = p.MainModule.FileName; } catch (System.ComponentModel.Win32Exception) { h.Why = "Của Windows"; } if (path != null && path.StartsWith(win, StringComparison.OrdinalIgnoreCase)) h.Why = "Của Windows"; } } h.Keep = h.Why != null;
    } catch (Exception) { } // tiến trình vừa tắt trong lúc đang đếm
    return l.Values.OrderByDescending(x => x.Mb).Take(top).ToList();
  }
  static List<Process> Mine(string name) { int me; using (var c = Process.GetCurrentProcess()) me = c.SessionId; return Process.GetProcessesByName(name).Where(p => { try { return p.SessionId == me; } catch (Exception) { return false; } }).ToList(); }
  /** Đóng như bấm dấu X, để app kịp hỏi lưu. Trả về true khi đã tắt hẳn. */
  public static bool CloseApp(string name, bool force) {
    if (KeepWhy(name) != null) return false; var l = Mine(name); foreach (var p in l) try { if (force) p.Kill(); else p.CloseMainWindow(); } catch (Exception) { }
    for (int i = 0; i < 25; i++) { if (l.All(p => { try { return p.HasExited; } catch (Exception) { return true; } })) return Mine(name).Count == 0; Thread.Sleep(200); } return false;
  }

  /* ---- App tự chạy: dùng đúng công tắc của Task Manager nên bật lại ở đâu cũng được ---- */
  const string RunAt = @"Software\Microsoft\Windows\CurrentVersion\Run", Run32 = @"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", Approved = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\";
  public static List<Boot> Boots() {
    var l = new List<Boot>(); Action<bool, string, string> keys = (machine, path, kind) => { using (var k = Open(machine, path)) if (k != null) foreach (var n in k.GetValueNames().Where(x => x != "")) l.Add(new Boot { Name = n, Kind = kind, Machine = machine, Command = Convert.ToString(k.GetValue(n)) }); };
    keys(false, RunAt, "Run"); keys(true, RunAt, "Run"); keys(true, Run32, "Run32");
    if (Prefix == "") foreach (var m in new[] { false, true }) { var d = Environment.GetFolderPath(m ? Environment.SpecialFolder.CommonStartup : Environment.SpecialFolder.Startup); if (Directory.Exists(d)) foreach (var f in Directory.GetFiles(d).Where(x => !x.EndsWith("desktop.ini", StringComparison.OrdinalIgnoreCase))) l.Add(new Boot { Name = Path.GetFileName(f), Kind = "StartupFolder", Machine = m, Command = f }); }
    foreach (var b in l) using (var k = Open(b.Machine, Approved + b.Kind)) { var v = k == null ? null : k.GetValue(b.Name) as byte[]; b.On = v == null || v.Length == 0 || (v[0] & 1) == 0; }
    return l.OrderBy(x => x.Label, StringComparer.CurrentCultureIgnoreCase).ToList();
  }
  public static void SetBoot(Boot b, bool on) {
    if (b.Machine && !IsAdmin && Prefix == "") { int c = Raise("--quyen khoidong " + b.Kind + " " + Convert.ToBase64String(Encoding.UTF8.GetBytes(b.Name)) + (on ? " bat" : " tat")); if (c != 0) throw new Exception(c == 1223 ? "Bạn chưa đồng ý cấp quyền quản trị, nên chưa đổi gì." : "Chưa đổi được."); return; }
    var v = new byte[12]; v[0] = (byte)(on ? 2 : 3); if (!on) BitConverter.GetBytes(DateTime.UtcNow.ToFileTimeUtc()).CopyTo(v, 4); using (var k = Make(b.Machine, Approved + b.Kind)) k.SetValue(b.Name, v, RegistryValueKind.Binary);
  }

  /* ---- Dịch vụ ---- */
  /** Tên dịch vụ và kiểu khởi động mặc định của Windows: 2 tự chạy, 3 chạy khi cần. */
  static readonly Dictionary<string, int> spare = new Dictionary<string, int> { { "DiagTrack", 2 }, { "MapsBroker", 2 }, { "Fax", 3 }, { "RetailDemo", 3 }, { "WMPNetworkSvc", 3 }, { "XblAuthManager", 3 }, { "XblGameSave", 3 }, { "XboxNetApiSvc", 3 } };
  const string Svc = @"SYSTEM\CurrentControlSet\Services\", Memo = @"SOFTWARE\FixNhanh\MayChu\DichVu";
  static int StartOf(string n) { using (var k = Open(true, Svc + n)) return k == null ? 0 : Convert.ToInt32(k.GetValue("Start", 0)); }
  public static bool SpareOff { get { var l = spare.Keys.Select(StartOf).Where(x => x != 0).ToList(); return l.Count > 0 && l.All(x => x == 4); } }
  public static void SetSpare(bool off) { if (!IsAdmin && Prefix == "") { int c = Raise("--quyen dichvu " + (off ? "tat" : "bat")); if (c != 0) throw new Exception(c == 1223 ? "Bạn chưa đồng ý cấp quyền quản trị, nên chưa đổi gì." : "Có dịch vụ chưa đổi được."); } else if (SpareNow(off) != 0) throw new Exception("Có dịch vụ chưa đổi được."); }
  static int SpareNow(bool off) {
    int bad = 0; using (var memo = Make(true, Memo)) foreach (var x in spare) {
      int now = StartOf(x.Key); if (now == 0 || off == (now == 4)) continue; if (off) memo.SetValue(x.Key, now); int to = off ? 4 : Convert.ToInt32(memo.GetValue(x.Key, x.Value)); if (!off && to == 4) to = x.Value;
      if (Sc("config " + x.Key + " start= " + (to == 4 ? "disabled" : to == 2 ? "auto" : "demand")) != 0) { bad++; continue; } if (off) Sc("stop " + x.Key); else if (to == 2) Sc("start " + x.Key); if (!off) memo.DeleteValue(x.Key, false);
    } return bad;
  }

  /* ---- Hiệu ứng ---- */
  [DllImport("user32.dll", SetLastError = true)] static extern bool SystemParametersInfo(int a, int b, IntPtr v, int f); [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW")] static extern bool GetInfo(int a, int b, out int v, int f);
  const string Look1 = @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
  static bool Clear { get { using (var k = Open(false, Look1)) return k == null || Convert.ToInt32(k.GetValue("EnableTransparency", 1)) != 0; } }
  static bool Moving { get { int v; return Prefix == "" && GetInfo(0x1042, 0, out v, 0) && v != 0; } }
  public static bool Plain { get { return !Clear && !Moving; } }
  public static void SetPlain(bool on) { using (var k = Make(false, Look1)) k.SetValue("EnableTransparency", on ? 0 : 1, RegistryValueKind.DWord); if (Prefix == "") SystemParametersInfo(0x1043, 0, (IntPtr)(on ? 0 : 1), 3); }

  /* ---- Dọn rác: chỉ file tạm của người dùng này, để yên từ 3 ngày trở lên ---- */
  static IEnumerable<string> Roots { get { return new[] { Temp, Dumps }.Where(d => Directory.Exists(d) && d.TrimEnd('\\').Length > 12 && (Prefix != "" || d.StartsWith(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), StringComparison.OrdinalIgnoreCase) || new DirectoryInfo(Path.GetFullPath(d)).FullName.IndexOf(@"\Local\Temp", StringComparison.OrdinalIgnoreCase) > 0)); } }
  static bool Old(FileSystemInfo f) { var t = DateTime.UtcNow.AddDays(-3); return f.LastWriteTimeUtc < t && f.CreationTimeUtc < t; }
  static long Sweep(DirectoryInfo d, bool delete, ref int files) {
    long n = 0; FileSystemInfo[] l; try { l = d.GetFileSystemInfos(); } catch (Exception) { return 0; }
    foreach (var x in l) try {
      if ((x.Attributes & FileAttributes.ReparsePoint) != 0) continue; var sub = x as DirectoryInfo; // lối tắt sang chỗ khác thì không theo
      if (sub != null) { bool old = Old(sub); n += Sweep(sub, delete, ref files); if (delete && old) try { sub.Delete(false); } catch (IOException) { } continue; }
      if (!Old(x)) continue; long size = ((FileInfo)x).Length; if (delete) x.Delete(); n += size; files++;
    } catch (Exception) { } // file đang có app dùng thì bỏ qua
    return n;
  }
  public static long Junk(bool delete, out int files) { files = 0; long n = 0; foreach (var r in Roots) n += Sweep(new DirectoryInfo(r), delete, ref files); return n; }
  [StructLayout(LayoutKind.Sequential, Pack = 8)] struct BIN { public int size; public long bytes, items; } [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHQueryRecycleBin(string p, ref BIN b); [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHEmptyRecycleBin(IntPtr h, string p, int f);
  public static long[] Bin() { var b = new BIN { size = Marshal.SizeOf(typeof(BIN)) }; return SHQueryRecycleBin(null, ref b) == 0 ? new[] { b.bytes, b.items } : new long[2]; }
  public static bool EmptyBin() { return SHEmptyRecycleBin(IntPtr.Zero, null, 7) == 0; }

  /* ---- Bộ nhớ dành cho WSL, ghi trong .wslconfig; các dòng khác giữ nguyên ---- */
  /** Số GB đang đặt, 0 là Windows tự chia. */
  public static int WslLimit() { string sec = ""; foreach (var x in WslLines()) { var t = x.Trim(); if (t.StartsWith("[")) sec = t.ToLowerInvariant(); else if (sec == "[wsl2]") { var m = Regex.Match(t, @"^memory\s*=\s*(\d+)\s*(GB|MB)", RegexOptions.IgnoreCase); if (m.Success) return m.Groups[2].Value.ToUpperInvariant() == "GB" ? int.Parse(m.Groups[1].Value) : Math.Max(1, int.Parse(m.Groups[1].Value) / 1024); } } return 0; }
  static string[] WslLines() { return File.Exists(WslFile) ? File.ReadAllLines(WslFile) : new string[0]; }
  public static void SetWslLimit(int gb) {
    var l = new List<string>(); string sec = ""; bool put = gb == 0; foreach (var x in WslLines()) { var t = x.Trim(); if (sec == "[wsl2]" && Regex.IsMatch(t, @"^memory\s*=", RegexOptions.IgnoreCase)) continue; l.Add(x); if (t.StartsWith("[")) { sec = t.ToLowerInvariant(); if (sec == "[wsl2]" && !put) { l.Add("memory=" + gb + "GB"); put = true; } } }
    if (!put) { l.Add("[wsl2]"); l.Add("memory=" + gb + "GB"); } if (File.Exists(WslFile)) File.Copy(WslFile, WslFile + ".cu", true); File.WriteAllLines(WslFile, l, new UTF8Encoding(false));
  }

  /* ---- Quyền quản trị: chỉ xin cho đúng việc cần, qua một lần chạy riêng ---- */
  public static bool IsAdmin { get { using (var w = WindowsIdentity.GetCurrent()) return new WindowsPrincipal(w).IsInRole(WindowsBuiltInRole.Administrator); } }
  static int Elevate(string args) { try { using (var p = Process.Start(new ProcessStartInfo(System.Reflection.Assembly.GetExecutingAssembly().Location, args) { UseShellExecute = true, Verb = "runas" })) { p.WaitForExit(); return p.ExitCode; } } catch (System.ComponentModel.Win32Exception e) { return e.NativeErrorCode; } }
  /** Tạo RAID. Trả về 0 khi xong, còn lại xem Disks.Why. */
  public static int Raid(string level, string name, string[] uids) { if (!Disks.Valid(level, name, uids)) return 2; return IsAdmin || Prefix != "" ? Disks.Make(level, name, uids) : Raise("--quyen raid " + level + " " + B64(name) + " " + B64(string.Join("|", uids))); }
  static string B64(string s) { return Convert.ToBase64String(Encoding.UTF8.GetBytes(s)); } static string Un64(string s) { return Encoding.UTF8.GetString(Convert.FromBase64String(s)); }
  /** Phần chạy với quyền quản trị: --quyen raid <kiểu> <tên> <các ổ>, --quyen dichvu tat|bat, --quyen khoidong <loại> <tên base64> tat|bat. */
  public static int Helper(string[] a) {
    if (!IsAdmin) return 5; if (a.Length == 5 && a[1] == "raid") try { var ids = Un64(a[4]).Split('|'); return Disks.Valid(a[2], Un64(a[3]), ids) ? Disks.Make(a[2], Un64(a[3]), ids) : 2; } catch (Exception) { return 1; } bool on = a[a.Length - 1] == "bat"; if (!on && a[a.Length - 1] != "tat") return 2;
    try { if (a.Length == 3 && a[1] == "dichvu") return SpareNow(!on) == 0 ? 0 : 1; if (a.Length == 5 && a[1] == "khoidong" && new[] { "Run", "Run32", "StartupFolder" }.Contains(a[2])) { SetBoot(new Boot { Machine = true, Kind = a[2], Name = Encoding.UTF8.GetString(Convert.FromBase64String(a[3])) }, on); return 0; } } catch (Exception) { return 1; } return 2;
  }
}
}
