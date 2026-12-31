using System;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("FixNhanh Máy Chủ")]
[assembly: AssemblyProduct("FixNhanh Máy Chủ")]
[assembly: AssemblyDescription("Bật tắt và trông trang S3 chạy trong WSL")]
[assembly: AssemblyCompany("FixNhanh")]
[assembly: AssemblyVersion("1.8.1.0")]
[assembly: AssemblyFileVersion("1.8.1.0")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.7.2", FrameworkDisplayName = ".NET Framework 4.7.2")]

namespace FixNhanh {
static class App {
  public const string Name = "FixNhanh Máy Chủ", Id = "FixNhanhMayChu", Agent = "FixNhanh-MayChu/1.8.1", Version = "1.8.1", About = "Bật tắt và trông trang S3 chạy trong WSL", StillOpen = "FixNhanh Máy Chủ đang mở. Hãy thoát app ở biểu tượng cạnh đồng hồ rồi thử lại.",
    Removing = "Gỡ FixNhanh Máy Chủ? Trang S3 và dữ liệu trong WSL vẫn được giữ, nhưng trang có thể tự tắt vì không còn app giữ cho chạy.", Intro = "Xem trang S3 còn chạy không, bật tắt, sao lưu, giữ trang chạy khi không mở cửa sổ Ubuntu, làm nhẹ Windows, xem ổ đĩa và RAID, theo dõi, khám lỗi. Cài trên máy đang chạy trang.", Site = "", Goes = "";
  public static readonly string[] Data = { "cau-hinh.json", "may-chu.json", "theo-doi.json" }; public static readonly string Offline = "Không kết nối được."; public static readonly bool Auto = true;
  public static string Home { get { return Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments); } }
}
static class Native {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int RegisterWindowMessage(string s);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, string l);
  /** Chữ mờ gợi ý trong ô trống. */ public static void Hint(TextBox t, string s) { t.HandleCreated += (o, e) => SendMessage(t.Handle, 0x1501, (IntPtr)1, s); if (t.IsHandleCreated) SendMessage(t.Handle, 0x1501, (IntPtr)1, s); }
  [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint f);
  /** Giữ máy thức khi app còn mở. Thoát app là Windows trở lại như cũ. Màn hình vẫn tắt bình thường. */
  public static void Awake(bool on) { SetThreadExecutionState(on ? 0x80000001 : 0x80000000); }
}
static class Program {
  public static readonly int Wake = Native.RegisterWindowMessage("FixNhanhMayChu.Wake"), Quit = Native.RegisterWindowMessage("FixNhanhMayChu.Quit");
  const string Lock = @"Local\FixNhanhMayChu";
  public static bool Running() { bool made; using (var m = new Mutex(false, Lock, out made)) return !made; }
  [STAThread] static int Main(string[] a) {
    Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false); Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
    Application.ThreadException += (s, e) => Ui.Error("Có lỗi: " + e.Exception.Message); Dlg.NewButton = () => new Pill();
    if (a.Length > 1 && a[0] == "--quyen") return Tune.Helper(a);
    if (a.Contains("--go-cai-dat")) return Setup.Uninstall(a.Contains("--im-lang"));
    if (a.Contains("--nang-cap")) return Updates.Replace();
    if (a.Contains("--cai-dat-ngay")) return Setup.Silent(false);
    if (!Setup.Installed && !a.Contains("--chay-thu")) using (var f = new SetupForm()) { if (f.ShowDialog() != DialogResult.Retry) return 0; }
    bool made;
    using (var m = new Mutex(true, Lock, out made)) {
      if (!made) { Native.PostMessage((IntPtr)0xffff, Wake, IntPtr.Zero, IntPtr.Zero); return 0; }
      Config.Load(); Application.Run(new MainForm(a.Contains("--khoi-dong"))); GC.KeepAlive(m);
    }
    return 0;
  }
}
}
