using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;

namespace FixNhanh {
class Node { public string Name, Key, Tag = ""; public bool Folder; public long Size; public DateTime At; public Pend Wait; }
/** Một file đã lưu vào ổ đĩa nhưng chưa lên kho. Base: bản trên kho lúc bắt đầu sửa, "" là chưa có. */
class Pend { public string Bucket, Key, File, Error, Base, Owner; public long Size; public DateTime At, Due; public bool Local, Running, Quit; public int Fails; public string Id { get { return Bucket + "\n" + Key; } } }
class DavError : Exception { public int Code; public DavError(int c, string m = "") : base(m) { Code = c; } }
/** Kho nhìn từ ổ đĩa: danh sách nhớ tạm, file chờ gửi, và người gửi chạy nền. */
static class Vault {
  class Page { public List<Node> Nodes; public DateTime Until; }
  class Ghost { public string Bucket, Key, Copy; public DateTime Until; } // file gốc Word vừa đổi sang tên tạm: ẩn đi, đợi bản mới thay vào, để link chia sẻ không đứt
  static readonly object Gate = new object(), Pen = new object(); static readonly Dictionary<string, Page> pages = new Dictionary<string, Page>(); static readonly Dictionary<string, Pend> pends = new Dictionary<string, Pend>(); static readonly Dictionary<string, string> known = new Dictionary<string, string>(); static readonly Dictionary<string, Ghost> ghosts = new Dictionary<string, Ghost>();
  static List<Bucket> stores; static DateTime storesUntil, freeUntil; static double free, biggest; static bool up; static string owner = "";
  public static Action<string> Notice = m => { }; public static Action Changed = () => { };
  public static string Dir { get { return Ui.Test != null ? Path.Combine(Config.Dir, "o-dia") : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), App.Id, "o-dia"); } } static string Book { get { return Path.Combine(Dir, "cho-gui.json"); } }

  public static void Open(string who) {
    lock (Gate) {
      owner = who; pages.Clear(); known.Clear(); ghosts.Clear(); stores = null; freeUntil = DateTime.MinValue; Directory.CreateDirectory(Dir);
      if (pends.Count == 0) foreach (var p in Config.Read<List<Pend>>(Book) ?? new List<Pend>()) if (p.File != null && File.Exists(p.File)) { p.Running = p.Quit = false; p.Fails = 0; p.At = p.At.ToUniversalTime(); p.Due = DateTime.UtcNow; pends[p.Owner + "\n" + p.Id] = p; }
      var keep = new HashSet<string>(pends.Values.Select(p => p.File), StringComparer.OrdinalIgnoreCase); foreach (var f in Directory.GetFiles(Dir, "*.bin")) if (!keep.Contains(f)) try { File.Delete(f); } catch (IOException) { }
      if (!up) { up = true; for (int i = 0; i < 2; i++) new Thread(Loop) { IsBackground = true }.Start(); }
    }
  }
  static string Id(string b, string k) { return owner + "\n" + b + "\n" + k; }
  static void Save() { lock (Pen) { List<Pend> l; lock (Gate) l = pends.Values.Where(p => !p.Local).ToList(); if (!Directory.Exists(Dir)) return; if (l.Count == 0) File.Delete(Book); else Config.Write(Book, l); } }
  public static List<Pend> Waiting() { lock (Gate) return pends.Values.Where(p => !p.Local && p.Owner == owner).ToList(); }
  public static void Hurry() { lock (Gate) foreach (var p in pends.Values) if (!p.Running) { p.Due = DateTime.UtcNow; p.Fails = 0; p.Error = null; } }

  /* ---- Đọc ---- */
  public static List<Bucket> Stores() { lock (Gate) if (stores != null && storesUntil > DateTime.UtcNow) return stores; var l = Store.Buckets(); lock (Gate) { stores = l; storesUntil = DateTime.UtcNow.AddSeconds(15); } return l; }
  /** Bản trên kho, gồm cả file đang ẩn. Tên hiện ra được đổi cho hợp Windows và không trùng nhau khi bỏ qua hoa thường. */
  static List<Node> Remote(string b, string prefix) {
    var id = b + "\n" + prefix; lock (Gate) { Page p; if (pages.TryGetValue(id, out p) && p.Until > DateTime.UtcNow) return p.Nodes; }
    var t = DateTime.UtcNow; var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase); var l = new List<Node>(); var all = Store.All(b, prefix, () => false); // tên vốn đã hợp lệ được giữ, tên phải đổi thì nhường
    foreach (var e in all.OrderBy(x => Store.Safe(Store.Last(x.Key)) == Store.Last(x.Key) ? 0 : 1).ThenBy(x => x.Key, StringComparer.Ordinal)) { var n = Store.Safe(Store.Last(e.Key)); if (!used.Add(n)) { n = Store.Another(n, used.Contains); used.Add(n); } l.Add(new Node { Name = n, Key = e.Key, Folder = e.Folder, Size = e.Size, At = e.At, Tag = e.Tag ?? "" }); }
    var took = (DateTime.UtcNow - t).TotalSeconds; lock (Gate) pages[id] = new Page { Nodes = l, Until = DateTime.UtcNow.AddSeconds(Math.Max(8, took * 10)) }; return l;
  }
  /** Kho đang khoá, hoặc của người khác và chỉ cho xem. */
  public static bool Locked(string b) { return Stores().Any(x => x.Name == b && x.Locked); }
  static readonly Dictionary<string, DateTime> told = new Dictionary<string, DateTime>();
  /** Windows không báo gì khi máy chủ từ chối lúc đóng file, nên app phải tự nói, không thì người dùng tưởng đã lưu. */
  public static void Refused(string b, string name) {
    if (Junk.IsMatch(name)) return; lock (Gate) { DateTime t; if (told.TryGetValue(b, out t) && t > DateTime.UtcNow) return; told[b] = DateTime.UtcNow.AddSeconds(20); }
    var s = Stores().FirstOrDefault(x => x.Name == b); Notice("Kho " + b + (s != null && s.Frozen ? " đang khoá" : " chỉ cho bạn xem") + ", nên thay đổi với " + name + " chưa được lưu. Hãy lưu file sang chỗ khác.");
  }
  static string Up(string key) { return key.Substring(0, key.TrimEnd('/').LastIndexOf('/') + 1); }
  static void Forget(string b, string key) { lock (Gate) { foreach (var k in pages.Keys.Where(k => k == b + "\n" + Up(key) || (key.EndsWith("/") && k.StartsWith(b + "\n" + key))).ToList()) pages.Remove(k); freeUntil = DateTime.MinValue; } }
  public static List<Node> List(string b, string prefix) {
    var r = Remote(b, prefix); lock (Gate) {
      var l = r.Where(n => !ghosts.ContainsKey(Id(b, n.Key))).ToList();
      foreach (var p in pends.Values) if (p.Owner == owner && p.Bucket == b && Up(p.Key) == prefix) { var old = l.FindIndex(n => n.Key == p.Key); var n1 = new Node { Name = old >= 0 ? l[old].Name : Store.Last(p.Key), Key = p.Key, Size = p.Size, At = p.At, Wait = p }; if (old >= 0) l[old] = n1; else l.Add(n1); } return l;
    }
  }
  public static Node Find(string b, string prefix, string name) { var l = List(b, prefix); return l.FirstOrDefault(n => n.Name == name) ?? l.FirstOrDefault(n => string.Equals(n.Name, name, StringComparison.OrdinalIgnoreCase)); }
  static Node Raw(string b, string key) { return Remote(b, Up(key)).FirstOrDefault(n => n.Key == key); }
  public static string TagOf(string b, string key) { try { return (string)Api.Call("GET", "/buckets/" + b + "/info?key=" + Store.Esc(key))["etag"] ?? ""; } catch (ApiError e) { if (e.Status == 404) return ""; throw; } }
  public static void Read(string b, string key, Action<long> head, Action<byte[], int> body, Func<bool> quit) {
    var tag = TagOf(b, key); if (tag == "") { Forget(b, key); throw new DavError(404); } long all = -1, sent = 0; Jobs.Fetch(b, key, quit, q => { }, at => { if (at != sent) throw new DavError(500, "File đổi trong lúc đọc."); }, (d, n) => { body(d, n); sent += n; }, n => { if (all < 0) { all = n; head(n); } else if (all != n) throw new DavError(500, "File đổi trong lúc đọc."); }); lock (Gate) known[Id(b, key)] = tag;
  }
  public static double Free() {
    lock (Gate) if (freeUntil > DateTime.UtcNow) return free; var m = Api.Call("GET", "/me"); var u = (Dictionary<string, object>)m["usage"]; var p = (Dictionary<string, object>)m["plan"]; object o; double f = Convert.ToDouble(p["quota_bytes"]) - Convert.ToDouble(u["bytes"]) - Convert.ToDouble(u["pending"]);
    lock (Gate) { free = Math.Max(0, f); biggest = p.TryGetValue("max_file_bytes", out o) && o != null ? Convert.ToDouble(o) : 0; freeUntil = DateTime.UtcNow.AddSeconds(30); return free; }
  }

  /* ---- Ghi ---- */
  static readonly Regex Hex = new Regex("^[0-9A-F]{8}$"), Junk = new Regex(@"^(~\$.*|thumbs\.db|desktop\.ini)$", RegexOptions.IgnoreCase);
  static bool Temp(string key) { var n = Store.Last(key); return n.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase) || n.StartsWith("~") || Hex.IsMatch(n); }
  public static string Spool() { return Path.Combine(Dir, Guid.NewGuid().ToString("N") + ".bin"); }
  static void Trash(Pend p) { if (!p.Running) try { File.Delete(p.File); } catch (IOException) { } }
  /** Nhận một file đã nằm trọn trên máy. Office ghi qua nhiều tên tạm rồi mới đổi tên, nên đợi một chút mới gửi. */
  public static void Put(string b, string key, string file, long size) {
    if (size > 0 && Stores().Any(x => x.Name == b && x.Owner == null)) { double f = Free(), wait = Waiting().Where(p => p.Id != b + "\n" + key).Sum(p => (double)p.Size); if (size + wait > f) throw new DavError(507, "Kho không đủ chỗ cho " + Store.Last(key) + "."); if (biggest > 0 && size > biggest) throw new DavError(507, Store.Last(key) + " lớn hơn mức gói cho phép."); }
    Add(b, key, file, size);
  }
  static void Add(string b, string key, string file, long size) {
    var id = Id(b, key); var raw = Raw(b, key); Pend old; lock (Gate) {
      string was; if (!known.TryGetValue(id, out was)) was = raw == null ? "" : raw.Tag; if (pends.TryGetValue(id, out old)) { was = old.Base; old.Quit = true; Trash(old); }
      ghosts.Remove(id); pends[id] = new Pend { Bucket = b, Key = key, File = file, Size = size, Base = was, Owner = owner, At = DateTime.UtcNow, Due = DateTime.UtcNow.AddSeconds(Temp(key) ? 60 : size == 0 ? 10 : 1.5), Local = Junk.IsMatch(Store.Last(key)) };
    } Save();
  }
  /** Rút file ra khỏi hàng chờ, đợi lượt gửi dở dừng hẳn. */
  static Pend Pull(string b, string key, bool keep) {
    Pend p; lock (Gate) { if (!pends.TryGetValue(Id(b, key), out p)) return null; p.Quit = true; pends.Remove(Id(b, key)); } bool on = true; for (int i = 0; i < 400 && on; i++) { lock (Gate) on = p.Running; if (on) Thread.Sleep(50); }
    if (on) { lock (Gate) if (!pends.ContainsKey(Id(b, key))) { p.Quit = false; pends[Id(b, key)] = p; } throw new DavError(503, "File đang gửi, thử lại sau."); } if (!keep) Trash(p); else if (!File.Exists(p.File)) return null; Save(); return p;
  }
  static void Kept(string b, string prefix) { if (prefix != "" && List(b, prefix).Count == 0) { Api.Call("POST", "/buckets/" + b + "/folders", new { path = prefix }); Forget(b, prefix); } } // thư mục vừa hết file vẫn phải còn
  static void Erase(string b, string key) { Api.Call("POST", "/buckets/" + b + "/delete", new { keys = new[] { key } }); lock (Gate) { known.Remove(Id(b, key)); ghosts.Remove(Id(b, key)); } Forget(b, key); Changed(); }
  static List<Pend> Under(string b, string prefix) { lock (Gate) return pends.Values.Where(p => p.Owner == owner && p.Bucket == b && p.Key.StartsWith(prefix, StringComparison.Ordinal)).ToList(); }
  public static void Delete(string b, Node n) {
    if (n.Folder) { foreach (var p in Under(b, n.Key)) Pull(b, p.Key, false); Slow(() => Erase(b, n.Key)); } else { Pull(b, n.Key, false); if (Raw(b, n.Key) != null || TagOf(b, n.Key) != "") Erase(b, n.Key); } Kept(b, Up(n.Key));
  }
  public static void Folder(string b, string key) { Api.Call("POST", "/buckets/" + b + "/folders", new { path = key }); Forget(b, key); Changed(); }
  /** Windows chỉ đợi 60 giây. Việc lâu hơn thì chạy tiếp, lỗi thì báo sau. */
  static void Slow(Action a) {
    Exception bad = null; bool late = false; var done = new ManualResetEvent(false); var gate = new object(); new Thread(() => { try { a(); } catch (Exception e) { lock (gate) { bad = e; if (late) Notice("Việc trên ổ đĩa chưa xong: " + e.Message); } } done.Set(); }) { IsBackground = true }.Start();
    if (done.WaitOne(45000)) { if (bad != null) throw bad; return; } lock (gate) { if (bad != null) throw bad; late = true; }
  }
  static void Send(string mode, string b, string key, string toB, string toKey) { Api.Call("POST", "/buckets/" + b + "/transfer", new { mode = mode, keys = new[] { key }, toBucket = toB, to = Up(toKey), name = Store.Last(toKey) }); Forget(b, key); Forget(toB, toKey); Changed(); }
  public static void Move(string b, Node n, string toB, string toKey) {
    if (b == toB && n.Key == toKey) return;
    if (n.Folder) { Flush(b, n.Key); Slow(() => Send("move", b, n.Key, toB, toKey)); Kept(b, Up(n.Key)); return; }
    var p = Pull(b, n.Key, true); var raw = Raw(b, n.Key); bool hid; lock (Gate) hid = ghosts.ContainsKey(Id(b, n.Key));
    if (p != null) { Add(toB, toKey, p.File, p.Size); if (raw != null && !hid) { if (Temp(toKey)) Hide(b, n.Key, toB == b ? toKey : null); else Erase(b, n.Key); } Kept(b, Up(n.Key)); return; }
    if (raw == null) throw new DavError(404);
    if (b == toB && Temp(toKey) && !Temp(n.Key) && raw.Size <= 200 << 20) { var f = Spool(); long size = 0; using (var o = new FileStream(f, FileMode.CreateNew)) { Read(b, n.Key, x => size = x, (d, c) => o.Write(d, 0, c), () => false); } Add(b, toKey, f, size); Hide(b, n.Key, toKey); return; }
    Pull(toB, toKey, false); Send("move", b, n.Key, toB, toKey); lock (Gate) { known.Remove(Id(b, n.Key)); known.Remove(Id(toB, toKey)); ghosts.Remove(Id(toB, toKey)); } Kept(b, Up(n.Key));
  }
  static void Hide(string b, string key, string copy) { lock (Gate) ghosts[Id(b, key)] = new Ghost { Bucket = b, Key = key, Copy = copy, Until = DateTime.UtcNow.AddSeconds(90) }; }
  public static void Copy(string b, Node n, string toB, string toKey) { if (n.Folder) { Flush(b, n.Key); Slow(() => Send("copy", b, n.Key, toB, toKey)); return; } if (n.Wait != null) { var f = Spool(); File.Copy(n.Wait.File, f); Add(toB, toKey, f, n.Size); return; } Pull(toB, toKey, false); Send("copy", b, n.Key, toB, toKey); lock (Gate) { known.Remove(Id(toB, toKey)); ghosts.Remove(Id(toB, toKey)); } }
  static void Flush(string b, string prefix) { foreach (var p in Under(b, prefix)) if (p.Local) Pull(b, p.Key, false); else lock (Gate) p.Due = DateTime.UtcNow; for (int i = 0; i < 400; i++) { if (Under(b, prefix).Count == 0) return; Thread.Sleep(100); } throw new DavError(503, "Còn file trong thư mục đang gửi lên. Đợi gửi xong rồi thử lại."); }

  /* ---- Gửi lên ---- */
  static void Loop() {
    while (true) {
      Pend p = null; Ghost g = null; var now = DateTime.UtcNow;
      if (Config.Now.Session != "" && !Jobs.Locked && owner == S3.Who) lock (Gate) {
        p = pends.Values.Where(x => !x.Local && !x.Running && x.Due <= now && x.Owner == owner).OrderBy(x => x.Due).FirstOrDefault(x => !busy.Contains(x.Id)); if (p != null) { p.Running = true; busy.Add(p.Id); }
        else { g = ghosts.Values.FirstOrDefault(x => x.Until < now && (x.Copy == null || !pends.ContainsKey(Id(x.Bucket, x.Copy)))); if (g != null) g.Until = now.AddMinutes(5); }
      }
      if (p != null) Give(p); else if (g != null) { try { Erase(g.Bucket, g.Key); } catch (Exception) { } } else Thread.Sleep(200);
    }
  }
  static readonly HashSet<string> busy = new HashSet<string>();
  static void Give(Pend p) {
    var id = p.Owner + "\n" + p.Id; string say = null; bool done = false; Action<long> go = n => { if (p.Quit) throw new Stopped(); };
    try {
      go(0); var tag = TagOf(p.Bucket, p.Key); var key = p.Key; string from; lock (Gate) from = p.Base;
      if (tag != "" && tag != from) { // máy khác đã sửa trong lúc này: giữ cả hai
        var dir = Up(key); var n = Store.Last(key); var x = Path.GetExtension(n); var mine = n.Substring(0, n.Length - x.Length) + " (bản của " + Store.Safe(Environment.MachineName) + ")" + x; var there = new HashSet<string>(Store.All(p.Bucket, dir, () => false).Select(e => e.Name)); key = dir + (there.Contains(mine) ? Store.Another(mine, there.Contains) : mine); say = n + " vừa được sửa ở nơi khác. Bản của bạn được lưu thành " + Store.Last(key) + ".";
      }
      Api.UploadTo(p.Bucket, key, p.Size, Files.Type(key), () => new FileStream(p.File, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete), go, () => go(0), Jobs.Track); done = true; Diary.Add("Lưu từ ổ đĩa", p.Bucket + "/" + key, "Xong, " + Dlg1.Big(p.Size), false); var now = TagOf(p.Bucket, p.Key);
      lock (Gate) { if (now == "") known.Remove(id); else known[id] = now; Pend cur; if (pends.TryGetValue(id, out cur) && cur != p && key == p.Key) cur.Base = now; }
    } catch (Stopped) { } catch (Exception e) {
      if (!done) { var a = e as ApiError; lock (Gate) { p.Fails++; bool hard = a != null && a.Status >= 400 && a.Status < 500 && a.Status != 401 && a.Status != 408 && a.Status != 429; if (a != null && a.Status == 401) Jobs.Locked = true; if (hard && p.Error == null) say = "Chưa gửi được " + Store.Last(p.Key) + ". " + e.Message + " File vẫn còn trên máy này."; p.Error = e.Message; p.Due = DateTime.UtcNow.AddSeconds(hard ? 600 : Math.Min(60, 2 << Math.Min(5, p.Fails))); } }
    }
    if (done) Forget(p.Bucket, p.Key); // bỏ danh sách cũ trước khi rút khỏi hàng chờ, để file không biến mất trong tích tắc
    lock (Gate) { p.Running = false; busy.Remove(p.Id); Pend cur; bool mine = pends.TryGetValue(id, out cur) && cur == p; if (done && mine) pends.Remove(id); if (done || (!mine && !p.Quit)) Trash(p); else if (p.Quit && cur != null && cur != p && cur.File != p.File) Trash(p); }
    if (done) { Save(); Changed(); } if (say != null) Notice(say);
  }
}
}
