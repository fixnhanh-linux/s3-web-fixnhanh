using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security;
using System.Text;
using System.Threading;
using System.Xml;

namespace FixNhanh {
/** Máy chủ WebDAV nhỏ, chỉ nghe trên chính máy này, để Windows gắn kho thành ổ đĩa. Đường dẫn có mã bí mật nên trang web hay người dùng khác trên máy không vào được. */
static class Dav {
  static TcpListener[] ears = new TcpListener[0]; public static int Port; static string key; static readonly HashSet<TcpClient> live = new HashSet<TcpClient>();
  public static void Start(int want, string secret) {
    Stop(); key = secret; foreach (var port in new[] { want, 0, 0, 0 }) {
      var a = new TcpListener(IPAddress.Loopback, port); try { a.ExclusiveAddressUse = true; a.Start(); } catch (SocketException) { continue; } int p = ((IPEndPoint)a.LocalEndpoint).Port; var l = new List<TcpListener> { a };
      if (Socket.OSSupportsIPv6) { var b = new TcpListener(IPAddress.IPv6Loopback, p); try { b.ExclusiveAddressUse = true; b.Start(); l.Add(b); } catch (SocketException) { a.Stop(); continue; } } // Windows thử ::1 trước
      Port = p; ears = l.ToArray(); foreach (var e in l) { var ear = e; new Thread(() => { while (true) { TcpClient c; try { c = ear.AcceptTcpClient(); } catch (SocketException) { return; } catch (ObjectDisposedException) { return; } catch (InvalidOperationException) { return; } new Thread(() => Serve(c)) { IsBackground = true }.Start(); } }) { IsBackground = true }.Start(); } return;
    }
    throw new Exception("Không mở được cổng cho ổ đĩa trên máy này.");
  }
  public static void Stop() { foreach (var e in ears) e.Stop(); ears = new TcpListener[0]; lock (live) { foreach (var c in live) c.Close(); live.Clear(); } }

