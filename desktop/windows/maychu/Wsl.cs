using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Threading.Tasks;

namespace FixNhanh {
/** Lựa chọn của người dùng, giữ qua các lần mở. */
class Prefs {
  public bool On = true, Awake = true, Night, NetOff; public string Distro = "", Folder = ""; public string Key = "", Told = "", At = "03:00", CopyTo = "", OutTo = ""; public bool Copy, OutSent, OutStore; public int Keep = 7; public long VpsBackup = 0; public long Backup = 0; // lần sao lưu gần nhất bấm trong app, tính theo Ticks
  static string File1 { get { return Path.Combine(Config.Dir, "may-chu.json"); } }
  public static Prefs Load() { var p = Config.Read<Prefs>(File1) ?? new Prefs(); if (!System.Text.RegularExpressions.Regex.IsMatch(p.At ?? "", "^([01]\\d|2[0-3]):00$")) p.At = "03:00"; if (p.Keep < 1 || p.Keep > 999) p.Keep = 7; p.CopyTo = p.CopyTo ?? ""; p.OutTo = p.OutTo ?? ""; return p; }
  public void Save() { Config.Write(File1, this); }
}
class Part { public string Id, State, Health; }
/** Ảnh chụp tình trạng máy chủ tại một thời điểm. */
class Status {
  public bool Site, Local, Tunnel, Auto; public bool? Net; public string Url = "", Error, Web = "0.0", Want, Job; public DateTime Backup; public long MemUsed, MemAll, DiskUsed, DiskAll; public readonly List<Part> Parts = new List<Part>();
  public bool Up(string id) { var p = Parts.FirstOrDefault(x => x.Id == id); return p != null && p.State == "running"; }
  public bool Public { get { return Url.StartsWith("https://"); } }
}
/** Mọi việc với WSL. Lệnh được gửi qua ống vào của bash, nên dấu nháy và khoảng trắng không bị Windows cắt nhầm. */
static class Wsl {
  public static string Exe = Path.Combine(Environment.SystemDirectory, "wsl.exe");
  public class Result { public int Code; public string Text; public bool Ok { get { return Code == 0; } } }
  static Process Make(string args) {
    var i = new ProcessStartInfo(Exe, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
    i.EnvironmentVariables["WSL_UTF8"] = "1"; return new Process { StartInfo = i };
  }
  static Result Run(string args, string input, int seconds, Action<string> line) {
    using (var p = Make(args)) {
      var all = new StringBuilder(); DataReceivedEventHandler got = (s, e) => { if (e.Data == null) return; var t = e.Data.Replace("\0", ""); lock (all) all.Append(t).Append('\n'); if (line != null) line(t); };
      p.OutputDataReceived += got; p.ErrorDataReceived += got;
      try { p.Start(); } catch (Exception e) { return new Result { Code = -1, Text = e.Message }; }
      p.BeginOutputReadLine(); p.BeginErrorReadLine();
      try { if (input != null) { var b = new UTF8Encoding(false).GetBytes(input); p.StandardInput.BaseStream.Write(b, 0, b.Length); } p.StandardInput.Close(); } catch (IOException) { }
      if (!p.WaitForExit(seconds * 1000)) { try { p.Kill(); } catch { } return new Result { Code = -2, Text = "Quá lâu không thấy trả lời." }; }
      p.WaitForExit(); lock (all) return new Result { Code = p.ExitCode, Text = all.ToString() };
    }
  }
  /** Bọc trong hàm để bash đọc hết rồi mới chạy, lệnh con không nuốt mất phần sau. */
  public static Task<Result> Bash(string distro, string script, int seconds, Action<string> line = null) {
    return Task.Run(() => Run("-d " + distro + " -u root --exec bash -s", "viec() {\n" + script.Replace("\r", "") + "\n}\nviec </dev/null\nexit $?\n", seconds, line));
  }
  public static string Quote(string s) { return "'" + s.Replace("'", "'\\''") + "'"; }
  /** C:\Thư mục\a.sh thành /mnt/c/Thư mục/a.sh. Ổ mạng thì WSL không thấy: trả về null. */
  public static string PathOf(string p) { p = Path.GetFullPath(p); return p.Length > 2 && p[1] == ':' && char.IsLetter(p[0]) ? "/mnt/" + char.ToLowerInvariant(p[0]) + p.Substring(2).Replace('\\', '/') : null; }
  static string[] Names(Result r) { return !r.Ok ? new string[0] : r.Text.Split('\n').Select(x => x.Trim()).Where(x => x != "" && x.All(c => char.IsLetterOrDigit(c) || c == '-' || c == '.' || c == '_') && !x.StartsWith("docker-desktop")).ToArray(); }
  /** Chỉ hỏi, không làm WSL bật lên. */
  public static Task<bool> Running(string distro) { return Task.Run(() => Names(Run("-l --running -q", null, 20, null)).Contains(distro)); }
  /** Bản Linux nào có cài trang. null: chưa có bản nào; "": có Linux nhưng chưa cài trang. */
  public static async Task<string> Find(string last) {
    var l = await Task.Run(() => Names(Run("-l -q", null, 20, null))); if (l.Length == 0) return null;
    foreach (var d in l.OrderByDescending(x => x == last).ThenByDescending(x => x.StartsWith("Ubuntu"))) if ((await Bash(d, "test -x /usr/local/bin/fixnhanh", 60)).Ok) return d;
    return "";
  }
  const string Ask = @"
cd ""$(sed -n 's/^cd ""\(.*\)"" ||.*/\1/p' /usr/local/bin/fixnhanh | head -1)"" || return 1
g() { sed -n ""s/^$1=//p"" .env | tail -1 | tr -d '\r'; }
echo ""url=$(g APP_URL)""
case "",$(g COMPOSE_PROFILES),"" in *,tunnel,*) echo tunnel=1 ;; esac
echo ""web=$(sed -n 's/.*""version"" *: *""\([0-9.]*\)"".*/\1/p' server/version.json 2>/dev/null)""
docker compose exec -T app sh -c 'cd data/cap-nhat 2>/dev/null && touch song && echo want=$(head -c 40 yeu-cau 2>/dev/null) && echo ""job=$(head -c 400 viec 2>/dev/null)""' 2>/dev/null
docker compose ps -a --format '{{.Service}}|{{.State}}|{{.Health}}' 2>/dev/null | sed 's/^/part=/'
curl -fsS -m 5 ""http://127.0.0.1:$(p=$(g PORT); echo ""${p:-8088}"")/healthz"" 2>/dev/null | grep -q '""ok"":true' && echo local=1
free -m | awk '/^Mem/{print ""mem="" $3 ""|"" $2}'
df -Pm . | awk 'NR==2{print ""disk="" $3 ""|"" $3+$4}'
systemctl is-active -q fixnhanh-backup.timer 2>/dev/null && echo auto=1
f=$(ls -t /var/backups/fixnhanh/fixnhanh-*.tar.gz /var/backups/fixnhanh/tu-dong/fixnhanh-*.tar.gz 2>/dev/null | head -1)
[ -z ""$f"" ] || echo ""backup=$(date -r ""$f"" +%s)""
echo site=1";
  public static async Task<Status> Look(string distro) {
    var r = await Bash(distro, Ask, 60); var s = new Status(); Func<string, long[]> two = v => v.Split('|').Select(x => { long n; long.TryParse(x, out n); return n; }).Concat(new long[2]).ToArray();
    foreach (var x in r.Text.Split('\n')) {
      int i = x.IndexOf('='); if (i < 1) continue; var v = x.Substring(i + 1).Trim();
      switch (x.Substring(0, i)) {
        case "site": s.Site = true; break; case "url": s.Url = v; break; case "tunnel": s.Tunnel = true; break; case "local": s.Local = true; break; case "web": if (v != "") s.Web = v; break; case "want": if (v != "") s.Want = v; break; case "job": if (v != "") s.Job = v; break; case "auto": s.Auto = true; break;
        case "part": var p = v.Split('|'); if (p.Length == 3) s.Parts.Add(new Part { Id = p[0], State = p[1], Health = p[2] }); break;
        case "mem": var m = two(v); s.MemUsed = m[0]; s.MemAll = m[1]; break; case "disk": var d = two(v); s.DiskUsed = d[0]; s.DiskAll = d[1]; break;
        case "backup": long t; if (long.TryParse(v, out t)) s.Backup = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(t).ToLocalTime(); break;
      }
    }
    if (!s.Site) s.Error = r.Text.Trim(); else if (s.Public) s.Net = await Task.Run(() => Reach(s.Url)); return s;
  }
  /** Vào thử bằng tên miền, đi vòng qua Internet như khách. */
  static bool Reach(string url) {
    try {
      ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; var q = (HttpWebRequest)WebRequest.Create(url + "/healthz"); q.Timeout = q.ReadWriteTimeout = 12000; q.UserAgent = App.Agent; q.AllowAutoRedirect = false; q.CachePolicy = new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
      using (var a = q.GetResponse()) using (var t = new StreamReader(a.GetResponseStream())) { var b = new char[200]; int n = t.Read(b, 0, 200); return new string(b, 0, n).Contains("\"ok\":true"); }
    } catch { return false; }
  }
  /** Chuyển cả bản Linux sang thư mục khác bằng lệnh có sẵn của WSL. */
  public static async Task<Result> Move(string distro, string dir) { await Task.Run(() => Run("--terminate " + distro, null, 60, null)); return await Task.Run(() => Run("--manage " + distro + " --move \"" + dir + "\"", null, 24 * 3600, null)); }
  /** Tắt hẳn WSL, để mức bộ nhớ mới có tác dụng. */ public static Task<bool> Shutdown() { return Task.Run(() => Run("--shutdown", null, 60, null).Ok); }
  /** Một lệnh chờ sẵn trong Linux để WSL không tự tắt. App thoát thì ống đóng và lệnh tự dừng, không để lại gì. */
  static Process held; static string heldBy;
  public static bool Held { get { return held != null && !held.HasExited; } }
  public static bool Hold(string distro) {
    if (Held && heldBy == distro) return true; Release();
    try { held = Make("-d " + distro + " --exec cat"); held.Start(); held.BeginOutputReadLine(); held.BeginErrorReadLine(); heldBy = distro; return true; } catch (Exception) { held = null; return false; }
  }
  public static void Release() { if (held == null) return; try { held.StandardInput.Close(); if (!held.WaitForExit(1500)) held.Kill(); } catch { } held.Dispose(); held = null; }
}
}
