using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace FixNhanh {
class Entry { public string Key, Name, Tag, Url, Thumb; public long Size; public DateTime At; public bool Folder; }
class Bucket { public string Name; public bool Keeps, Public; public long Bytes, Objects; public int Expire, Old; public string Made, Owner, SiteUrl, MirrorTo = "", MirrorNote = "", MirrorAt = ""; public bool CanWrite, Frozen, NoPublic, Site; public string[] Tags, Paths; public bool Locked { get { return Frozen || (Owner != null && !CanWrite); } } }
class Stopped : Exception { public Stopped() : base("Đã dừng.") { } }
/** Đọc kho và lập danh sách việc cần làm cho một lượt gửi hoặc tải. */
static class Store {
  static Dictionary<string, object> Map(object o) { return (Dictionary<string, object>)o; }
  public static string Esc(string s) { return Uri.EscapeDataString(s); }
  public static string Last(string key) { var k = key.TrimEnd('/'); return k.Substring(k.LastIndexOf('/') + 1); }
  static bool On(Dictionary<string, object> d, string k) { return d.ContainsKey(k) && d[k] is bool && (bool)d[k]; } static string Str(Dictionary<string, object> d, string k) { return d.ContainsKey(k) ? d[k] as string ?? "" : ""; } static string[] Many(Dictionary<string, object> d, string k) { return d.ContainsKey(k) && d[k] is IList ? ((IList)d[k]).Cast<string>().ToArray() : new string[0]; }
  public static List<Bucket> Buckets() { return Api.List("/buckets?shared=1").Cast<object>().Select(Map).Select(b => new Bucket { Name = (string)b["name"], Keeps = (bool)b["versioning"], Public = (bool)b["public"], Bytes = Convert.ToInt64(b["bytes"]), Objects = Convert.ToInt64(b["objects"]), Expire = Convert.ToInt32(b["expireDays"]), Old = Convert.ToInt32(b["noncurrentDays"]), Made = Say.At(b["createdAt"]), Owner = b.ContainsKey("owner") ? b["owner"] as string : null, CanWrite = !b.ContainsKey("canWrite") || (bool)b["canWrite"], Frozen = On(b, "frozen"), NoPublic = On(b, "noPublic"), Site = On(b, "site"), SiteUrl = Str(b, "siteUrl"), MirrorTo = Str(b, "mirrorTo"), MirrorNote = Str(b, "mirrorNote"), MirrorAt = Say.At(b.ContainsKey("mirrorAt") ? b["mirrorAt"] : null), Tags = Many(b, "tags"), Paths = Many(b, "publicPaths") }).ToList(); }
  /** Một tầng thư mục, từng trang 500 mục. find: tìm trong cả thư mục con. Trả về true nếu kết quả tìm bị cắt bớt. */
  public static bool Level(string bucket, string prefix, string find, Func<bool> quit, Action<List<Entry>> page) {
    string next = null;
    do {
      if (quit()) throw new Stopped();
      var d = Api.Call("GET", "/buckets/" + bucket + "/objects?prefix=" + Esc(prefix) + (find == null ? "" : "&q=" + Esc(find)) + (next == null ? "" : "&next=" + Esc(next)));
      var l = ((IList)d["folders"]).Cast<string>().Select(k => new Entry { Key = k, Name = Last(k), Folder = true }).ToList();
      foreach (var f in ((IList)d["files"]).Cast<object>().Select(Map)) { var k = (string)f["key"]; DateTime at; DateTime.TryParse(f["modified"] as string, null, System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal, out at); l.Add(new Entry { Key = k, Name = find == null ? Last(k) : k.Substring(prefix.Length), Size = Convert.ToInt64(f["size"]), At = at, Tag = f.ContainsKey("etag") ? f["etag"] as string : null, Url = f.ContainsKey("url") ? f["url"] as string : null, Thumb = f.ContainsKey("thumb") ? f["thumb"] as string : null }); }
      page(l); object n; next = d.TryGetValue("next", out n) ? n as string : null; object cut; if (find != null) return d.TryGetValue("partial", out cut) && cut is bool && (bool)cut;
    } while (next != null);
    return false;
  }
  public static List<Entry> All(string bucket, string prefix, Func<bool> quit) { var l = new List<Entry>(); Level(bucket, prefix, null, quit, l.AddRange); return l; }

  /* ---- Gửi lên ---- */
  public class Plan { public List<Job> Jobs = new List<Job>(); public List<Job> Clash = new List<Job>(); public List<string> Folders = new List<string>(); public int Skipped; public Func<string, bool> Taken; }
  public static Plan Up(string[] paths, string bucket, string prefix, Func<bool> quit) {
    var plan = new Plan(); var levels = new Dictionary<string, HashSet<string>>(); // tầng -> tên đã có; tên thư mục kèm dấu /
    Func<string, HashSet<string>> level = null;
    level = p => {
      HashSet<string> s; if (levels.TryGetValue(p, out s)) return s; bool there = true;
      if (p != prefix) { var up = p.Substring(0, p.TrimEnd('/').LastIndexOf('/') + 1); there = level(up).Contains(Last(p) + "/"); } // thư mục cha chưa có thì khỏi hỏi máy chủ
      s = new HashSet<string>(); if (there) foreach (var e in All(bucket, p, quit)) s.Add(e.Folder ? e.Name + "/" : e.Name); return levels[p] = s;
    };
    var waiting = new HashSet<string>(Jobs.Snapshot().Where(j => j.Up && j.Bucket == bucket && (j.S == St.Wait || j.S == St.Run)).Select(j => j.Key));
    Func<string, bool> has = k => waiting.Contains(k) || level(k.Substring(0, k.LastIndexOf('/') + 1)).Contains(Last(k)); plan.Taken = has;
    var mixed = new HashSet<string>(); Action<string> into = key => { if (!mixed.Add(key)) return; var n = Last(key); if (level(key.Substring(0, key.TrimEnd('/').LastIndexOf('/') + 1)).Contains(key.EndsWith("/") ? n : n + "/")) throw new Exception("Nơi đến đã có " + (key.EndsWith("/") ? "file" : "thư mục") + " tên " + n + ". Hãy đổi tên trước khi gửi."); }; // kho giấu file trong thư mục trùng tên với một file
    Action<FileInfo, string> file = (f, key) => { into(key); var j = new Job { Up = true, Bucket = bucket, Key = key, Local = f.FullName, Size = f.Length }; plan.Jobs.Add(j); if (has(key)) plan.Clash.Add(j); };
    foreach (var raw in paths) {
      var p = Files.Long(Path.GetFullPath(raw)); if (File.Exists(p)) { file(new FileInfo(p), prefix + Path.GetFileName(raw)); continue; }
      if (!Directory.Exists(p)) { plan.Skipped++; continue; }
      var name = Path.GetFileName(raw.TrimEnd('\\')); if (name == "") name = "O-" + raw[0];
      var todo = new Stack<KeyValuePair<string, string>>(); todo.Push(new KeyValuePair<string, string>(p, prefix + name + "/"));
      while (todo.Count > 0) {
        if (quit()) throw new Stopped(); var d = todo.Pop(); int n = 0; into(d.Value);
        try {
          foreach (var i in new DirectoryInfo(d.Key).EnumerateFileSystemInfos()) {
            if (quit()) throw new Stopped(); var low = i.Name.ToLowerInvariant(); if (low == "desktop.ini" || low == "thumbs.db") continue;
            if ((i.Attributes & FileAttributes.ReparsePoint) != 0 && Files.Link(i.FullName)) { plan.Skipped++; continue; } // lối tắt có thể chạy vòng
            n++; if (i is DirectoryInfo) todo.Push(new KeyValuePair<string, string>(i.FullName, d.Value + i.Name + "/")); else file((FileInfo)i, d.Value + i.Name);
          }
        } catch (UnauthorizedAccessException) { plan.Skipped++; n++; } catch (IOException) { plan.Skipped++; n++; }
        if (n == 0) plan.Folders.Add(d.Value);
      }
    }
    return plan;
  }

  /* ---- Tải về ---- */
  /** Tên trong kho có thể chứa ký tự Windows cấm, hoặc ".." do app S3 khác tạo: đổi thành tên an toàn. */
  public static string Safe(string s) {
    var b = new StringBuilder(); foreach (var c in s) b.Append(c < 32 || "\\/:*?\"<>|".IndexOf(c) >= 0 ? '_' : c);
    var t = b.ToString().TrimEnd(' ', '.'); if (t == "") t = "_"; if (Regex.IsMatch(t, @"^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[0-9¹²³]|LPT[0-9¹²³])\s*(\.|$)", RegexOptions.IgnoreCase)) t = "_" + t;
    if (t.Length > 200) { var x = Path.GetExtension(t); if (x.Length > 20) x = ""; t = t.Substring(0, 200 - x.Length).TrimEnd(' ', '.') + x; } return t;
  }
  public static string Another(string name, Func<string, bool> taken) { var x = Path.GetExtension(name); var n = name.Substring(0, name.Length - x.Length); for (int i = 2; ; i++) { var t = n + " (" + i + ")" + x; if (!taken(t)) return t; } }
  /** Mọi file trong các mục đã chọn, kèm đường dẫn tương đối an toàn cho Windows và không trùng nhau. */
  public static List<KeyValuePair<string, Entry>> Expand(string bucket, IEnumerable<Entry> picked, Func<bool> quit) {
    var files = new List<KeyValuePair<string, Entry>>(); var dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase); var res = new List<KeyValuePair<string, Entry>>();
    foreach (var e in picked) {
      if (!e.Folder) { files.Add(new KeyValuePair<string, Entry>(Safe(Last(e.Key)), e)); continue; }
      var todo = new Stack<KeyValuePair<string, string>>(); todo.Push(new KeyValuePair<string, string>(e.Key, Safe(e.Name)));
      while (todo.Count > 0) { var d = todo.Pop(); if (dirs.Add(d.Value)) res.Add(new KeyValuePair<string, Entry>(d.Value, new Entry { Key = d.Key, Folder = true })); foreach (var i in All(bucket, d.Key, quit)) if (i.Folder) todo.Push(new KeyValuePair<string, string>(i.Key, d.Value + "\\" + Safe(i.Name))); else files.Add(new KeyValuePair<string, Entry>(d.Value + "\\" + Safe(Last(i.Key)), i)); }
    }
    // Kho phân biệt chữ hoa chữ thường, Windows thì không.
    var used = new HashSet<string>(dirs, StringComparer.OrdinalIgnoreCase);
    foreach (var f in files) { var rel = f.Key; if (!used.Add(rel)) { var dir = rel.Substring(0, rel.LastIndexOf('\\') + 1); rel = dir + Another(rel.Substring(dir.Length), t => used.Contains(dir + t)); used.Add(rel); } res.Add(new KeyValuePair<string, Entry>(rel, f.Value)); }
    return res;
  }
  public static Plan Down(string bucket, IEnumerable<Entry> picked, string dir, Func<bool> quit) {
    var plan = new Plan(); dir = dir.TrimEnd('\\') + "\\"; var waiting = new HashSet<string>(Jobs.Snapshot().Where(j => !j.Up && (j.S == St.Wait || j.S == St.Run)).Select(j => j.Local), StringComparer.OrdinalIgnoreCase);
    plan.Taken = p => waiting.Contains(p) || File.Exists(Files.Long(p)) || Directory.Exists(Files.Long(p));
    foreach (var f in Expand(bucket, picked, quit)) {
      if (f.Value.Folder) { plan.Folders.Add(dir + f.Key); continue; }
      var j = new Job { Bucket = bucket, Key = f.Value.Key, Local = dir + f.Key, Size = f.Value.Size, At = f.Value.At }; plan.Jobs.Add(j); if (plan.Taken(j.Local)) plan.Clash.Add(j);
    }
    return plan;
  }
  /** 0 thay, 1 giữ cả hai, 2 bỏ qua. */
  public static void Settle(Plan plan, int how) {
    if (how == 0 || plan.Clash.Count == 0) return; var clash = new HashSet<Job>(plan.Clash);
    if (how == 2) { plan.Jobs.RemoveAll(clash.Contains); return; }
    var used = new HashSet<string>(plan.Jobs.Select(j => j.Up ? j.Key : j.Local), StringComparer.OrdinalIgnoreCase);
    foreach (var j in plan.Clash) { var full = j.Up ? j.Key : j.Local; int at = full.LastIndexOf(j.Up ? '/' : '\\') + 1; var head = full.Substring(0, at); var n = head + Another(full.Substring(at), t => used.Contains(head + t) || plan.Taken(head + t)); used.Add(n); if (j.Up) j.Key = n; else j.Local = n; }
  }
}
}