  public static Action<string> Log = null; // chỉ bài kiểm tra dùng
  class Req {
    public string Method, Path; public Dictionary<string, string> Head = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase); public Stream S; public bool Sent, Close, Read; byte[] buf = new byte[65536]; int at, end;
    public string this[string k] { get { string v; return Head.TryGetValue(k, out v) ? v : null; } }
    public Req(Stream s) { S = s; }
    int Byte() { if (at == end) { at = 0; end = S.Read(buf, 0, buf.Length); if (end <= 0) { end = 0; return -1; } } return buf[at++]; }
    string Line() { var b = new List<byte>(); while (true) { int c = Byte(); if (c < 0) return null; if (c == 10) { if (b.Count > 0 && b[b.Count - 1] == 13) b.RemoveAt(b.Count - 1); return Encoding.UTF8.GetString(b.ToArray()); } if (b.Count > 65536) throw new DavError(400); b.Add((byte)c); } }
    public bool Next() {
      Sent = Close = Read = false; Head.Clear(); string l; do { l = Line(); if (l == null) return false; } while (l == ""); var p = l.Split(' '); if (p.Length != 3 || !p[2].StartsWith("HTTP/1.")) throw new DavError(400); Method = p[0]; Path = p[1]; Close = p[2] == "HTTP/1.0"; int n = 0;
      while ((l = Line()) != "") { if (l == null) return false; if (++n > 200) throw new DavError(400); int i = l.IndexOf(':'); if (i > 0) Head[l.Substring(0, i).Trim()] = l.Substring(i + 1).Trim(); } if (string.Equals(this["Connection"], "close", StringComparison.OrdinalIgnoreCase)) Close = true; return true;
    }
    void Take(long n, Action<byte[], int, int> w) { while (n > 0) { if (at == end) { at = 0; end = S.Read(buf, 0, buf.Length); if (end <= 0) { end = 0; throw new IOException("Mất kết nối."); } } int k = (int)Math.Min(n, end - at); w(buf, at, k); at += k; n -= k; } }
    /** Đọc hết phần thân, kể cả khi sẽ từ chối, để kết nối còn dùng tiếp được. */
    public void Body(Action<byte[], int, int> w) {
      if (Read) return; Read = true; if ((this["Expect"] ?? "").StartsWith("100")) { var c = Encoding.ASCII.GetBytes("HTTP/1.1 100 Continue\r\n\r\n"); S.Write(c, 0, c.Length); }
      if ((this["Transfer-Encoding"] ?? "").ToLowerInvariant().Contains("chunked")) { while (true) { long n; if (!long.TryParse((Line() ?? "").Split(';')[0].Trim(), NumberStyles.HexNumber, null, out n) || n < 0) throw new IOException(); if (n == 0) { while (!string.IsNullOrEmpty(Line())) { } return; } Take(n, w); Line(); } }
      long len; if (long.TryParse(this["Content-Length"], out len)) Take(len, w);
    }
    public string Text() { using (var m = new MemoryStream()) { Body((b, i, n) => { if (m.Length < 4 << 20) m.Write(b, i, n); }); return new StreamReader(new MemoryStream(m.ToArray()), Encoding.UTF8).ReadToEnd(); } }
    public void Start(int code, long len, params string[] h) {
      Sent = true; if (Log != null) Log(Method + " " + Path + " " + code + " | " + this["User-Agent"] + " | " + this["Destination"]); var b = new StringBuilder("HTTP/1.1 " + code + " " + (code == 207 ? "Multi-Status" : code == 507 ? "Insufficient Storage" : code == 423 ? "Locked" : ((HttpStatusCode)code).ToString()) + "\r\nDate: " + DateTime.UtcNow.ToString("R") + "\r\nServer: FixNhanh\r\nDAV: 1,2\r\nMS-Author-Via: DAV\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nContent-Length: " + len + "\r\n");
      foreach (var x in h) b.Append(x + "\r\n"); if (Close) b.Append("Connection: close\r\n"); var d = Encoding.UTF8.GetBytes(b + "\r\n"); S.Write(d, 0, d.Length);
    }
    public void Say(int code, string xml = null, params string[] h) { Body((b, i, n) => { }); var d = xml == null ? new byte[0] : Encoding.UTF8.GetBytes("<?xml version=\"1.0\" encoding=\"utf-8\"?>" + xml); Start(code, d.Length, xml == null ? h : h.Concat(new[] { "Content-Type: text/xml; charset=\"utf-8\"" }).ToArray()); if (Method != "HEAD") S.Write(d, 0, d.Length); }
  }
  static void Serve(TcpClient c) {
    lock (live) live.Add(c);
    try {
      c.NoDelay = true; c.ReceiveTimeout = 180000; c.SendTimeout = 120000; using (var s = c.GetStream()) {
        var r = new Req(s); while (r.Next()) {
          try { Handle(r); } catch (DavError e) { if (e.Message != "" && e.Code == 507) Vault.Notice(e.Message); if (r.Sent) return; r.Say(e.Code); }
          catch (ApiError e) { if (e.Status == 401) Jobs.Locked = true; if (r.Sent) return; r.Say(e.Status == 404 ? 404 : e.Status == 409 ? 409 : e.Status == 413 ? 507 : e.Status == 403 || e.Status == 400 ? 403 : 503); }
          if (r.Close) return;
        }
      }
    } catch (IOException) { } catch (ObjectDisposedException) { } catch (SocketException) { } catch (Stopped) { } catch (Exception e) { if (Ui.Test != null) Ui.Test("LOI O DIA " + e); } finally { lock (live) live.Remove(c); c.Close(); }
  }

