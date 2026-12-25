using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace FixNhanh {
/** Một thư mục được theo dõi. Server và Email ghi lại lúc thêm, để đổi tài khoản không gửi nhầm sang kho người khác. */
class BackupFolder { public string Id, Path, Bucket, Prefix, Server, Email; public bool Verify; }
class BackupList { public bool Paused; public List<BackupFolder> Folders = new List<BackupFolder>(); }

/** Sao lưu một chiều: file mới và file vừa sửa được đẩy lên kho. Xoá trên máy KHÔNG xoá trên kho. */
static class Backup {
  public static int Settle = 4, Every = 15 * 60, Workers = 3; // giây; bài kiểm tra rút ngắn lại
  class Job { public Watch W; public string Rel; public DateTime Next; public int Tries; }
  public class Watch {
    public BackupFolder F; public string Note; public int Seen, Cloud; public long Sent; public bool Scanned, Rescan = true;
    internal readonly Dictionary<string, string> Done = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase); // đường dẫn → "cỡ|giờ sửa"
    internal readonly HashSet<string> Queued = new HashSet<string>(StringComparer.OrdinalIgnoreCase), Running = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    internal readonly Dictionary<string, string> Bad = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    internal FileSystemWatcher Ears; internal bool Gone;
    internal string Book { get { return Path.Combine(Config.Dir, "sao-luu-" + F.Id + ".txt"); } }
  }
  static readonly object Gate = new object();
  static readonly List<Watch> watches = new List<Watch>(); static readonly Queue<Job> ready = new Queue<Job>(); static readonly List<Job> later = new List<Job>();
  static readonly HashSet<string> open = new HashSet<string>(); static readonly List<Thread> threads = new List<Thread>();
  static BackupList list = new BackupList(); static volatile bool stop; static DateTime holdUntil; static string hold, told;
  public static string Current; public static int Percent; public static Action<string, string> Tell;

  static string ListPath { get { return Path.Combine(Config.Dir, "sao-luu.json"); } }
  static string OpenPath { get { return Path.Combine(Config.Dir, "sao-luu-do.txt"); } }
  public static bool Paused { get { return list.Paused; } set { lock (Gate) { list.Paused = value; Config.Write(ListPath, list); } } }
  public static List<Watch> All() { lock (Gate) return watches.ToList(); }
  public static bool Mine(BackupFolder f) { var c = Config.Now; return c.Session != "" && f.Server == c.Server && string.Equals(f.Email, c.Email, StringComparison.OrdinalIgnoreCase); }

  /* ---- Bắt đầu, thêm, bỏ ---- */
  public static void Start() {
    list = Config.Read<BackupList>(ListPath) ?? new BackupList(); stop = false;
    foreach (var f in list.Folders) lock (Gate) watches.Add(Load(f));
    Go(Scanner); for (int i = 0; i < Workers; i++) Go(Worker);
  }
  static void Go(ThreadStart a) { var t = new Thread(a) { IsBackground = true, Priority = ThreadPriority.BelowNormal }; threads.Add(t); t.Start(); }
  public static void Stop() { stop = true; var end = DateTime.UtcNow.AddSeconds(5); foreach (var t in threads) { var left = end - DateTime.UtcNow; t.Join(left > TimeSpan.Zero ? left : TimeSpan.Zero); } threads.Clear(); lock (Gate) { foreach (var w in watches) if (w.Ears != null) w.Ears.Dispose(); watches.Clear(); ready.Clear(); later.Clear(); } }
  static Watch Load(BackupFolder f) {
    var w = new Watch { F = f };
    try { // sổ ghi thêm từng dòng, dòng sau đè dòng trước; mất điện giữa chừng chỉ hỏng dòng cuối
      if (File.Exists(w.Book)) {
        int lines = 0; foreach (var l in File.ReadLines(w.Book, Encoding.UTF8)) { lines++; var p = l.Split(new[] { '|' }, 3); long a, b; if (p.Length == 3 && long.TryParse(p[0], out a) && long.TryParse(p[1], out b)) w.Done[p[2]] = p[0] + "|" + p[1]; }
        if (lines > w.Done.Count * 2 + 100) { File.WriteAllLines(w.Book + ".tmp", w.Done.Select(k => k.Value + "|" + k.Key), Encoding.UTF8); File.Delete(w.Book); File.Move(w.Book + ".tmp", w.Book); }
        else if (lines > 0) File.AppendAllText(w.Book, "\n", Encoding.UTF8);
      }
    } catch { }
    return w;
  }
  static void Remember(Watch w, string rel, string mark) { lock (Gate) { if (w.Gone) return; w.Done[rel] = mark; try { File.AppendAllText(w.Book, mark + "|" + rel + "\n", new UTF8Encoding(false)); } catch { } } }
  /** Lý do không theo dõi được thư mục này, null là được. */
  public static string Refuse(string path) {
    string p; try { p = Real(path); } catch { return "Đường dẫn không hợp lệ."; }
    if (!Directory.Exists(p)) return "Không tìm thấy thư mục này.";
    foreach (var s in new[] { Environment.SpecialFolder.Windows, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 }) { var x = Slash(Environment.GetFolderPath(s)); if (x.Length > 3 && (In(p, x) || In(x, p))) return "Đây là ổ hoặc thư mục hệ thống. Hãy chọn thư mục chứa tài liệu của bạn."; }
    if (In(Real(Config.Dir), p) || In(p, Real(Config.Dir))) return "Thư mục này chứa dữ liệu của app. Hãy chọn thư mục cụ thể hơn.";
    lock (Gate) foreach (var w in watches) if (In(p, Real(w.F.Path)) || In(Real(w.F.Path), p)) return "Thư mục này trùng hoặc lồng với thư mục đang sao lưu: " + w.F.Path;
    return null;
  }
  static string Slash(string p) { return p.TrimEnd('\\') + "\\"; }
  /** Đủ và không viết tắt kiểu TAILIE~1, để so được hai đường dẫn. */
  static string Real(string p) { return Slash(Path.GetFullPath(p)); }
  static bool In(string child, string parent) { return child.StartsWith(parent, StringComparison.OrdinalIgnoreCase); }
  /** old = false: file đang có được coi như đã xong, chỉ gửi file mới và file sửa sau này. */
  public static void Add(BackupFolder f, bool old) {
    f.Path = Path.GetFullPath(f.Path);
    f.Id = Guid.NewGuid().ToString("N").Substring(0, 12); f.Server = Config.Now.Server; f.Email = Config.Now.Email; var w = new Watch { F = f };
    if (!old) { Directory.CreateDirectory(Config.Dir); using (var s = new StreamWriter(w.Book, false, new UTF8Encoding(false))) Walk(w, f.Path, "", (rel, mark) => { w.Done[rel] = mark; s.Write(mark + "|" + rel + "\n"); }); w.Cloud = 0; }
    lock (Gate) { list.Folders.Add(f); Config.Write(ListPath, list); watches.Add(w); }
  }
  public static void Remove(Watch w) { lock (Gate) { w.Gone = true; if (w.Ears != null) w.Ears.Dispose(); watches.Remove(w); list.Folders.Remove(w.F); Config.Write(ListPath, list); try { File.Delete(w.Book); } catch { } } }
  /** Quét lại và thử lại ngay các file đang lỗi. */
  public static void Now() { lock (Gate) { hold = null; told = null; holdUntil = DateTime.MinValue; foreach (var j in later) { j.Next = DateTime.MinValue; j.Tries = 0; } foreach (var w in watches) w.Rescan = true; } }
  public static string State(Watch w) {
    lock (Gate) {
      if (!Mine(w.F)) return Config.Now.Session == "" ? "Cần đăng nhập" : "Dừng: thuộc tài khoản " + w.F.Email;
      if (list.Paused) return "Đang tạm dừng"; if (w.Note != null) return w.Note; if (hold != null) return hold; if (!w.Scanned) return "Đang tìm file";
      int bad = w.Bad.Count, left = Math.Max(0, w.Queued.Count + w.Running.Count - bad);
      return (left > 0 ? "Còn " + left.ToString("N0") + " file" : "Đã sao lưu " + w.Done.Count.ToString("N0") + " file") + (bad > 0 ? ", " + bad + " file chưa gửi được" : "");
    }
  }
  public static List<KeyValuePair<string, string>> Problems(Watch w) { lock (Gate) return w.Bad.OrderBy(k => k.Key).ToList(); }

  /* ---- Tìm file ---- */
  static string Full(Watch w, string rel) { return Files.Long(Slash(w.F.Path) + rel); }
  public static bool Skip(string name) {
    var n = name.ToLowerInvariant(); return n.StartsWith("~$") || n.StartsWith(".~lock.") || n == "desktop.ini" || n == "thumbs.db" || n == ".ds_store" || new[] { ".tmp", ".temp", ".crdownload", ".part", ".partial", ".download" }.Any(n.EndsWith);
  }
  static string Mark(FileInfo f) { return f.Length + "|" + f.LastWriteTimeUtc.Ticks; }
  static bool Hidden(FileAttributes a) { return (a & (FileAttributes.Hidden | FileAttributes.System)) != 0; }
  /** File OneDrive chỉ nằm trên mây: đọc sẽ kéo cả file về máy, nên bỏ qua. */
  static bool CloudOnly(FileAttributes a) { return ((int)a & (0x400000 | 0x1000)) != 0; }
  static bool Walk(Watch w, string root, string sub, Action<string, string> found) {
    bool all = true; var todo = new Stack<string>(); todo.Push(sub);
    while (todo.Count > 0 && !stop && !w.Gone) {
      var rel = todo.Pop();
      try {
        foreach (var i in new DirectoryInfo(Files.Long(Slash(root) + rel)).EnumerateFileSystemInfos()) {
          if (stop || w.Gone) return false;
          try {
            if (Hidden(i.Attributes) || ((i.Attributes & FileAttributes.ReparsePoint) != 0 && Files.Link(i.FullName))) continue;
            if (i is DirectoryInfo) { todo.Push(rel + i.Name + "\\"); continue; }
            if (Skip(i.Name)) continue; if (CloudOnly(i.Attributes)) { w.Cloud++; continue; }
            found(rel + i.Name, Mark((FileInfo)i));
          } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
      } catch (UnauthorizedAccessException) { if (rel == sub) all = false; } catch (IOException) { all = false; }
    }
    return all && !stop;
  }
  /** Số file và tổng dung lượng sẽ được gửi. */
  public static KeyValuePair<int, double> Count(string path, Func<bool> quit) { int n = 0; double sum = 0; var w = new Watch(); Walk(w, path, "", (rel, mark) => { n++; sum += double.Parse(mark.Substring(0, mark.IndexOf('|'))); if (quit()) w.Gone = true; }); return new KeyValuePair<int, double>(n, sum); }
  static void Enqueue(Watch w, string rel, int wait) { if (w.Queued.Add(rel)) later.Add(new Job { W = w, Rel = rel, Next = DateTime.UtcNow.AddSeconds(wait) }); }
  static void Listen(Watch w) {
    var e = new FileSystemWatcher(w.F.Path) { IncludeSubdirectories = true, InternalBufferSize = 65536, NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite | NotifyFilters.Size };
    Action<string> hit = p => { try {
      if (!In(p, Slash(w.F.Path))) return; var rel = p.Substring(Slash(w.F.Path).Length); if (Skip(Path.GetFileName(p))) return;
      var a = File.GetAttributes(Files.Long(p)); if ((a & FileAttributes.Directory) != 0) return; // thư mục mới: sự kiện tạo bên dưới lo
      // Cha bị ẩn thì lượt quét đã bỏ qua, ở đây cũng phải bỏ qua.
      for (var d = Path.GetDirectoryName(rel); !string.IsNullOrEmpty(d); d = Path.GetDirectoryName(d)) { var x = Slash(w.F.Path) + d; var da = File.GetAttributes(Files.Long(x)); if (Hidden(da) || ((da & FileAttributes.ReparsePoint) != 0 && Files.Link(Files.Long(x)))) return; }
      if (Hidden(a) || CloudOnly(a) || ((a & FileAttributes.ReparsePoint) != 0 && Files.Link(Files.Long(p)))) return;
      lock (Gate) Enqueue(w, rel, Settle);
    } catch { } };
    Action<string> made = p => { try { if (Directory.Exists(Files.Long(p))) lock (Gate) w.Rescan = true; else hit(p); } catch { } };
    e.Changed += (s, x) => hit(x.FullPath); e.Created += (s, x) => made(x.FullPath); e.Renamed += (s, x) => made(x.FullPath);
    e.Error += (s, x) => { lock (Gate) { w.Rescan = true; w.Ears = null; } e.Dispose(); }; // tràn bộ đệm hay rút ổ: quét lại từ đầu
    e.EnableRaisingEvents = true; w.Ears = e;
  }
  static void Scanner() {
    Leftover(); var last = new Dictionary<Watch, DateTime>();
    while (!stop) {
      foreach (var w in All()) {
        if (stop) return; DateTime at; if (!last.TryGetValue(w, out at)) at = DateTime.MinValue;
        if (!Mine(w.F) || list.Paused || (!w.Rescan && (DateTime.UtcNow - at).TotalSeconds < Every) || (DateTime.UtcNow - at).TotalSeconds < Settle) continue;
        last[w] = DateTime.UtcNow;
        try {
          if (!Directory.Exists(w.F.Path)) { w.Note = "Không thấy thư mục trên máy"; lock (Gate) { if (w.Ears != null) { w.Ears.Dispose(); w.Ears = null; } w.Rescan = false; } continue; }
          lock (Gate) { w.Rescan = false; if (w.Ears == null && !w.Gone) Listen(w); } // nghe trước, quét sau, để không lọt file tạo ở giữa
          int n = 0; w.Cloud = 0; bool all = Walk(w, w.F.Path, "", (rel, mark) => { n++; lock (Gate) { string old; if (!w.Done.TryGetValue(rel, out old) || old != mark) Enqueue(w, rel, 0); } });
          w.Seen = n; w.Scanned = true; w.Note = all ? null : stop ? null : "Có thư mục con không đọc được";
        } catch (Exception e) { w.Note = "Không đọc được thư mục: " + e.Message; }
      }
      Thread.Sleep(500);
    }
  }

  /* ---- Gửi file ---- */
  static Job Take() {
    lock (Gate) {
      var now = DateTime.UtcNow; if (list.Paused || now < holdUntil) return null; if (hold != null) hold = null;
      if (ready.Count == 0 && later.Count > 0) { var due = later.Where(j => j.Next <= now).ToList(); if (due.Count > 0) { later.RemoveAll(j => j.Next <= now); foreach (var j in due) ready.Enqueue(j); } }
      for (int i = ready.Count; i > 0; i--) {
        var j = ready.Dequeue(); if (j.W.Gone) continue; if (!Mine(j.W.F) || j.W.Running.Contains(j.Rel)) { j.Next = now.AddSeconds(3); later.Add(j); continue; }
        j.W.Queued.Remove(j.Rel); j.W.Running.Add(j.Rel); return j;
      }
      return null;
    }
  }
  static void Again(Job j, string why, double sec) { lock (Gate) { if (why == null) j.W.Bad.Remove(j.Rel); else j.W.Bad[j.Rel] = why; if (j.W.Queued.Add(j.Rel)) { j.Next = DateTime.UtcNow.AddSeconds(sec); later.Add(j); } } }
  /** Dừng tất cả một lúc, báo người dùng một lần cho mỗi lý do. */
  static void Hold(string why, int sec, bool tell) { bool say; lock (Gate) { hold = why; holdUntil = DateTime.UtcNow.AddSeconds(sec); say = tell && told != why; if (say) told = why; } if (say && Tell != null) Tell("Sao lưu đang dừng", why); }
  class Changed : Exception { }
  static void Worker() {
    while (!stop) {
      var j = Take(); if (j == null) { Thread.Sleep(250); continue; }
      try { Send(j); lock (Gate) j.W.Bad.Remove(j.Rel); }
      catch (OperationCanceledException) { if (!stop) Again(j, null, 5); }
      catch (Changed) { Again(j, null, Settle + 1); }
      catch (FileNotFoundException) { lock (Gate) j.W.Bad.Remove(j.Rel); } catch (DirectoryNotFoundException) { lock (Gate) j.W.Bad.Remove(j.Rel); }
      catch (ApiError e) {
        j.Tries++;
        if (e.Status == 401) { Again(j, null, 5); Expired(j.W.F); }
        else if (e.Status == 413 && e.Message.StartsWith("Không đủ")) { Again(j, e.Message, 60); Hold("Kho đã đầy. Xoá bớt file hoặc xin nâng gói.", 15 * 60, true); }
        else if (e.Status == 0 || e.Status == 429 || e.Status >= 500) { Again(j, null, 20); Hold(e.Status == 0 ? "Mất kết nối, sẽ tự thử lại" : "Máy chủ đang bận, sẽ tự thử lại", e.Status == 0 ? 20 : 60, false); }
        else if (e.Status == 404 && e.Message.Contains("bucket")) { j.W.Note = "Kho " + j.W.F.Bucket + " không còn trên web"; Again(j, null, 300); }
        else Again(j, e.Message, Math.Min(6 * 3600, 60 * Math.Pow(3, Math.Min(j.Tries, 6))));
      }
      catch (Exception e) { j.Tries++; Again(j, e is IOException && (e.HResult & 0xffff) == 32 ? "Đang mở ở app khác, sẽ gửi khi đóng" : e.Message, Math.Min(900, 10 * Math.Pow(2, Math.Min(j.Tries, 6)))); }
      finally { lock (Gate) j.W.Running.Remove(j.Rel); }
    }
  }
  static void Expired(BackupFolder f) {
    lock (Config.Now) { if (!Mine(f)) return; Config.Now.SetSession(null); Config.Now.Save(); }
    if (Tell != null) Tell("Sao lưu đang dừng", "Phiên đăng nhập đã hết. Bấm đây để đăng nhập lại.");
  }
  static void Send(Job j) {
    var w = j.W; var path = Full(w, j.Rel); var fi = new FileInfo(path); if (!fi.Exists) throw new FileNotFoundException();
    var mark = Mark(fi); string old; lock (Gate) if (w.Done.TryGetValue(j.Rel, out old) && old == mark) return;
    var age = (DateTime.UtcNow - fi.LastWriteTimeUtc).TotalSeconds; if (age >= 0 && age < Settle) throw new Changed();
    // Mở kiểu này sẽ lỗi khi app khác đang ghi, nên không bao giờ gửi file chép dở. Mở xong đóng ngay để không cản ai lưu file.
    long size = fi.Length; byte[] small = null;
    using (var s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read)) if (size <= 32 << 20) { small = new byte[size]; int at = 0, n; while (at < size && (n = s.Read(small, at, (int)size - at)) > 0) at += n; if (at < size) throw new Changed(); }
    Action check = () => { if (stop || w.Gone || list.Paused) throw new OperationCanceledException(); };
    Action same = () => { check(); var x = new FileInfo(path); if (!x.Exists || Mark(x) != mark) throw new Changed(); };
    same();
    var key = w.F.Prefix + j.Rel.Replace('\\', '/'); Func<Stream> read = () => small != null ? (Stream)new MemoryStream(small) : new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
    if (w.F.Verify && Same(w.F.Bucket, key, size, read, check)) { Remember(w, j.Rel, mark); return; }
    Current = Path.GetFileName(j.Rel); Percent = 0;
    try { Api.UploadTo(w.F.Bucket, key, size, Files.Type(j.Rel), read, n => { check(); Percent = size == 0 ? 100 : (int)(n * 100 / size); }, same, Track); } finally { Current = null; }
    Remember(w, j.Rel, mark); lock (Gate) { w.Sent += size; if (w.Note != null && w.Note.StartsWith("Kho ")) w.Note = null; told = null; }
  }
  /** Cài lại máy hay chọn lại thư mục cũ: file trên kho giống hệt thì khỏi gửi lại. So bằng MD5 như MinIO tính. */
  static bool Same(string bucket, string key, long size, Func<Stream> read, Action check) {
    Dictionary<string, object> i; try { i = Api.Call("GET", "/buckets/" + bucket + "/info?key=" + Uri.EscapeDataString(key)); } catch (ApiError e) { if (e.Status == 404 && !e.Message.Contains("bucket")) return false; throw; }
    if (Convert.ToInt64(i["size"]) != size) return false; const long MB = 1 << 20;
    using (var md = MD5.Create()) using (var s = read()) {
      Func<byte[], string> hex = b => BitConverter.ToString(b).Replace("-", "").ToLowerInvariant();
      if (size <= 32 * MB) return hex(md.ComputeHash(s)) == (string)i["etag"];
      long part = Math.Max(16 * MB, (long)Math.Ceiling(size / 9000.0 / MB) * MB); var all = new MemoryStream(); int n = 0; var buf = new byte[81920];
      for (long at = 0; at < size; at += part, n++) using (var m = MD5.Create()) { long left = Math.Min(part, size - at); while (left > 0) { check(); int r = s.Read(buf, 0, (int)Math.Min(buf.Length, left)); if (r <= 0) return false; m.TransformBlock(buf, 0, r, null, 0); left -= r; } m.TransformFinalBlock(buf, 0, 0); all.Write(m.Hash, 0, 16); }
      return hex(md.ComputeHash(all.ToArray())) + "-" + n == (string)i["etag"];
    }
  }
  // Lượt gửi dở giữ chỗ dung lượng trên web, nên ghi lại mã để lần mở sau trả chỗ, kể cả khi máy tắt đột ngột.
  static void Track(string id, bool on) { lock (open) { if (on) open.Add(id); else open.Remove(id); try { File.WriteAllLines(OpenPath, open); } catch { } } }
  static void Leftover() {
    try { if (!File.Exists(OpenPath)) return; foreach (var id in File.ReadAllLines(OpenPath)) if (id != "") try { Api.Call("DELETE", "/uploads/" + id); } catch (ApiError e) { if (e.Status == 0) { lock (open) open.UnionWith(File.ReadAllLines(OpenPath)); return; } } lock (open) if (open.Count == 0) File.Delete(OpenPath); } catch { }
  }
}
}
