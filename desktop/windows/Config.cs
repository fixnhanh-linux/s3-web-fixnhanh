using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace FixNhanh {
class Link { public string Url, Token, Manage, Name; public DateTime At, Expires; }
/** Một khoá S3 người dùng chọn cho máy này nhớ. Secret do Windows mã hoá. */
class Seat { public string Url = "", Key = "", Secret = "", Bucket = "", Region = ""; }
class Config {
  public string Server = "", Folder = "", Format = "png", Session = "", Email = "";
  public int Quality = 90, Hours = 72, After = 3, Ver = 0; // After: 0 mở trình sửa, 1 chép vào clipboard, 2 gửi lấy link, 3 hiện nút tại vùng chọn
  public bool AutoSave = true, AutoCopy = true, Cursor = false, Sound = false, Peek = true, Grid = false, DriveOn = false; public string Tab = "tin"; public string DriveLetter = "", DriveStore = "", DriveKey = ""; public int DrivePort = 0;
  public string S3Url = "", S3Key = "", S3Secret = "", S3Bucket = "", S3Region = ""; public bool S3Last = false; public int Lanes = 3, Speed = 0; public List<string> S3Pins = new List<string>(); public List<Seat> S3Saved = new List<Seat>(); // app Kho nối thẳng tới S3; S3Secret được Windows mã hoá; Speed: KB mỗi giây, 0 là không giới hạn
  public string KeyRegion = "PrintScreen", KeyFull = "Ctrl+PrintScreen", KeyWindow = "Ctrl+Shift+PrintScreen", KeyScroll = "Ctrl+Alt+PrintScreen", KeyLink = "Ctrl+Alt+U", KeyColor = "";
  public int Color = System.Drawing.Color.FromArgb(230, 57, 70).ToArgb(), Width = 4;

  public static string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), App.Id);
  static string FilePath { get { return Path.Combine(Dir, "cau-hinh.json"); } }
  static string LinksPath { get { return Path.Combine(Dir, "lien-ket.json"); } }
  public static Config Now = new Config();

  public static T Read<T>(string p) where T : class {
    try { return new JavaScriptSerializer { MaxJsonLength = 50000000 }.Deserialize<T>(System.IO.File.ReadAllText(p, Encoding.UTF8)); } catch { return null; }
  }
  static readonly object pen = new object();
  public static void Write(string p, object o) { lock (pen) WriteNow(p, o); }
  static void WriteNow(string p, object o) {
    Directory.CreateDirectory(Dir);
    var tmp = p + ".tmp";
    System.IO.File.WriteAllText(tmp, new JavaScriptSerializer { MaxJsonLength = 50000000 }.Serialize(o), Encoding.UTF8);
    if (System.IO.File.Exists(p)) System.IO.File.Replace(tmp, p, null); else System.IO.File.Move(tmp, p);
  }
  public static void Load() {
    Now = Read<Config>(FilePath) ?? new Config();
    if (Now.Ver < 2) { if (Now.After == 0) Now.After = 3; Now.Ver = 2; } // bản 1.0 chưa có cách mới
    if (string.IsNullOrEmpty(Now.Server)) Now.Server = Embedded() ?? "http://localhost:8088";
    if (string.IsNullOrEmpty(Now.Folder)) Now.Folder = App.Home;
  }
  /** App tải từ trang nào thì luôn dùng trang đó, kể cả khi máy còn nhớ địa chỉ cũ. */
  public static void Stick(string exe = null) { var s = Embedded(exe); if (string.IsNullOrEmpty(s) || s == Now.Server) return; Now.Server = s; if (Now.Session != "s3") Now.SetSession(null); Now.Save(); }
  public void Save() { Write(FilePath, this); }
  public static List<Link> Links() { return Read<List<Link>>(LinksPath) ?? new List<Link>(); }
  public static void SaveLinks(List<Link> l) { if (l.Count > 500) l.RemoveRange(500, l.Count - 500); Write(LinksPath, l); }
  public static void AddLink(Link k) { var l = Links(); l.Insert(0, k); SaveLinks(l); }

  /** Web gắn địa chỉ của nó vào cuối file .exe khi cho tải, nên app cài xong là biết gửi về đâu. */
  public static string Embedded(string exe = null) {
    try {
      using (var f = System.IO.File.OpenRead(exe ?? Assembly.GetExecutingAssembly().Location)) {
        int n = (int)Math.Min(600, f.Length); f.Seek(-n, SeekOrigin.End);
        var b = new byte[n]; int got = 0, r; while (got < n && (r = f.Read(b, got, n - got)) > 0) got += r;
        var s = Encoding.UTF8.GetString(b); int i = s.LastIndexOf("\nFIXNHANH-URL:", StringComparison.Ordinal);
        if (i < 0) return null;
        return CleanUrl(s.Substring(i + 14).Trim());
      }
    } catch { return null; }
  }
  public static string CleanUrl(string s) {
    s = (s ?? "").Trim().TrimEnd('/');
    if (s.Length > 0 && s.IndexOf("://", StringComparison.Ordinal) < 0) s = "https://" + s;
    Uri u; if (!Uri.TryCreate(s, UriKind.Absolute, out u) || (u.Scheme != "http" && u.Scheme != "https")) return null;
    return u.GetLeftPart(UriPartial.Authority);
  }
  // Phiên đăng nhập được Windows mã hoá, chỉ tài khoản Windows này đọc được. Không bao giờ lưu mật khẩu.
  public static string Seal(string s) { return Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(s), null, DataProtectionScope.CurrentUser)); }
  public static string Unseal(string s) { try { return string.IsNullOrEmpty(s) ? null : Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(s), null, DataProtectionScope.CurrentUser)); } catch { return null; } }
  public void SetSession(string sid) { S3Secret = ""; Session = string.IsNullOrEmpty(sid) ? "" : Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(sid), null, DataProtectionScope.CurrentUser)); }
  public string GetSession() { try { return Session == "" ? null : Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(Session), null, DataProtectionScope.CurrentUser)); } catch { return null; } }
}
/** Phím tắt dạng chữ, ví dụ Ctrl+Shift+PrintScreen. */
static class Hot {
  public static bool Parse(string s, out uint mod, out uint vk) {
    mod = 0x4000; vk = 0; // không lặp khi giữ phím
    foreach (var p in (s ?? "").Split(new[] { '+' }, StringSplitOptions.RemoveEmptyEntries)) {
      if (p == "Ctrl") mod |= 2; else if (p == "Shift") mod |= 4; else if (p == "Alt") mod |= 1; else if (p == "Win") mod |= 8;
      else { Keys k; if (!Enum.TryParse(p, out k)) return false; vk = (uint)k; }
    }
    return vk != 0;
  }
  public static string Text(Keys k) {
    var c = k & Keys.KeyCode;
    if (c == Keys.ControlKey || c == Keys.ShiftKey || c == Keys.Menu || c == Keys.LWin || c == Keys.RWin || c == Keys.None) return null;
    var s = ((k & Keys.Control) != 0 ? "Ctrl+" : "") + ((k & Keys.Shift) != 0 ? "Shift+" : "") + ((k & Keys.Alt) != 0 ? "Alt+" : "");
    // Phím thường phải đi kèm Ctrl hoặc Alt, nếu không sẽ không gõ chữ được ở app khác.
    if (!s.Contains("Ctrl") && !s.Contains("Alt") && !(c >= Keys.F1 && c <= Keys.F24) && c != Keys.PrintScreen && c != Keys.Pause) return null;
    return s + (c == Keys.PrintScreen ? "PrintScreen" : c.ToString());
  }
}
}