  /* ---- Đường dẫn ---- */
  class Spot { public string Bucket, Prefix, Name, Href; public Node Node; public bool Root; public bool Dir { get { return Root || Node == null && Name == null || Node != null && Node.Folder; } } public string In { get { return Node == null ? "" : Node.Key; } } public string Key { get { return Node != null ? Node.Key : Prefix + Name; } } }
  static Spot Where(string path) {
    int q = path.IndexOf('?'); if (q >= 0) path = path.Substring(0, q); var p = path.Split(new[] { '/' }, StringSplitOptions.RemoveEmptyEntries).Select(Uri.UnescapeDataString).ToArray(); if (p.Any(x => x == "." || x == ".." || x.IndexOf('/') >= 0 || x.IndexOf('\\') >= 0 || x.Any(ch => ch < 32))) throw new DavError(400);
    if (p.Length == 0) return null; if (p[0] != key) throw new DavError(404); var href = "/" + string.Join("/", p.Select(Uri.EscapeDataString)); if (p.Length == 1) return new Spot { Root = true, Href = href };
    var b = Vault.Stores().FirstOrDefault(x => string.Equals(x.Name, p[1], StringComparison.OrdinalIgnoreCase)); if (b == null) return new Spot { Name = p[1], Href = href }; if (p.Length == 2) return new Spot { Bucket = b.Name, Href = href };
    var prefix = ""; for (int i = 2; i < p.Length - 1; i++) { var n = Vault.Find(b.Name, prefix, p[i]); if (n == null || !n.Folder) return new Spot { Bucket = b.Name, Href = href, Name = p[i] }; prefix = n.Key; } // thư mục cha chưa có: Prefix trống
    var last = p[p.Length - 1]; return new Spot { Bucket = b.Name, Prefix = prefix, Name = last, Href = href, Node = Vault.Find(b.Name, prefix, last) };
  }
  static bool There(Spot s) { return s.Root || s.Node != null || (s.Bucket != null && s.Name == null); }
  static Spot Dest(Req r) { var d = r["Destination"]; if (d == null) throw new DavError(400); int i = d.IndexOf("://"); if (i >= 0) { int j = d.IndexOf('/', i + 3); if (j < 0 || !Mine(d.Substring(i + 3, j - i - 3))) throw new DavError(502); d = d.Substring(j); } var s = Where(d); if (s == null || s.Root || s.Bucket == null || s.Name == null) throw new DavError(403); if (s.Prefix == null) throw new DavError(409); if (Vault.Locked(s.Bucket)) throw new DavError(403); return s; }
  static bool Mine(string host) { return string.Equals(host, "localhost:" + Port, StringComparison.OrdinalIgnoreCase); }

