using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading;

namespace FixNhanh {
enum St { Wait, Run, Done, Fail, Stop }
class Job {
  public bool Up; public string Bucket, Key, Local, Error; public long Size, Done; public DateTime At; public St S; public volatile bool Quit, Landed, Gone; public HttpWebRequest Live;
  public string Name { get { return Up ? Path.GetFileName(Local) : Store.Last(Key); } }
}
/** Hàng đợi gửi và tải, chạy vài file một lúc. */
static class Jobs {
  const int Workers = 3; static readonly object Gate = new object(); static readonly List<Job> all = new List<Job>(); static readonly Queue<Job> next = new Queue<Job>(); static int running;
  public static bool Locked; public static long Moved; public static int Version; // Locked: hết phiên, chờ đăng nhập lại
  public static Action<Job> Finished = j => { };
  public static List<Job> Snapshot() { lock (Gate) return all.ToList(); }
  public static void Add(IEnumerable<Job> l) { lock (Gate) { foreach (var j in l) { all.Add(j); next.Enqueue(j); } Version++; Kick(); } }
  static void Kick() { if (!Locked) for (int n = Math.Min(Workers - running, next.Count); n > 0; n--) Start(); }
  static void Start() { running++; new Thread(Loop) { IsBackground = true }.Start(); }
  public static void Unlock() { lock (Gate) { Locked = false; Kick(); } }
  public static void Halt(IEnumerable<Job> l) { foreach (var j in l) { HttpWebRequest q; lock (Gate) { if (j.S == St.Wait) { j.S = St.Stop; continue; } if (j.S != St.Run) continue; j.Quit = true; q = j.Live; } if (q != null) q.Abort(); } }
  /** Dừng rồi bỏ khỏi danh sách. Việc đang chạy dở được bỏ ngay khi nó dừng hẳn. */
  public static void Cancel(IEnumerable<Job> l) { var some = new HashSet<Job>(l); lock (Gate) foreach (var j in some) j.Gone = true; Halt(some); lock (Gate) { all.RemoveAll(j => j.Gone && j.S != St.Run && j.S != St.Wait); Version++; } }
  public static void Retry(IEnumerable<Job> l) { lock (Gate) { foreach (var j in l) if (j.S == St.Fail || j.S == St.Stop) { j.S = St.Wait; j.Quit = false; j.Error = null; j.Done = 0; next.Enqueue(j); } Kick(); } }
  public static void Tidy() { lock (Gate) { all.RemoveAll(j => j.S == St.Done || j.S == St.Stop || j.S == St.Fail); Version++; } }
  public static bool Busy { get { lock (Gate) return all.Any(j => j.S == St.Wait || j.S == St.Run); } }
  static void Loop() {
    while (true) {
      Job j; lock (Gate) { do { if (Locked || next.Count == 0) { running--; return; } j = next.Dequeue(); } while (j.S != St.Wait); j.S = St.Run; j.Done = 0; j.Landed = false; }
      var end = St.Done; string why = null;
      try { if (j.Up) Send(j); else Take(j); j.Done = j.Size; }
      catch (Exception e) {
        var a = e as ApiError; if (j.Quit) end = St.Stop;
        else if (a != null && a.Status == 401) { lock (Gate) { Locked = true; j.S = St.Wait; j.Done = 0; next.Enqueue(j); } continue; }
        else { end = St.Fail; why = Why(e); }
      }
      lock (Gate) { j.Live = null; j.Error = why; j.S = end; if (j.Gone) { all.Remove(j); Version++; } } Finished(j);
    }
  }
  static string Why(Exception e) {
    int c = e.HResult & 0xffff; if (e is ApiError) return e.Message; if (e is FileNotFoundException || e is DirectoryNotFoundException) return "File trên máy không còn ở chỗ cũ."; if (e is UnauthorizedAccessException) return "Windows không cho đọc hoặc ghi ở đây.";
    if (e is IOException && (c == 32 || c == 33)) return "File đang mở ở app khác."; if (e is IOException && (c == 112 || c == 39)) return "Ổ đĩa đã đầy."; if (e is PathTooLongException) return "Đường dẫn quá dài."; return e.Message;
  }
  static void Send(Job j) {
    var f = new FileInfo(j.Local); long size = f.Length; var at = f.LastWriteTimeUtc; j.Size = size; long was = 0;
    Action still = () => { if (j.Quit) throw new Stopped(); f.Refresh(); if (!f.Exists || f.Length != size || f.LastWriteTimeUtc != at) throw new IOException("File bị sửa trong lúc gửi. Bấm Thử lại để gửi bản mới."); };
    Api.UploadTo(j.Bucket, j.Key, size, Files.Type(j.Key), () => new FileStream(j.Local, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete), n => { if (j.Quit) throw new Stopped(); if (n > was) Interlocked.Add(ref Moved, n - was); was = n; j.Done = n; }, still, Track); j.Landed = true;
    // Bản vừa gửi có thể lẫn cũ mới nếu file bị sửa giữa chừng.
    f.Refresh(); if (!f.Exists || f.Length != size || f.LastWriteTimeUtc != at) throw new IOException("File bị sửa trong lúc gửi. Bấm Thử lại để gửi bản mới.");
  }
  static void Take(Job j) {
    var to = Files.Long(j.Local); Directory.CreateDirectory(Path.GetDirectoryName(to)); var tmp = Path.GetDirectoryName(to).TrimEnd('\\') + "\\~" + Guid.NewGuid().ToString("N").Substring(0, 12) + ".dang-tai";
    try { var d = new DriveInfo(Path.GetPathRoot(j.Local)); if (d.AvailableFreeSpace < j.Size) throw new IOException("Ổ đĩa không đủ chỗ trống."); } catch (ArgumentException) { } // ổ mạng: không đo được
    try {
      using (var o = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None)) Fetch(j.Bucket, j.Key, () => j.Quit, q => j.Live = q, at => { o.SetLength(at); o.Position = at; j.Done = at; }, (b, n) => { o.Write(b, 0, n); j.Done += n; Interlocked.Add(ref Moved, n); }, n => j.Size = n);
      Native.MarkWeb(tmp); if (j.At.Year > 1980) File.SetLastWriteTimeUtc(tmp, j.At); // đánh dấu trước, vì nó làm đổi giờ sửa
      if (j.Quit) throw new Stopped(); if (Directory.Exists(to)) throw new IOException("Đã có thư mục trùng tên."); Native.Replace(tmp, to);
    } finally { try { File.Delete(tmp); } catch { } }
  }
  /** Tải một file, tự nối tiếp khi rớt mạng. File trên kho đổi giữa chừng thì tải lại từ đầu, không ghép hai bản. */
  public static void Fetch(string bucket, string key, Func<bool> quit, Action<HttpWebRequest> live, Action<long> rewind, Action<byte[], int> write, Action<long> total, string version = null) {
    long at = 0; string tag = null; int fails = 0, again = 0; var buf = new byte[131072];
    while (true) {
      if (quit()) throw new Stopped(); string lost = null;
      try {
        var q = Api.Make("GET", (string)Api.Call("GET", "/buckets/" + bucket + "/url?key=" + Store.Esc(key) + (version == null ? "" : "&version=" + Store.Esc(version)))["url"]); if (at > 0) { q.AddRange(at); q.Headers["If-Match"] = tag; } live(q); if (quit()) throw new Stopped();
        using (var r = (HttpWebResponse)q.GetResponse()) {
          if (at > 0 && r.StatusCode != HttpStatusCode.PartialContent) { at = 0; rewind(0); } tag = r.Headers["ETag"]; long all = at + r.ContentLength; total(all);
          using (var s = r.GetResponseStream()) while (at < all) { if (quit()) throw new Stopped(); int n; try { n = s.Read(buf, 0, buf.Length); } catch (IOException) { n = 0; } if (n <= 0) { lost = "Mất kết nối khi tải."; q.Abort(); break; } write(buf, n); at += n; fails = 0; }
          if (lost == null) return;
        }
      } catch (WebException e) {
        var r = e.Response as HttpWebResponse; int code = r == null ? 0 : (int)r.StatusCode; if (r != null) r.Close(); if (quit()) throw new Stopped();
        if ((code == 412 || code == 416) && ++again < 4) { at = 0; rewind(0); continue; } if (code == 404) throw new ApiError("File không còn trong kho.", 404); if (code >= 400 && code < 500) throw new ApiError("Kho lưu trữ từ chối (" + code + ").", code); lost = "Mất kết nối khi tải.";
      } catch (ApiError e) { if (e.Status != 0 && e.Status < 500) throw; lost = e.Message; }
      if (++fails > 5) throw new ApiError(lost, 0); for (int i = 0; i < fails * 10 && !quit(); i++) Thread.Sleep(100);
    }
  }
  /* Lượt gửi dở giữ chỗ dung lượng trên web, nên ghi lại mã để lần mở sau trả chỗ, kể cả khi máy tắt đột ngột. */
  static readonly HashSet<string> open = new HashSet<string>(); static string OpenPath { get { return Path.Combine(Config.Dir, "dang-gui.txt"); } }
  public static void Track(string id, bool on) { lock (open) { if (on) open.Add(id); else open.Remove(id); try { Directory.CreateDirectory(Config.Dir); File.WriteAllLines(OpenPath, open); } catch { } } }
  public static void Leftover() {
    string[] old; try { lock (open) { if (open.Count > 0 || !File.Exists(OpenPath)) return; old = File.ReadAllLines(OpenPath); } } catch { return; }
    foreach (var id in old) if (id != "" && id.StartsWith("s3-") != S3.On) Track(id, true); else if (id != "") try { Api.Call("DELETE", "/uploads/" + id); } catch (ApiError e) { if (e.Status == 0 || e.Status == 401) Track(id, true); }
    lock (open) try { File.WriteAllLines(OpenPath, open); } catch { }
  }
}
}
