using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("FixNhanh Kho")]
[assembly: AssemblyProduct("FixNhanh Kho")]
[assembly: AssemblyDescription("Duyệt kho lưu trữ, kéo thả và tải file")]
[assembly: AssemblyCompany("FixNhanh")]
[assembly: AssemblyVersion("1.9.3.0")]
[assembly: AssemblyFileVersion("1.9.3.0")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.7.2", FrameworkDisplayName = ".NET Framework 4.7.2")]

namespace FixNhanh {
static class App {
  public const string Name = "FixNhanh Kho", Id = "FixNhanhKho", Agent = "FixNhanh-Kho/1.9", Version = "1.9.3", About = "Duyệt kho lưu trữ, kéo thả và tải file", StillOpen = "FixNhanh Kho đang mở. Hãy đóng app rồi thử lại.",
    Removing = "Gỡ FixNhanh Kho khỏi máy? File trong kho và file đã tải về vẫn được giữ.", Intro = "Duyệt kho lưu trữ, kéo thả file lên và tải file về.", Site = "ở hộp đăng nhập.", Goes = "Kho của trang: ";
  public static readonly string[] Data = { "cau-hinh.json", "dang-gui.txt", "viec-do.json" }; public static readonly string Offline = "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại."; public static readonly bool Auto = false;
  [DllImport("shell32.dll")] static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id, uint f, IntPtr t, out IntPtr p);
  /** Thư mục Tải xuống của Windows, kể cả khi người dùng đã dời sang ổ khác. */
  public static string Home { get { IntPtr p; if (SHGetKnownFolderPath(new Guid("374DE290-123F-4565-9164-39C4925E467B"), 0, IntPtr.Zero, out p) != 0) return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads"); var s = Marshal.PtrToStringUni(p); Marshal.FreeCoTaskMem(p); return s; } }
}
static class Native {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int RegisterWindowMessage(string s);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowScrollBar(IntPtr h, int bar, bool on);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)] public static extern int SetWindowTheme(IntPtr h, string app, string id);
  [DllImport("user32.dll", EntryPoint = "SendMessageW")] static extern IntPtr SendRaw(IntPtr h, int m, IntPtr w, IntPtr l);
  /** Khoảng cách giữa các ô khi xem dạng lưới. */
  public static void IconSpacing(ListView l, int x, int y) { SendRaw(l.Handle, 0x1035, IntPtr.Zero, (IntPtr)((y << 16) | x)); }
  [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)] public static extern int StrCmpLogicalW(string a, string b);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct LVITEM { public int mask, iItem, iSubItem, state, stateMask; public IntPtr text; public int cch, image; public IntPtr p; public int indent, group, cols; public IntPtr puCols, piFmt; public int iGroup; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, ref LVITEM i);
  /** Đặt trạng thái cho một dòng (hoặc -1: mọi dòng) của danh sách ảo. 2 = chọn, 8 = tô sáng khi kéo qua. */
  public static void RowState(ListView l, int row, int bit, bool on) { var i = new LVITEM { stateMask = bit, state = on ? bit : 0 }; SendMessage(l.Handle, 0x102B, (IntPtr)row, ref i); }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SHFILEINFO { public IntPtr hIcon; public int iIcon; public uint attr; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)] public string type; }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SHGetFileInfo(string p, uint attr, ref SHFILEINFO i, int size, uint flags);
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);
  /** Biểu tượng và tên loại mà Windows đang dùng cho phần mở rộng này. */
  public static System.Drawing.Bitmap FileIcon(string name, bool folder, out string type, bool big = false) {
    var i = new SHFILEINFO(); SHGetFileInfo(name, folder ? 0x10u : 0x80u, ref i, Marshal.SizeOf(typeof(SHFILEINFO)), 0x100 | 0x400 | 0x10 | (big || Ui.Scale > 1.05f ? 0u : 1u)); type = i.type ?? "";
    if (i.hIcon == IntPtr.Zero) return new System.Drawing.Bitmap(16, 16); using (var ic = System.Drawing.Icon.FromHandle(i.hIcon)) { var b = ic.ToBitmap(); DestroyIcon(i.hIcon); return b; }
  }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool MoveFileExW(string a, string b, int f);
  public static void Replace(string from, string to) { if (!MoveFileExW(from, to, 1)) throw new IOException(new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()).Message); }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFileW(string p, uint access, uint share, IntPtr sec, uint how, uint flags, IntPtr t);
  /** Đánh dấu file tải từ mạng, như trình duyệt vẫn làm, để Windows cảnh báo khi mở file chạy được. */
  public static void MarkWeb(string p) { try { using (var h = CreateFileW(p + ":Zone.Identifier", 0x40000000, 0, IntPtr.Zero, 2, 0x80, IntPtr.Zero)) if (!h.IsInvalid) using (var s = new FileStream(h, FileAccess.Write)) { var b = System.Text.Encoding.ASCII.GetBytes("[ZoneTransfer]\r\nZoneId=3\r\n"); s.Write(b, 0, b.Length); } } catch { } }
}
static class Program {
  public static readonly int Wake = Native.RegisterWindowMessage("FixNhanhKho.Wake"), Quit = Native.RegisterWindowMessage("FixNhanhKho.Quit");
  const string Lock = @"Local\FixNhanhKho";
  public static bool Running() { bool made; using (var m = new Mutex(false, Lock, out made)) return !made; }
  [STAThread] static int Main(string[] a) {
    Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
    Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
    Application.ThreadException += (s, e) => Ui.Error("Có lỗi: " + e.Exception.Message);
    if (a.Contains("--go-cai-dat")) return Setup.Uninstall(a.Contains("--im-lang"));
    if (a.Contains("--nang-cap")) return KhoUpdate.Replace();
    if (a.Contains("--cai-dat-ngay")) return Setup.Silent(true);
    if (!Setup.Installed && !a.Contains("--chay-thu")) using (var f = new SetupForm()) { if (f.ShowDialog() != DialogResult.Retry) return 0; }
    bool made;
    using (var m = new Mutex(true, Lock, out made)) {
      if (!made) { Native.PostMessage((IntPtr)0xffff, Wake, IntPtr.Zero, IntPtr.Zero); return 0; } // đang mở rồi: đưa cửa sổ đó lên
      Config.Load(); Config.Stick(); S3.Ready(); System.Net.ServicePointManager.DefaultConnectionLimit = 24; Application.Run(new KhoForm(a.Contains("--khoi-dong"))); GC.KeepAlive(m);
    }
    return 0;
  }
}
}