  static void Handle(Req r) {
    if (!Mine(r["Host"] ?? "")) { r.Say(403); return; }
    if (r.Method == "OPTIONS") { r.Say(200, null, "Allow: OPTIONS, PROPFIND, PROPPATCH, GET, HEAD, PUT, DELETE, MKCOL, MOVE, COPY, LOCK, UNLOCK", "Public: OPTIONS, PROPFIND, PROPPATCH, GET, HEAD, PUT, DELETE, MKCOL, MOVE, COPY, LOCK, UNLOCK"); return; }
    var s = Where(r.Path); if (s == null) { if (r.Method == "PROPFIND") r.Say(207, "<D:multistatus xmlns:D=\"DAV:\">" + One("/", true, 0, DateTime.UtcNow, null, null) + "</D:multistatus>"); else r.Say(403); return; }
    if (s.Bucket != null && "PUT MKCOL DELETE MOVE LOCK PROPPATCH".Split(' ').Contains(r.Method) && Vault.Locked(s.Bucket)) { if (r.Method != "LOCK" && r.Method != "PROPPATCH" && s.Name != null) Vault.Refused(s.Bucket, s.Name); r.Say(403); return; }
    switch (r.Method) {
      case "PROPFIND": Props(r, s); return;
      case "GET": case "HEAD": Get(r, s); return;
      case "PUT": Put(r, s); return;
      case "MKCOL": if (There(s)) { r.Say(405); return; } if (s.Bucket == null) { r.Say(403); return; } if (s.Prefix == null) { r.Say(409); return; } Vault.Folder(s.Bucket, s.Prefix + s.Name + "/"); r.Say(201); return;
      case "DELETE": if (!There(s)) { r.Say(404); return; } if (s.Node == null) { r.Say(403); return; } Vault.Delete(s.Bucket, s.Node); r.Say(204); return;
      case "MOVE": case "COPY": Shift(r, s, r.Method == "MOVE"); return;
      case "LOCK": Lock(r, s); return; case "UNLOCK": r.Say(204); return;
      case "PROPPATCH": Patch(r, s); return; default: r.Say(405); return;
    }
  }
  static string One(string href, bool dir, long size, DateTime at, string tag, string more) { return "<D:response><D:href>" + href + "</D:href><D:propstat><D:prop>" + (dir ? "<D:resourcetype><D:collection/></D:resourcetype>" : "<D:resourcetype/><D:getcontentlength>" + size + "</D:getcontentlength>") + (at.Year > 1980 ? "<D:getlastmodified>" + at.ToUniversalTime().ToString("R") + "</D:getlastmodified>" : "") + (string.IsNullOrEmpty(tag) ? "" : "<D:getetag>\"" + tag + "\"</D:getetag>") + more + "</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>"; }
  static string One(string href, Node n) { return One(href, n.Folder, n.Size, n.At, n.Wait != null ? "w" + n.At.Ticks : n.Tag, null); }
  static void Props(Req r, Spot s) {
    r.Text(); if (!There(s)) { r.Say(404); return; } var b = new StringBuilder("<D:multistatus xmlns:D=\"DAV:\">"); string room = null;
    if (s.Node == null) { double f = Vault.Free(); room = "<D:quota-available-bytes>" + f.ToString("0") + "</D:quota-available-bytes><D:quota-used-bytes>" + Vault.Stores().Sum(x => x.Bytes) + "</D:quota-used-bytes>"; b.Append(One(s.Href, true, 0, DateTime.UtcNow, null, room)); } else b.Append(One(s.Href, s.Node));
    if (s.Dir && r["Depth"] != "0") { if (s.Root) foreach (var x in Vault.Stores()) b.Append(One(s.Href + "/" + x.Name, true, 0, DateTime.UtcNow, null, null)); else foreach (var n in Vault.List(s.Bucket, s.In)) b.Append(One(s.Href + "/" + Uri.EscapeDataString(n.Name), n)); }
    r.Say(207, b + "</D:multistatus>");
  }
  static void Get(Req r, Spot s) {
    if (!There(s)) { r.Say(404); return; } if (s.Dir) { r.Say(s.Root || r.Method == "HEAD" ? 200 : 403); return; } var n = s.Node; var h = new[] { "Content-Type: " + Files.Type(n.Name), "Last-Modified: " + n.At.ToUniversalTime().ToString("R"), "Accept-Ranges: bytes" }; r.Body((b, i, c) => { });
    if (r.Method == "HEAD") { r.Start(200, n.Size, h); return; } long from = 0, to = n.Size - 1; bool part = false; var g = System.Text.RegularExpressions.Regex.Match(r["Range"] ?? "", @"^bytes=(\d+)-(\d*)$"); if (g.Success && long.TryParse(g.Groups[1].Value, out from)) { long x; if (long.TryParse(g.Groups[2].Value, out x)) to = Math.Min(to, x); part = true; if (from > to) { r.Say(416, null, "Content-Range: bytes */" + n.Size); return; } }
    if (n.Wait != null) { FileStream f; try { f = new FileStream(n.Wait.File, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); } catch (FileNotFoundException) { throw new DavError(503); } using (f) { var b = new byte[65536]; f.Position = from; long left = to - from + 1; r.Start(part ? 206 : 200, left, part ? h.Concat(new[] { "Content-Range: bytes " + from + "-" + to + "/" + n.Size }).ToArray() : h); while (left > 0) { int c = f.Read(b, 0, (int)Math.Min(b.Length, left)); if (c <= 0) throw new IOException(); r.S.Write(b, 0, c); left -= c; } } return; }
    if (part) { var q = Api.Make("GET", (string)Api.Call("GET", "/buckets/" + s.Bucket + "/url?key=" + Store.Esc(n.Key))["url"]); q.AddRange(from, to); try { using (var a = (HttpWebResponse)q.GetResponse()) using (var i = a.GetResponseStream()) { if (a.StatusCode != HttpStatusCode.PartialContent) throw new DavError(503); r.Start(206, a.ContentLength, h.Concat(new[] { "Content-Range: " + a.Headers["Content-Range"] }).ToArray()); var b = new byte[65536]; int c; long got = 0; while ((c = i.Read(b, 0, b.Length)) > 0) { r.S.Write(b, 0, c); got += c; } if (got != a.ContentLength) throw new IOException(); } } catch (WebException) { throw new DavError(503); } return; }
    Vault.Read(s.Bucket, n.Key, len => r.Start(200, len, h), (b, c) => r.S.Write(b, 0, c), () => false);
  }
  static void Put(Req r, Spot s) {
    if (s.Dir || s.Bucket == null) { r.Say(s.Bucket == null ? 403 : 405); return; } if (s.Prefix == null) { r.Say(409); return; } bool had = s.Node != null; long len, size = 0; if (long.TryParse(r["Content-Length"], out len) && Vault.Stores().Any(x => x.Name == s.Bucket && x.Owner == null) && len > Vault.Free() + (1 << 20)) throw new DavError(507, "Kho không đủ chỗ cho " + s.Name + ".");
    var f = Vault.Spool(); bool ok = false; try { using (var o = new FileStream(f, FileMode.CreateNew, FileAccess.Write, FileShare.Read)) { r.Body((b, i, n) => { o.Write(b, i, n); size += n; }); o.Flush(true); } Vault.Put(s.Bucket, s.Key, f, size); ok = true; } finally { if (!ok) File.Delete(f); } r.Say(had ? 204 : 201);
  }
  static void Shift(Req r, Spot s, bool move) {
    r.Text(); if (!There(s)) { r.Say(404); return; } if (s.Node == null) { r.Say(403); return; } var d = Dest(r); bool same = d.Node != null && d.Bucket == s.Bucket && d.Node.Key == s.Node.Key; var to = d.Prefix + d.Name + (s.Node.Folder ? "/" : ""); // chỉ đổi hoa thường: đích chính là nó
    if (d.Node != null && !same) { if (string.Equals(r["Overwrite"], "F", StringComparison.OrdinalIgnoreCase)) { r.Say(412); return; } if (d.Node.Folder || s.Node.Folder) { r.Say(403); return; } to = d.Node.Key; }
    if (move) Vault.Move(s.Bucket, s.Node, d.Bucket, to); else if (!same) Vault.Copy(s.Bucket, s.Node, d.Bucket, to); r.Say(d.Node == null ? 201 : 204);
  }
  static void Lock(Req r, Spot s) {
    var body = r.Text(); if (s.Bucket == null && !s.Root || s.Prefix == null && s.Name != null) { r.Say(409); return; } bool made = !There(s); if (made) { var f = Vault.Spool(); File.WriteAllBytes(f, new byte[0]); Vault.Put(s.Bucket, s.Key, f, 0); } var old = System.Text.RegularExpressions.Regex.Match(r["If"] ?? "", "<(opaquelocktoken:[^>]+)>"); var t = body == "" && old.Success ? old.Groups[1].Value : "opaquelocktoken:" + Guid.NewGuid(); var own = System.Text.RegularExpressions.Regex.Match(body, @"<(?:\w+:)?href[^>]*>([^<]*)<");
    r.Say(made ? 201 : 200, "<D:prop xmlns:D=\"DAV:\"><D:lockdiscovery><D:activelock><D:locktype><D:write/></D:locktype><D:lockscope><D:exclusive/></D:lockscope><D:depth>0</D:depth><D:owner><D:href>" + (own.Success ? own.Groups[1].Value : "") + "</D:href></D:owner><D:timeout>Second-3600</D:timeout><D:locktoken><D:href>" + SecurityElement.Escape(t) + "</D:href></D:locktoken><D:lockroot><D:href>" + s.Href + "</D:href></D:lockroot></D:activelock></D:lockdiscovery></D:prop>", "Lock-Token: <" + t + ">");
  }
  /** Windows muốn ghi giờ và thuộc tính file. Kho không giữ các thứ này nên nhận rồi bỏ qua, nếu không việc chép file sẽ báo lỗi. */
  static void Patch(Req r, Spot s) {
    var t = r.Text(); if (!There(s)) { r.Say(404); return; } var b = new StringBuilder(); try { var x = new XmlDocument { XmlResolver = null }; using (var rd = XmlReader.Create(new StringReader(t), new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null })) x.Load(rd); foreach (XmlNode p in x.GetElementsByTagName("prop", "DAV:")) foreach (XmlNode n in p.ChildNodes) if (n.NodeType == XmlNodeType.Element) b.Append("<p:" + n.LocalName + " xmlns:p=\"" + SecurityElement.Escape(n.NamespaceURI) + "\"/>"); } catch (XmlException) { r.Say(400); return; }
    r.Say(207, "<D:multistatus xmlns:D=\"DAV:\"><D:response><D:href>" + s.Href + "</D:href><D:propstat><D:prop>" + b + "</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>");
  }
}
}
