using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Xml;

namespace FixNhanh {
/** Lỗi do kho S3 trả về, kèm mã gốc để biết cách xử lý. */
class S3Error : ApiError { public string Code; public S3Error(string m, int s, string c) : base(m, s) { Code = c; } }
/** Nối thẳng tới kho S3 bằng Access key, không qua trang web. Trả lời đúng dạng mà API của web trả, nên các màn hình dùng chung một mã. */
class S3 {
  /* ---- Tài khoản đang dùng ---- */
  public const string Mark = "s3"; public static bool On { get { return Config.Now.Session == Mark; } }
  static S3 now; static readonly object Gate = new object();
  static S3 Now { get { lock (Gate) { var c = Config.Now; if (now == null || now.root != c.S3Url || now.key != c.S3Key || now.only != c.S3Bucket || now.region != c.S3Region) { var s = Config.Unseal(c.S3Secret); if (s == null) throw new ApiError("Chưa đăng nhập.", 401); now = new S3(c.S3Url, c.S3Key, s, c.S3Bucket, c.S3Region); } return now; } } }
  public static string Who { get { var c = Config.Now; return On ? "s3|" + c.S3Url + "|" + c.S3Key + "|" + c.S3Bucket : c.Server + "|" + c.Email; } }
  public static string Shown { get { return new Uri(Config.Now.S3Url).Host; } }
  static S3() { Api.Direct = (m, p, b) => On ? new Box { Value = Now.Route(m, p, b) } : null; }
  /** Gọi một lần lúc mở app để lớp này nhận việc của Api. */
  public static void Ready() { }

  /** Thử khoá rồi mới lưu. Trả về null khi xong, còn lại là câu báo lỗi; need cho biết cần điền thêm ô nào: kho hay vùng. */
  public static async Task<KeyValuePair<string, string>> Enter(string url, string key, string secret, string bucket, string region, bool keep, Func<Task<bool>> before) {
    Func<string, string, KeyValuePair<string, string>> no = (m, need) => new KeyValuePair<string, string>(m, need); string found; var root = Clean(url, out found); if (root == null) return no("Địa chỉ S3 không hợp lệ.", null); if (bucket.Trim() == "" && found != null) bucket = found;
    key = key.Trim(); secret = secret.Trim(); bucket = bucket.Trim(); region = region.Trim(); var u = new Uri(root); if (u.Scheme == "http" && !u.IsLoopback && !Ui.Ask("Địa chỉ này không dùng https nên file gửi và tải có thể bị người khác trong mạng xem được. Vẫn đăng nhập?")) return no("", null);
    var t = new S3(root, key, secret, bucket, region) { trying = true };
    try { await Task.Run(() => { if (bucket == "") t.Names(); else t.Page(bucket, "", null, true, 1); }); }
    catch (S3Error e) {
      if (e.Code == "AccessDenied" && bucket == "") return no("Khoá này không được xem danh sách kho. Nhập tên kho cần mở.", "bucket"); if (e.Status == 404 && bucket != "") return no("Không có kho tên " + bucket + " ở địa chỉ này.", "bucket"); if (e.Code == "AccessDenied") return no("Khoá này không có quyền xem kho " + bucket + ".", "bucket");
      if (e.Status == 301 || Regex.IsMatch(e.Code, "Region|AuthorizationHeaderMalformed|PermanentRedirect")) return no("Nơi này cần đúng vùng của kho, ví dụ ap-southeast-1.", "region"); return no(e.Message, null);
    } catch (Exception e) { return no(e.Message, null); }
    if (before != null && !await before()) return no("", null); // khoá đã đúng, giờ mới rời tài khoản đang dùng
    var c = Config.Now; c.S3Saved.RemoveAll(x => x.Url == root && x.Key == key && x.Bucket == bucket); if (keep) c.S3Saved.Insert(0, new Seat { Url = root, Key = key, Secret = Config.Seal(secret), Bucket = bucket, Region = region });
    c.S3Url = root; c.S3Key = key; c.S3Bucket = bucket; c.S3Region = region; c.S3Secret = Config.Seal(secret); c.S3Last = true; c.Session = Mark; lock (Gate) now = null; c.Save(); return no(null, null);
  }
  public static string Call(Seat s) { return (s.Bucket == "" ? "" : s.Bucket + " ở ") + new Uri(s.Url).Host + ", khoá " + (s.Key.Length > 8 ? s.Key.Substring(0, 4) + "..." + s.Key.Substring(s.Key.Length - 4) : s.Key); }
  public static bool Is(Seat s) { var c = Config.Now; return On && s.Url == c.S3Url && s.Key == c.S3Key && s.Bucket == c.S3Bucket; }
  /** Nhận cả địa chỉ thiếu https, có sẵn tên kho ở cuối (Cloudflare) hoặc ở đầu (Amazon). */
  public static string Clean(string s, out string bucket) {
    bucket = null; s = (s ?? "").Trim(); if (s == "") return null; if (s.IndexOf("://", StringComparison.Ordinal) < 0) s = (Regex.IsMatch(s, @"^(localhost|127\.0\.0\.1|\[::1\])(:|/|$)", RegexOptions.IgnoreCase) ? "http://" : "https://") + s;
    Uri u; if (!Uri.TryCreate(s, UriKind.Absolute, out u) || (u.Scheme != "http" && u.Scheme != "https") || u.UserInfo != "") return null; var root = u.GetLeftPart(UriPartial.Authority); var path = u.AbsolutePath.Trim('/');
    var m = Regex.Match(u.Host, @"^(.+)\.(s3[.-](?:[a-z0-9-]+\.)?amazonaws\.com)$"); if (m.Success) { bucket = m.Groups[1].Value; root = u.Scheme + "://" + m.Groups[2].Value; }
    if (path != "") { if (path.IndexOf('/') < 0) bucket = bucket ?? Uri.UnescapeDataString(path); else root += "/" + path; } return root; // nhiều đoạn là đường dẫn riêng của nhà cung cấp, một đoạn là tên kho
  }

  /* ---- Ký và gửi ---- */
  readonly string root, key, secret, only, region, home; bool trying; readonly Dictionary<string, string> regions = new Dictionary<string, string>(); readonly Dictionary<string, KeyValuePair<bool, DateTime>> keeps = new Dictionary<string, KeyValuePair<bool, DateTime>>(); bool Aws { get { return new Uri(root).Host.EndsWith(".amazonaws.com"); } }
  S3(string r, string k, string s, string o, string g) { root = r; key = k; secret = s; only = o; region = g; home = g != "" ? g : Guess(new Uri(r).Host); }
  static string Guess(string h) {
    if (h.EndsWith(".r2.cloudflarestorage.com")) return "auto"; var m = Regex.Match(h, @"^s3[.-]([a-z0-9-]+)\.(amazonaws|wasabisys|backblazeb2|scw|contabostorage|idrivee2|leviia)\."); if (m.Success) return m.Groups[1].Value; m = Regex.Match(h, @"^([a-z]+-?[a-z]*-?\d*)\.(digitaloceanspaces|linodeobjects|vultrobjects)\.com$"); return m.Success ? m.Groups[1].Value : "us-east-1";
  }
  static string Hex(byte[] b) { return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant(); }
  static byte[] Mac(byte[] k, string s) { using (var h = new HMACSHA256(k)) return h.ComputeHash(Encoding.UTF8.GetBytes(s)); }
  static string Sha(byte[] b) { using (var h = SHA256.Create()) return Hex(h.ComputeHash(b)); }
  /** Mã hoá theo đúng quy tắc của chữ ký S3, khác một chút so với của .NET. */
  static string Enc(string s, bool path) { var o = new StringBuilder(); foreach (var c in Encoding.UTF8.GetBytes(s)) if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.' || c == '~' || (path && c == '/')) o.Append((char)c); else o.Append('%').Append(c.ToString("X2")); return o.ToString(); }
  string RegionOf(string b) { string r; lock (regions) return b != null && regions.TryGetValue(b, out r) ? r : home; }
  string RootOf(string b) { var u = new Uri(root); if (!Aws) return root; var r = RegionOf(b); return u.Scheme + "://s3." + r + ".amazonaws.com" + (r.StartsWith("cn-") ? ".cn" : ""); }
  string Sign(string method, string path, string query, SortedDictionary<string, string> heads, string body, string at, string reg, out string names) {
    names = string.Join(";", heads.Keys); var day = at.Substring(0, 8); var scope = day + "/" + reg + "/s3/aws4_request"; var text = method + "\n" + path + "\n" + query + "\n" + string.Concat(heads.Select(h => h.Key + ":" + Regex.Replace(h.Value.Trim(), " +", " ") + "\n")) + "\n" + names + "\n" + body;
    return Hex(Mac(Mac(Mac(Mac(Mac(Encoding.UTF8.GetBytes("AWS4" + secret), day), reg), "s3"), "aws4_request"), "AWS4-HMAC-SHA256\n" + at + "\n" + scope + "\n" + Sha(Encoding.UTF8.GetBytes(text))));
  }
  static string Stamp() { return DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmss'Z'", CultureInfo.InvariantCulture); }
  static string Query(IEnumerable<KeyValuePair<string, string>> q) { return string.Join("&", q.Select(x => new KeyValuePair<string, string>(Enc(x.Key, false), Enc(x.Value, false))).OrderBy(x => x.Key, StringComparer.Ordinal).ThenBy(x => x.Value, StringComparer.Ordinal).Select(x => x.Key + "=" + x.Value)); }
  static SortedDictionary<string, string> Heads(string host) { return new SortedDictionary<string, string>(StringComparer.Ordinal) { { "host", host } }; }
  static Dictionary<string, string> Q(params string[] a) { var d = new Dictionary<string, string>(); for (int i = 0; i < a.Length; i += 2) if (a[i + 1] != null) d[a[i]] = a[i + 1]; return d; }
  static string PathOf(string at, string b, string k) { return new Uri(at).AbsolutePath.TrimEnd('/') + "/" + (b == null ? "" : Enc(b, false) + (k == null ? "" : "/" + Enc(k, true))); }
  /** Đường dẫn dùng được trong một thời gian, để gửi, tải hoặc đưa cho người khác. */
  string Link(string method, string b, string k, int secs, Dictionary<string, string> q) {
    if (Aws) Learn(b); var at = RootOf(b); var reg = RegionOf(b); var u = new Uri(at); var t = Stamp(); q["X-Amz-Algorithm"] = "AWS4-HMAC-SHA256"; q["X-Amz-Credential"] = key + "/" + t.Substring(0, 8) + "/" + reg + "/s3/aws4_request"; q["X-Amz-Date"] = t; q["X-Amz-Expires"] = secs.ToString(); q["X-Amz-SignedHeaders"] = "host";
    string names; var path = PathOf(at, b, k); var qs = Query(q); return u.GetLeftPart(UriPartial.Authority) + path + "?" + qs + "&X-Amz-Signature=" + Sign(method, path, qs, Heads(u.Authority), "UNSIGNED-PAYLOAD", t, reg, out names);
  }
  void Learn(string b) { lock (regions) if (regions.ContainsKey(b)) return; Send("HEAD", b, null, null, null, null, r => { }); lock (regions) if (!regions.ContainsKey(b)) regions[b] = home; }
  XmlElement Xml(string method, string b, string k, Dictionary<string, string> q, byte[] body = null, Dictionary<string, string> extra = null) {
    string t = null; Send(method, b, k, q, body, extra, r => { using (var s = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) t = s.ReadToEnd().Trim(); }); if (t == "") return null; var d = Doc(t); if (d == null) throw new ApiError("Địa chỉ này không phải kho S3. Kiểm tra lại địa chỉ.", 0);
    if (d.LocalName == "Error") throw Bad(200, Val(d, "Code"), Val(d, "Message"), k); return d; // chép file và ghép phần có thể báo lỗi trong câu trả lời 200
  }
  static XmlElement Doc(string t) { try { var d = new XmlDocument { XmlResolver = null }; using (var r = XmlReader.Create(new StringReader(t), new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, CheckCharacters = false })) d.Load(r); return d.DocumentElement; } catch (XmlException) { return null; } }
  static IEnumerable<XmlElement> Kids(XmlElement e, string n) { return e == null ? new XmlElement[0] : e.ChildNodes.OfType<XmlElement>().Where(x => x.LocalName == n); }
  static string Val(XmlElement e, string n) { var x = Kids(e, n).FirstOrDefault(); return x == null ? "" : x.InnerText; }
  void Send(string method, string b, string k, Dictionary<string, string> q, byte[] body, Dictionary<string, string> extra, Action<HttpWebResponse> done) {
    if (b != null && !Regex.IsMatch(b, @"^[A-Za-z0-9][A-Za-z0-9._-]{1,254}$")) throw new ApiError("Tên kho không hợp lệ.", 400); if (k == "") throw new ApiError("Thiếu tên file.", 400); bool moved = false;
    for (int go = 1; ; go++) {
      var at = RootOf(b); var reg = RegionOf(b); var u = new Uri(at); var path = PathOf(at, b, k); var qs = Query(q ?? new Dictionary<string, string>()); var t = Stamp(); var hash = Sha(body ?? new byte[0]); var h = Heads(u.Authority); h["x-amz-content-sha256"] = hash; h["x-amz-date"] = t; if (extra != null) foreach (var x in extra) h[x.Key] = x.Value;
      string names; var sig = Sign(method, path, qs, h, hash, t, reg, out names); var r = Api.Make(method, u.GetLeftPart(UriPartial.Authority) + path + (qs == "" ? "" : "?" + qs)); r.Timeout = trying ? 20000 : method == "PUT" || method == "POST" ? 30 * 60000 : 60000; r.ReadWriteTimeout = Math.Max(r.ReadWriteTimeout, r.Timeout);
      foreach (var x in h) if (x.Key == "content-type") r.ContentType = x.Value; else if (x.Key != "host") r.Headers[x.Key] = x.Value; r.Headers["Authorization"] = "AWS4-HMAC-SHA256 Credential=" + key + "/" + t.Substring(0, 8) + "/" + reg + "/s3/aws4_request, SignedHeaders=" + names + ", Signature=" + sig;
      int code = 0; string text = "", hint = null;
      try {
        if (body != null) { r.ContentLength = body.Length; using (var s = r.GetRequestStream()) s.Write(body, 0, body.Length); } else if (method == "PUT" || method == "POST") r.ContentLength = 0;
        using (var a = (HttpWebResponse)r.GetResponse()) { code = (int)a.StatusCode; if (code < 300) { done(a); return; } hint = a.Headers["x-amz-bucket-region"]; text = Read(a); }
      } catch (IOException) { } catch (WebException e) { var a = e.Response as HttpWebResponse; if (a != null) using (a) { code = (int)a.StatusCode; hint = a.Headers["x-amz-bucket-region"]; try { text = Read(a); } catch (IOException) { } } else if (e.Status == WebExceptionStatus.TrustFailure) throw new ApiError("Chứng chỉ https của địa chỉ S3 không hợp lệ.", 0); }
      var d = Doc(text); if (hint == null && d != null && Val(d, "Region") != "") hint = Val(d, "Region"); if (!moved && b != null && !string.IsNullOrEmpty(hint) && hint != reg && code >= 300 && code < 500) { lock (regions) regions[b] = hint; moved = true; continue; }
      if ((code == 0 || code == 500 || code == 502 || code == 503) && go < 3 && method != "POST" && !trying) { Thread.Sleep(go * 700); continue; }
      if (code == 0) throw new ApiError("Không kết nối được " + u.Authority + ". Kiểm tra mạng và địa chỉ S3.", 0); throw Bad(code, d == null ? "" : Val(d, "Code"), d == null ? "" : Val(d, "Message"), k);
    }
  }
  static string Read(HttpWebResponse r) { using (var s = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) return s.ReadToEnd(); }
  static S3Error Bad(int code, string c, string msg, string k) {
    if (c == "") c = code == 403 ? "AccessDenied" : code == 404 ? (k == null ? "NoSuchBucket" : "NoSuchKey") : ""; string m;
    switch (c) {
      case "InvalidAccessKeyId": return new S3Error("Access key không đúng hoặc đã bị xoá.", 401, c);
      case "SignatureDoesNotMatch": m = "Secret key không đúng."; break; case "RequestTimeTooSkewed": m = "Đồng hồ của máy bị sai giờ. Chỉnh lại giờ Windows rồi thử lại."; break; case "ExpiredToken": case "TokenRefreshRequired": return new S3Error("Khoá đã hết hạn.", 401, c);
      case "AccessDenied": case "AllAccessDisabled": m = "Khoá này không có quyền làm việc đó."; break; case "NoSuchBucket": m = "Không tìm thấy kho này."; break; case "NoSuchKey": case "NoSuchVersion": m = "File không còn trong kho."; break;
      case "BucketAlreadyExists": m = "Tên kho đã có người dùng. Hãy chọn tên khác."; break; case "BucketAlreadyOwnedByYou": m = "Bạn đã có kho tên này."; break; case "BucketNotEmpty": m = "Kho còn file hoặc bản cũ nên chưa xoá được. Hãy xoá hết file và dọn thùng rác trước."; break; case "InvalidBucketName": m = "Tên kho không hợp lệ."; break; case "TooManyBuckets": m = "Bạn đã dùng hết số kho được phép."; break;
      case "XMinioStorageFull": case "XMinioAdminBucketQuotaExceeded": case "QuotaExceeded": m = "Kho đã hết dung lượng."; code = 413; break; case "InvalidTag": m = "Nơi lưu trữ này không nhận thẻ đó. Hãy viết không dấu, chỉ dùng chữ, số và dấu cách."; break; case "NotImplemented": m = "Nơi lưu trữ này không hỗ trợ việc đó."; break; default: m = "Kho S3 báo lỗi" + (c != "" ? " " + c : code > 0 ? " " + code : "") + "." + (msg == "" ? "" : " " + msg); break;
    }
    return new S3Error(m, code == 200 ? 500 : c == "NoSuchKey" || c == "NoSuchBucket" || c == "NoSuchVersion" ? 404 : code, c);
  }

  /* ---- Kho ---- */
  static Dictionary<string, object> D(params object[] a) { var d = new Dictionary<string, object>(); for (int i = 0; i < a.Length; i += 2) d[(string)a[i]] = a[i + 1]; return d; }
  List<KeyValuePair<string, string>> Names() {
    if (only != "") return new List<KeyValuePair<string, string>> { new KeyValuePair<string, string>(only, null) }; var l = new List<KeyValuePair<string, string>>(); string next = null;
    do { var x = Xml("GET", null, null, next == null ? null : Q("continuation-token", next)); if (x == null || x.LocalName != "ListAllMyBucketsResult") throw new ApiError("Địa chỉ này không phải kho S3. Kiểm tra lại địa chỉ.", 0); foreach (var b in Kids(Kids(x, "Buckets").FirstOrDefault(), "Bucket")) l.Add(new KeyValuePair<string, string>(Val(b, "Name"), Val(b, "CreationDate"))); next = Val(x, "ContinuationToken"); } while (next != ""); return l;
  }
  bool Keeps(string b) {
    lock (keeps) { KeyValuePair<bool, DateTime> v; if (keeps.TryGetValue(b, out v) && v.Value > DateTime.UtcNow) return v.Key; } bool on = false; try { on = Val(Xml("GET", b, null, Q("versioning", "")), "Status") == "Enabled"; } catch (S3Error e) { if (e.Status == 401) throw; } catch (ApiError) { return false; } // không được hỏi thì coi như không giữ, để lời nhắc khi xoá luôn thận trọng
    lock (keeps) keeps[b] = new KeyValuePair<bool, DateTime>(on, DateTime.UtcNow.AddMinutes(5)); return on;
  }
  object[] Buckets() {
    var l = Names(); var on = new bool[l.Count]; Exception bad = null; Parallel.For(0, l.Count, new ParallelOptions { MaxDegreeOfParallelism = 6 }, i => { try { on[i] = Keeps(l[i].Key); } catch (Exception e) { bad = e; } }); if (bad != null) throw bad;
    return l.Select((x, i) => (object)D("name", x.Key, "versioning", on[i], "public", false, "bytes", 0, "objects", 0, "expireDays", 0, "noncurrentDays", 0, "createdAt", string.IsNullOrEmpty(x.Value) ? null : x.Value)).ToArray();
  }
  void SetKeeps(string b, bool on) { Xml("PUT", b, null, Q("versioning", ""), Encoding.UTF8.GetBytes("<VersioningConfiguration xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\"><Status>" + (on ? "Enabled" : "Suspended") + "</Status></VersioningConfiguration>")); lock (keeps) keeps.Remove(b); }

  /* ---- File ---- */
  class Obj { public string Key, At, Tag; public long Size; } class Sheet { public List<Obj> Files; public List<string> Dirs; public string Next; }
  static string Name(XmlElement x, string n, bool url) { var s = Val(x, n); return url ? Uri.UnescapeDataString(s.Replace('+', ' ')) : s; }
  Sheet Page(string b, string prefix, string next, bool flat, int max) {
    var x = Xml("GET", b, null, Q("list-type", "2", "encoding-type", "url", "prefix", prefix, "max-keys", max.ToString(), "delimiter", flat ? null : "/", "continuation-token", next)); if (x == null || x.LocalName != "ListBucketResult") throw new ApiError("Địa chỉ này không phải kho S3. Kiểm tra lại địa chỉ.", 0); bool url = Val(x, "EncodingType") == "url";
    return new Sheet { Files = Kids(x, "Contents").Select(o => new Obj { Key = Name(o, "Key", url), Size = long.Parse(Val(o, "Size")), At = Val(o, "LastModified"), Tag = Val(o, "ETag").Trim('"') }).ToList(), Dirs = Kids(x, "CommonPrefixes").Select(o => Name(o, "Prefix", url)).ToList(), Next = Val(x, "IsTruncated") == "true" ? Val(x, "NextContinuationToken") : null };
  }
  IEnumerable<Obj> Every(string b, string prefix) { string next = null; do { var p = Page(b, prefix, next, true, 1000); foreach (var o in p.Files) yield return o; next = p.Next; } while (!string.IsNullOrEmpty(next)); }
  Dictionary<string, object> Show(string b, Obj o) { return D("key", o.Key, "size", o.Size, "modified", o.At, "etag", o.Tag, "thumb", o.Size < 5 << 20 && Regex.IsMatch(o.Key, @"\.(jpe?g|png|gif|bmp)$", RegexOptions.IgnoreCase) ? Give(b, o.Key, true, 3600, null) : null); }
  string Give(string b, string k, bool inline, int secs, string version) { return Link("GET", b, k, secs, Q("versionId", version, "response-content-disposition", (inline ? "inline" : "attachment") + "; filename*=UTF-8''" + Enc(Store.Last(k), false))); }
  Dictionary<string, object> Head(string b, string k, string version = null) { Dictionary<string, object> d = null; Send("HEAD", b, k, Q("versionId", version), null, null, r => { DateTime t; d = D("key", k, "size", r.ContentLength, "type", r.ContentType, "etag", (r.Headers["ETag"] ?? "").Trim('"'), "modified", DateTime.TryParse(r.Headers["Last-Modified"], CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out t) ? t.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture) : null, "url", null); }); return d; }
  static string Safe(string s) { return System.Security.SecurityElement.Escape(s).Replace("\r", "&#13;").Replace("\n", "&#10;").Replace("\t", "&#9;"); }
  void Erase(string b, List<KeyValuePair<string, string>> l) { // tên file -> mã bản, null là bản hiện tại
    for (int i = 0; i < l.Count; i += 1000) {
      var some = l.Skip(i).Take(1000).ToList(); var body = Encoding.UTF8.GetBytes("<Delete xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\"><Quiet>true</Quiet>" + string.Concat(some.Select(x => "<Object><Key>" + Safe(x.Key) + "</Key>" + (x.Value == null ? "" : "<VersionId>" + Safe(x.Value) + "</VersionId>") + "</Object>")) + "</Delete>"); string md; using (var m = MD5.Create()) md = Convert.ToBase64String(m.ComputeHash(body)); XmlElement r = null; bool one = false;
      try { r = Xml("POST", b, null, Q("delete", ""), body, new Dictionary<string, string> { { "content-md5", md }, { "content-type", "application/xml" } }); } catch (S3Error e) { if (e.Code != "NotImplemented" && e.Status != 501 && e.Status != 405) throw; one = true; }
      if (one) foreach (var x in some) Send("DELETE", b, x.Key, Q("versionId", x.Value), null, null, a => { }); var err = Kids(r, "Error").ToList(); if (err.Count > 0) throw new ApiError("Còn " + err.Count.ToString("N0") + " file chưa xoá được. " + Bad(403, Val(err[0], "Code"), Val(err[0], "Message"), "").Message, 403);
    }
  }
  List<string> Spread(string b, IEnumerable<string> keys) { var l = new List<string>(); var had = new HashSet<string>(); foreach (var k in keys) { if (string.IsNullOrEmpty(k)) throw new ApiError("Thiếu tên file.", 400); if (!k.EndsWith("/")) { if (had.Add(k)) l.Add(k); } else foreach (var o in Every(b, k)) if (had.Add(o.Key)) l.Add(o.Key); } return l; }
  public static long Whole = 5L << 30, Piece = 512L << 20, Single = 64L << 20, Least = 16L << 20; // một lệnh chép tối đa 5 GB, file lớn hơn phải chép từng phần
  void Copy(string b, string k, string to, string toKey, string version, long size) {
    var from = "/" + Enc(b, false) + "/" + Enc(k, true) + (version == null ? "" : "?versionId=" + Enc(version, false)); if (size <= Whole) { if (Kids(Xml("PUT", to, toKey, null, null, new Dictionary<string, string> { { "x-amz-copy-source", from } }), "ETag").Any()) return; throw new ApiError("Chưa chắc file đã được chép xong. Hãy thử lại.", 500); }
    var h = Head(b, k, version); var id = Val(Xml("POST", to, toKey, Q("uploads", ""), null, new Dictionary<string, string> { { "content-type", h["type"] as string ?? "application/octet-stream" } }), "UploadId"); long part = Math.Max(Piece, size / 9000 + 1);
    try { var tags = new List<string>(); for (long at = 0; at < size; at += part) tags.Add(Val(Xml("PUT", to, toKey, Q("partNumber", (tags.Count + 1).ToString(), "uploadId", id), null, new Dictionary<string, string> { { "x-amz-copy-source", from }, { "x-amz-copy-source-range", "bytes=" + at + "-" + (Math.Min(size, at + part) - 1) } }), "ETag")); Join(to, toKey, id, tags); } catch { try { Send("DELETE", to, toKey, Q("uploadId", id), null, null, r => { }); } catch (ApiError) { } throw; }
  }
  void Join(string b, string k, string id, List<string> tags) { if (tags.Any(t => t == "")) throw new ApiError("Kho lưu trữ không nhận đủ các phần của file.", 500); var r = Xml("POST", b, k, Q("uploadId", id), Encoding.UTF8.GetBytes("<CompleteMultipartUpload xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\">" + string.Concat(tags.Select((t, i) => "<Part><PartNumber>" + (i + 1) + "</PartNumber><ETag>" + Safe(t) + "</ETag></Part>")) + "</CompleteMultipartUpload>")); if (r == null || Val(r, "ETag") == "") throw new ApiError("Kho lưu trữ chưa ghép xong file. Hãy thử lại.", 500); }
  /** File x và thư mục x cùng tên: nhiều kho S3 giấu các file trong thư mục khỏi danh sách, nhìn như bị mất. */
  void NoClash(string b, string k) { var n = k.TrimEnd('/'); bool dir = k.EndsWith("/"); var p = Page(b, n + (dir ? "" : "/"), null, true, 1); if (p.Files.Count > 0 && (!dir || p.Files[0].Key == n)) throw new ApiError("Đã có " + (dir ? "file" : "thư mục") + " tên " + Store.Last(k) + ". Hãy chọn tên khác.", 409); }
  int Shift(string b, string mode, string[] keys, string dest, string to, string name) {
    if (!new[] { "move", "copy", "rename" }.Contains(mode)) throw new ApiError("Thao tác không hợp lệ.", 400); dest = dest ?? b; if (name != null && (keys.Length != 1 || name.Trim() == "" || name.Contains("/"))) throw new ApiError("Tên mới không hợp lệ.", 400); if (mode == "rename") { if (name == null) throw new ApiError("Tên mới không hợp lệ.", 400); name = name.Trim(); dest = b; } var jobs = new List<KeyValuePair<Obj, string>>(); var pinned = new List<KeyValuePair<string, string>>();
    foreach (var k in keys) {
      if (string.IsNullOrEmpty(k)) throw new ApiError("Thiếu tên file.", 400); bool dir = k.EndsWith("/"); var up = k.Substring(0, k.TrimEnd('/').LastIndexOf('/') + 1); var into = (mode == "rename" ? up : to ?? "") + (name ?? Store.Last(k)) + (dir ? "/" : ""); if (dest == b && into == k) throw new ApiError("Nguồn và đích trùng nhau.", 400); if (dir && dest == b && into.StartsWith(k, StringComparison.Ordinal)) throw new ApiError("Không thể đưa thư mục vào chính nó.", 400);
      if (mode == "rename") { var p = Page(b, into, null, true, 1); if (p.Files.Any(o => dir || o.Key == into)) throw new ApiError("Đã có mục trùng tên.", 409); } NoClash(dest, into); pinned.Add(new KeyValuePair<string, string>(k, into));
      if (dir) foreach (var o in Every(b, k)) jobs.Add(new KeyValuePair<Obj, string>(o, into + o.Key.Substring(k.Length))); else jobs.Add(new KeyValuePair<Obj, string>(new Obj { Key = k, Size = Convert.ToInt64(Head(b, k)["size"]) }, into));
    }
    foreach (var j in jobs) { Copy(b, j.Key.Key, dest, j.Value, null, j.Key.Size); if (mode != "copy") Send("DELETE", b, j.Key.Key, null, null, null, r => { }); } if (mode != "copy") foreach (var p in pinned) Pin(b, p.Key, dest, p.Value); return jobs.Count;
  }

  /* ---- Headers, thẻ và quyền của từng file ---- */
  static readonly string[] Plain = { "content-type", "cache-control", "content-disposition", "content-encoding", "content-language" }; const string Own = "x-amz-meta-";
  static Dictionary<string, string> Texts(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v is Dictionary<string, object> ? ((Dictionary<string, object>)v).ToDictionary(x => x.Key.Trim().ToLowerInvariant(), x => ((x.Value as string) ?? "").Trim()) : new Dictionary<string, string>(); }
  static readonly string[] Wire = { "content-length", "content-type", "connection", "keep-alive", "transfer-encoding", "accept-ranges", "vary", "etag" }; // nói về lượt hỏi, không nói về kho
  Dictionary<string, object> Labels(string b, string k) {
    var heads = new Dictionary<string, object>(); var meta = new Dictionary<string, object>(); var rest = new Dictionary<string, object>(); string tag = "";
    Send("HEAD", b, k, null, null, null, r => { tag = (r.Headers["ETag"] ?? "").Trim('"'); foreach (var n in r.Headers.AllKeys) { var l = n.ToLowerInvariant(); var v = r.Headers[n]; if (Plain.Contains(l)) heads[l] = v; else if (l.StartsWith(Own)) meta[l.Substring(Own.Length)] = v; else if (l == "content-length" || l == "last-modified" || l == "etag" || l == "expires" || l == "x-amz-version-id" || l == "x-amz-storage-class" || l == "x-amz-website-redirect-location" || l.StartsWith("x-amz-server-side-encryption")) rest[l] = v; } });
    return D("etag", tag, "headers", heads, "meta", meta, "fixed", rest);
  }
  /** Kho S3 không sửa headers tại chỗ được: phải chép file đè lên chính nó, nên mọi thứ đi kèm phải được gửi lại. */
  void Relabel(string b, string k, string etag, Dictionary<string, string> heads, Dictionary<string, string> meta) {
    foreach (var x in heads) if (!Plain.Contains(x.Key)) throw new ApiError("Không đổi được header " + x.Key + ".", 400); foreach (var x in meta) if (!Regex.IsMatch(x.Key, "^[a-z0-9][a-z0-9._-]{0,99}$")) throw new ApiError("Tên header riêng chỉ gồm chữ không dấu, số, dấu gạch và dấu chấm.", 400);
    foreach (var x in heads.Concat(meta)) if (!Regex.IsMatch(x.Value, @"^[\x20-\x7e]*$")) throw new ApiError("Giá trị của " + x.Key + " chỉ được dùng chữ không dấu, số và ký hiệu.", 400);
    var now = Labels(b, k); if (!string.IsNullOrEmpty(etag) && (string)now["etag"] != etag) throw new ApiError("File vừa được sửa ở nơi khác. Hãy mở lại rồi thử lại.", 409); var rest = (Dictionary<string, object>)now["fixed"]; object v;
    if (rest.TryGetValue("content-length", out v) && long.Parse((string)v) > 5L << 30) throw new ApiError("File trên 5 GB không sửa headers được. Hãy gửi lại file.", 400);
    var h = new Dictionary<string, string> { { "x-amz-copy-source", "/" + Enc(b, false) + "/" + Enc(k, true) }, { "x-amz-copy-source-if-match", "\"" + now["etag"] + "\"" }, { "x-amz-metadata-directive", "REPLACE" }, { "content-type", "application/octet-stream" } };
    foreach (var x in heads) if (x.Value != "") h[x.Key] = x.Value; foreach (var x in meta) if (x.Value != "") h[Own + x.Key] = x.Value;
    foreach (var n in new[] { "expires", "x-amz-storage-class", "x-amz-website-redirect-location", "x-amz-server-side-encryption", "x-amz-server-side-encryption-aws-kms-key-id" }) if (rest.TryGetValue(n, out v) && !string.IsNullOrEmpty(v as string)) h[n] = (string)v;
    // Chép đè làm quyền riêng của file về mặc định, nên đọc trước và đặt lại cùng lúc.
    try { var l = Grants(b, k); if (l.Any(g => !g.Owner)) foreach (var g in l.Where(g => g.Raw != null).GroupBy(g => g.Code)) h["x-amz-grant-" + g.Key.ToLowerInvariant().Replace('_', '-')] = string.Join(", ", g.Select(x => x.Raw)); }
    catch (S3Error e) { if (e.Status == 401) throw; if (Aws && e.Code == "AccessDenied") throw new ApiError("Khoá này không xem được quyền của file, nên app không sửa headers để khỏi làm mất quyền đang đặt.", 403); }
    try { if (!Kids(Xml("PUT", b, k, null, null, h), "ETag").Any()) throw new ApiError("Chưa chắc headers đã được lưu. Hãy bấm Làm mới để xem lại.", 500); } catch (S3Error e) { if (e.Status == 412) throw new ApiError("File vừa được sửa ở nơi khác. Hãy mở lại rồi thử lại.", 409); throw; }
  }
  void Retag(string b, string k, List<KeyValuePair<string, string>> l) {
    if (l.Count > (k == null ? 50 : 10)) throw new ApiError(k == null ? "Mỗi kho có tối đa 50 thẻ." : "Mỗi file có tối đa 10 thẻ.", 400); if (l.Select(x => x.Key).Distinct().Count() != l.Count) throw new ApiError("Có hai thẻ trùng tên.", 400); if (l.Any(x => x.Key == "" || x.Key.Length > 128 || x.Value.Length > 256)) throw new ApiError("Tên thẻ dài từ 1 đến 128 ký tự, giá trị tối đa 256 ký tự.", 400);
    if (l.Any(x => !Regex.IsMatch(x.Key + x.Value, @"^[\p{L}\p{M}\p{N} +\-=._:/@]*$"))) throw new ApiError("Thẻ chỉ gồm chữ, số, dấu cách và các dấu + - = . _ : / @", 400); if (l.Count == 0) try { Send("DELETE", b, k, Q("tagging", ""), null, null, r => { }); return; } catch (S3Error e) { if (e.Code != "AccessDenied") throw; } // khoá chỉ được sửa thẻ thì lưu danh sách trống
    var body = Encoding.UTF8.GetBytes("<Tagging xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\"><TagSet>" + string.Concat(l.Select(x => "<Tag><Key>" + Safe(x.Key) + "</Key><Value>" + Safe(x.Value) + "</Value></Tag>")) + "</TagSet></Tagging>"); string md; using (var m = MD5.Create()) md = Convert.ToBase64String(m.ComputeHash(body));
    Send("PUT", b, k, Q("tagging", ""), body, new Dictionary<string, string> { { "content-md5", md }, { "content-type", "application/xml" } }, r => { });
  }
  class Grant { public string Who, Kind, Right, Code, Raw; public bool Owner; }
  static readonly Dictionary<string, string> Rights = new Dictionary<string, string> { { "FULL_CONTROL", "Toàn quyền" }, { "READ", "Xem và tải về" }, { "WRITE", "Ghi" }, { "READ_ACP", "Xem quyền" }, { "WRITE_ACP", "Đổi quyền" } };
  /** Ai cũng làm được gì theo bucket policy: "" là không có, null là khoá này không được xem. Có điều kiện hoặc luật cấm thì chỉ nói là có, không đoán. */
  string Policy(string b, out bool all) {
    all = false; string t = null; try { Send("GET", b, null, Q("policy", ""), null, null, r => { using (var s = new System.IO.StreamReader(r.GetResponseStream(), Encoding.UTF8)) t = s.ReadToEnd(); }); } catch (S3Error e) { if (e.Status == 404 || e.Code == "NoSuchBucketPolicy") return ""; if (e.Status == 0 || e.Status == 401) throw; return null; }
    Dictionary<string, object> d; try { d = new System.Web.Script.Serialization.JavaScriptSerializer().DeserializeObject(t) as Dictionary<string, object>; } catch (ArgumentException) { return null; } catch (InvalidOperationException) { return null; } if (d == null || !d.ContainsKey("Statement")) return "";
    Func<object, string[]> many = v => v is string ? new[] { (string)v } : v is IList ? ((IList)v).OfType<string>().ToArray() : new string[0]; bool read = false, list = false, write = false, odd = false, whole = false;
    foreach (var s in d["Statement"] is IList ? ((IList)d["Statement"]).OfType<Dictionary<string, object>>() : new[] { d["Statement"] }.OfType<Dictionary<string, object>>()) {
      object p; if (!s.TryGetValue("Principal", out p)) { odd = true; continue; } var who = p as Dictionary<string, object>; bool any = many(p).Contains("*") || (who != null && who.ContainsKey("AWS") && many(who["AWS"]).Contains("*")); if (!any) { odd = true; continue; }
      if (s.ContainsKey("Condition") || s.ContainsKey("NotAction") || s.ContainsKey("NotResource") || !s.ContainsKey("Action") || !s.ContainsKey("Effect") || !"Allow".Equals(s["Effect"])) { odd = true; continue; }
      foreach (var a in many(s["Action"]).Select(x => x.ToLowerInvariant())) { Func<string, bool> hits = n => Regex.IsMatch(n, "^" + Regex.Escape(a).Replace("\\*", ".*") + "$"); if (hits("s3:getobject")) { read = true; if (s.ContainsKey("Resource") && many(s["Resource"]).Any(x => x == "*" || x.EndsWith(":::" + b + "/*") || x.EndsWith(":::*"))) whole = true; } if (hits("s3:listbucket")) list = true; if (hits("s3:putobject") || hits("s3:deleteobject")) write = true; }
    }
    all = read || list || write; if (!all) return odd ? "Có luật riêng, xem ở trang của nhà cung cấp" : ""; return string.Join(", ", new[] { read ? whole ? "xem và tải mọi file" : "xem và tải một số thư mục" : null, list ? "xem danh sách file" : null, write ? "ghi hoặc xoá file" : null }.Where(x => x != null)) + (odd ? ", kèm luật riêng" : "");
  }
  object[] StoreRights(string b) {
    var l = Grants(b, null).Select(g => (object)D("who", g.Owner ? "Chủ kho" + g.Who.Substring(8) : g.Who, "kind", g.Kind, "right", g.Code == "READ" ? "Xem danh sách file" : g.Code == "WRITE" ? "Thêm, sửa, xoá file" : g.Right, "owner", g.Owner)).ToList();
    bool all; var p = Policy(b, out all); if (p != "") l.Add(D("who", all ? "Mọi người" : "Bucket policy", "kind", "policy", "right", p == null ? "Khoá này không được xem" : char.ToUpper(p[0]) + p.Substring(1), "owner", false, "open", all)); return l.ToArray();
  }
  List<Grant> Grants(string b, string k) {
    var x = Xml("GET", b, k, Q("acl", "")); var own = Val(Kids(x, "Owner").FirstOrDefault(), "ID"); return Kids(Kids(x, "AccessControlList").FirstOrDefault(), "Grant").Select(g => {
      var t = Kids(g, "Grantee").FirstOrDefault(); var id = Val(t, "ID"); var uri = Val(t, "URI"); var mail = Val(t, "EmailAddress"); var code = Val(g, "Permission"); string right; if (!Rights.TryGetValue(code, out right)) right = code; bool mine = uri == "" && mail == "" && id == own; var show = Val(t, "DisplayName");
      return new Grant { Owner = mine, Code = code, Right = right, Kind = uri.EndsWith("/AllUsers") ? "all" : uri != "" ? "group" : "user", Who = uri.EndsWith("/AllUsers") ? "Mọi người" : uri.EndsWith("/AuthenticatedUsers") ? "Mọi tài khoản của nhà cung cấp này" : uri != "" ? uri : mine ? "Chủ file" + (show == "" ? "" : " (" + show + ")") : show != "" ? show : mail != "" ? mail : id, Raw = uri != "" ? "uri=\"" + uri + "\"" : mail != "" ? "emailAddress=\"" + mail + "\"" : id != "" ? "id=\"" + id + "\"" : null };
    }).ToList();
  }

  /* ---- Bản cũ và thùng rác ---- */
  class Ver { public string Key, Id, At; public bool Last, Gone; public long Size; }
  IEnumerable<Ver> Vers(string b, string prefix) {
    string k = null, v = null; do { var x = Xml("GET", b, null, Q("versions", "", "encoding-type", "url", "prefix", prefix, "key-marker", k, "version-id-marker", v)); bool url = Val(x, "EncodingType") == "url"; foreach (var o in x.ChildNodes.OfType<XmlElement>().Where(o => o.LocalName == "Version" || o.LocalName == "DeleteMarker")) yield return new Ver { Key = Name(o, "Key", url), Id = Val(o, "VersionId"), At = Val(o, "LastModified"), Last = Val(o, "IsLatest") == "true", Gone = o.LocalName == "DeleteMarker", Size = o.LocalName == "Version" ? long.Parse(Val(o, "Size")) : 0 };
      if (Val(x, "IsTruncated") != "true") yield break; k = Name(x, "NextKeyMarker", url); v = Val(x, "NextVersionIdMarker"); if (v == "") v = null; } while (k != "");
  }
  void Restore(string b, string k, string marker, string version) {
    if (string.IsNullOrEmpty(k)) throw new ApiError("Thiếu tên file.", 400); if (!string.IsNullOrEmpty(marker)) { if (!Vers(b, k).TakeWhile(x => x.Key == k).Any(x => x.Gone && x.Last && x.Id == marker)) throw new ApiError("File này không còn trong thùng rác.", 404); Send("DELETE", b, k, Q("versionId", marker), null, null, r => { }); return; } // chỉ gỡ khi đúng là dấu xoá
    if (string.IsNullOrEmpty(version)) throw new ApiError("Thiếu bản cần lấy.", 400); Copy(b, k, b, k, version, Convert.ToInt64(Head(b, k, version)["size"]));
  }
  void Purge(string b, string[] keys) {
    var all = Vers(b, "").ToList(); var gone = new HashSet<string>(all.Where(x => x.Gone && x.Last).Select(x => x.Key)); var only1 = keys == null ? null : new HashSet<string>(keys);
    var l = all.Where(x => (x.Gone || !x.Last) && (only1 == null || (only1.Contains(x.Key) && gone.Contains(x.Key)))).ToList(); // bản dữ liệu trước, dấu xoá sau: dừng giữa chừng thì file cũ không sống lại
    foreach (var some in new[] { l.Where(x => !x.Gone), l.Where(x => x.Gone) }) Erase(b, some.Select(x => new KeyValuePair<string, string>(x.Key, x.Id)).ToList());
  }

  /* ---- Dung lượng ---- */
  static readonly Dictionary<string, string> Sorts = new Dictionary<string, string> { { "image", "jpg jpeg png gif webp avif svg bmp heic heif tif tiff ico psd raw cr2 nef" }, { "video", "mp4 mov mkv avi webm m4v wmv flv mpg mpeg 3gp" }, { "audio", "mp3 wav flac m4a aac ogg wma opus" }, { "doc", "pdf doc docx xls xlsx ppt pptx txt md csv rtf odt ods odp epub" }, { "zip", "zip rar 7z tar gz tgz bz2 xz iso" } };
  static readonly Dictionary<string, string> SortOf = Sorts.SelectMany(s => s.Value.Split(' ').Select(x => new { x, s.Key })).ToDictionary(x => x.x, x => x.Key);
  Dictionary<string, object> Stats(string b) {
    bool cut = false; var l = new List<Obj>(); foreach (var o in Every(b, "")) { if (o.Key.EndsWith("/") && o.Size == 0) continue; if (l.Count >= 300000) { cut = true; break; } l.Add(o); }
    Func<string, string> sort = k => { var n = Store.Last(k); int i = n.LastIndexOf('.'); string s; return i >= 0 && SortOf.TryGetValue(n.Substring(i + 1).ToLowerInvariant(), out s) ? s : "other"; }; var by = l.GroupBy(o => sort(o.Key)).ToDictionary(g => g.Key, g => g.ToList());
    var same = l.Where(o => o.Size > 0 && o.Tag != "").GroupBy(o => o.Tag + ":" + o.Size).Where(g => g.Count() > 1).Select(g => new { Id = g.Key, Size = g.First().Size, Files = g.OrderBy(o => o.At, StringComparer.Ordinal).ThenBy(o => o.Key, StringComparer.Ordinal).ToList() }).OrderByDescending(g => g.Size * (g.Files.Count - 1)).ToList();
    return D("size", l.Sum(o => o.Size), "count", l.Count, "partial", cut, "kinds", Sorts.Keys.Concat(new[] { "other" }).ToDictionary(k => k, k => (object)D("size", by.ContainsKey(k) ? by[k].Sum(o => o.Size) : 0L, "count", by.ContainsKey(k) ? by[k].Count : 0)), "wasted", same.Sum(g => g.Size * (g.Files.Count - 1)),
      "biggest", l.OrderByDescending(o => o.Size).Take(200).Select(o => (object)D("key", o.Key, "size", o.Size, "modified", o.At)).ToArray(), "folders", l.GroupBy(o => o.Key.Substring(0, o.Key.IndexOf('/') + 1)).Select(g => new { g.Key, Size = g.Sum(o => o.Size), Count = g.Count() }).OrderByDescending(g => g.Size).Take(500).Select(g => (object)D("key", g.Key, "size", g.Size, "count", g.Count)).ToArray(),
      "dups", same.Take(300).Select(g => (object)D("id", g.Id, "size", g.Size, "files", g.Files.Take(200).Select(o => (object)D("key", o.Key, "modified", o.At)).ToArray())).ToArray());
  }

  /* ---- Gửi lên: mã lượt gửi mang đủ thông tin để dọn được cả sau khi mở lại app ---- */
  string Ticket(string b, string k, string id) { return "s3-" + Convert.ToBase64String(Encoding.UTF8.GetBytes(string.Join("\n", new[] { root, b, id, Uri.EscapeDataString(k) }))).TrimEnd('=').Replace('+', '-').Replace('/', '_'); }
  string[] Open(string t) { try { var s = t.Substring(3).Replace('-', '+').Replace('_', '/'); var p = Encoding.UTF8.GetString(Convert.FromBase64String(s.PadRight((s.Length + 3) / 4 * 4, '='))).Split('\n'); if (p[0] != root) throw new ApiError("Lượt gửi này thuộc kho khác.", 0); return new[] { p[1], p[2], Uri.UnescapeDataString(p[3]) }; } catch (FormatException) { throw new ApiError("Lượt gửi không hợp lệ.", 404); } catch (IndexOutOfRangeException) { throw new ApiError("Lượt gửi không hợp lệ.", 404); } }
  Dictionary<string, object> Begin(string b, string k, long size, string type) {
    if (string.IsNullOrEmpty(k) || Encoding.UTF8.GetByteCount(k) > 1024) throw new ApiError("Tên file quá dài.", 400); if (size <= Single) return D("id", Ticket(b, k, ""), "url", Link("PUT", b, k, 21600, Q()), "type", type);
    long part = Math.Max(Least, (size / 9000 / 1048576 + 1) * 1048576); var id = Val(Xml("POST", b, k, Q("uploads", ""), null, new Dictionary<string, string> { { "content-type", type ?? "application/octet-stream" } }), "UploadId"); return D("id", Ticket(b, k, id), "partSize", part, "parts", (size + part - 1) / part);
  }
  void Finish(string[] t) {
    if (t[1] == "") return; var tags = new List<string>(); string next = null; do { var x = Xml("GET", t[0], t[2], Q("uploadId", t[1], "part-number-marker", next)); foreach (var p in Kids(x, "Part")) { if (int.Parse(Val(p, "PartNumber")) != tags.Count + 1) throw new ApiError("Kho lưu trữ không nhận đủ các phần của file.", 500); tags.Add(Val(p, "ETag")); } next = Val(x, "IsTruncated") == "true" ? Val(x, "NextPartNumberMarker") : ""; } while (next != ""); Join(t[0], t[2], t[1], tags);
  }

  /* ---- Ghim: lưu trên máy này vì kho S3 không có chỗ giữ ---- */
  string Tag { get { return root + "|" + key + "\n"; } }
  void Pin(string b, string k, string to, string toKey) { var c = Config.Now; lock (c.S3Pins) { int i = c.S3Pins.IndexOf(Tag + b + "\n" + k); if (i < 0) return; if (toKey == null) c.S3Pins.RemoveAt(i); else c.S3Pins[i] = Tag + to + "\n" + toKey; c.Save(); } }
  object[] Pins() { var c = Config.Now; lock (c.S3Pins) return c.S3Pins.Where(p => p.StartsWith(Tag)).Select(p => p.Substring(Tag.Length)).Select(p => (object)D("bucket", p.Substring(0, p.IndexOf('\n')), "key", p.Substring(p.IndexOf('\n') + 1))).ToArray(); }

  /* ---- Đổi lời gọi API của web thành lệnh S3 ---- */
  object Route(string method, string path, object body) {
    int at = path.IndexOf('?'); var q = new Dictionary<string, string>(); if (at >= 0) foreach (var x in path.Substring(at + 1).Split('&')) { int i = x.IndexOf('='); q[x.Substring(0, i)] = Uri.UnescapeDataString(x.Substring(i + 1)); } var s = (at < 0 ? path : path.Substring(0, at)).Trim('/').Split('/'); var js = new JavaScriptSerializer { MaxJsonLength = 50000000 }; var d = body == null ? new Dictionary<string, object>() : js.Deserialize<Dictionary<string, object>>(js.Serialize(body));
    Func<string, string> qv = k => { string v; return q.TryGetValue(k, out v) ? v : null; }; Func<string, string> dv = k => { object v; return d.TryGetValue(k, out v) ? v as string : null; }; Func<string[]> many = () => { object v; return d.TryGetValue("keys", out v) && v is IList ? ((IList)v).Cast<string>().ToArray() : null; }; var ok = D("ok", true); var what = method + " " + s[0];
    if (what == "GET me") return D("usage", D("bytes", 0, "pending", 0), "plan", D("quota_bytes", 1e18)); if (what == "POST logout") return ok; if (what == "GET favorites") return Pins();
    if (what == "POST favorites") { var c = Config.Now; var id = Tag + dv("bucket") + "\n" + dv("key"); lock (c.S3Pins) { c.S3Pins.Remove(id); if (true.Equals(d["on"])) { if (Pins().Length >= 200) throw new ApiError("Ghim được tối đa 200 mục.", 400); c.S3Pins.Insert(0, id); } c.Save(); } return ok; }
    if (s[0] == "uploads" && s.Length > 1) { var t = Open(s[1]); if (s.Length == 4) return D("url", Link("PUT", t[0], t[2], 21600, Q("partNumber", s[3], "uploadId", t[1]))); if (method == "POST") Finish(t); else if (t[1] != "") try { Send("DELETE", t[0], t[2], Q("uploadId", t[1]), null, null, r => { }); } catch (S3Error e) { if (e.Status != 404) throw; } return ok; }
    if (s[0] != "buckets") throw new ApiError("Việc này cần tài khoản FixNhanh, không làm được khi đăng nhập bằng khoá S3.", 400);
    if (s.Length == 1) { if (method == "GET") return Buckets(); var n = dv("name") ?? ""; if (n.Length < 3) throw new ApiError("Tên kho phải từ 3 ký tự.", 400); if (only != "") throw new ApiError("Bạn đang đăng nhập cho riêng kho " + only + ". Đăng xuất rồi để trống ô Tên kho để tạo kho mới.", 400); Xml("PUT", n, null, null, Aws && home != "us-east-1" ? Encoding.UTF8.GetBytes("<CreateBucketConfiguration xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\"><LocationConstraint>" + home + "</LocationConstraint></CreateBucketConfiguration>") : null); if (true.Equals(d["versioning"])) try { SetKeeps(n, true); } catch (S3Error e) { if (e.Status == 401) throw; throw new ApiError("Đã tạo kho nhưng chưa bật được giữ bản cũ. " + e.Message, e.Status); } return ok; }
    var b = s[1]; if (s.Length == 2) { if (method == "DELETE") { Send("DELETE", b, null, null, null, null, r => { }); return ok; } if (method == "PATCH" && d.Count == 1 && d.ContainsKey("versioning")) { SetKeeps(b, true.Equals(d["versioning"])); return ok; } throw new ApiError("Việc này cần tài khoản FixNhanh, không làm được khi đăng nhập bằng khoá S3.", 400); }
    switch (method + " " + s[2]) {
      case "GET objects":
        var pre = qv("prefix") ?? ""; var find = (qv("q") ?? "").Trim(); if (find == "") { var p = Page(b, pre, qv("next"), false, 1000); return D("folders", p.Dirs.Cast<object>().ToArray(), "files", p.Files.Where(o => o.Key != pre).Select(o => (object)Show(b, o)).ToArray(), "next", p.Next); }
        var hits = new List<object>(); int seen = 0; bool cut = false; foreach (var o in Every(b, pre)) { if (!o.Key.EndsWith("/") && o.Key.Substring(pre.Length).IndexOf(find, StringComparison.OrdinalIgnoreCase) >= 0) hits.Add(Show(b, o)); if (hits.Count >= 500 || ++seen >= 50000) { cut = true; break; } } return D("folders", new object[0], "files", hits.ToArray(), "partial", cut);
      case "GET url": return D("url", Give(b, qv("key"), qv("inline") == "1", int.Parse(qv("expires") ?? "3600"), qv("version")));
      case "GET info": return Head(b, qv("key"));
      case "GET stats": return Stats(b);
      case "GET headers": if (string.IsNullOrEmpty(qv("key"))) { var raw = new Dictionary<string, object>(); Send("HEAD", b, null, null, null, null, r => { foreach (var n in r.Headers.AllKeys) if (!Wire.Contains(n.ToLowerInvariant())) raw[n.ToLowerInvariant()] = r.Headers[n]; }); return D("fixed", raw); } return Labels(b, qv("key"));
      case "POST headers": Relabel(b, dv("key"), dv("etag"), Texts(d, "headers"), Texts(d, "meta")); return ok;
      case "GET tags": if (string.IsNullOrEmpty(qv("key"))) try { return Kids(Kids(Xml("GET", b, null, Q("tagging", "")), "TagSet").FirstOrDefault(), "Tag").Select(x => (object)D("key", Val(x, "Key"), "value", Val(x, "Value"))).ToArray(); } catch (S3Error e) { if (e.Code == "NoSuchTagSet" || e.Code == "NoSuchTagSetError") return new object[0]; throw; } return Kids(Kids(Xml("GET", b, qv("key"), Q("tagging", "")), "TagSet").FirstOrDefault(), "Tag").Select(x => (object)D("key", Val(x, "Key"), "value", Val(x, "Value"))).ToArray();
      case "POST tags": Retag(b, dv("key"), ((IList)d["tags"]).Cast<Dictionary<string, object>>().Select(x => new KeyValuePair<string, string>(((string)x["key"]).Trim(), ((string)x["value"]).Trim())).ToList()); return ok;
      case "GET acl": if (string.IsNullOrEmpty(qv("key"))) return StoreRights(b); return Grants(b, qv("key")).Select(g => (object)D("who", g.Who, "kind", g.Kind, "right", g.Right, "owner", g.Owner)).ToArray();
      case "POST acl": Send("PUT", b, dv("key"), Q("acl", ""), null, new Dictionary<string, string> { { "x-amz-acl", true.Equals(d["public"]) ? "public-read" : "private" } }, r => { }); return ok;
      case "GET versions": return Vers(b, qv("key")).TakeWhile(x => x.Key == qv("key")).Where(x => !x.Gone).Select(x => (object)D("id", x.Id, "size", x.Size, "modified", x.At, "latest", x.Last)).ToArray();
      case "GET trash": return Vers(b, "").Where(x => x.Gone && x.Last).Take(1000).Select(x => (object)D("key", x.Key, "marker", x.Id, "deleted", x.At)).ToArray();
      case "POST folders": NoClash(b, dv("path").TrimEnd('/') + "/"); Send("PUT", b, dv("path").TrimEnd('/') + "/", null, null, null, r => { }); return ok;
      case "POST uploads": return Begin(b, dv("key"), Convert.ToInt64(d["size"]), dv("type"));
      case "POST delete": var ks = many() ?? new string[0]; Erase(b, Spread(b, ks).Select(k => new KeyValuePair<string, string>(k, null)).ToList()); foreach (var k in ks) Pin(b, k, null, null); return ok;
      case "POST transfer": return D("count", Shift(b, dv("mode"), many() ?? new string[0], dv("toBucket"), dv("to"), dv("name")));
      case "POST restore": Restore(b, dv("key"), dv("marker"), dv("version")); return ok;
      case "POST purge": Purge(b, many()); return ok;
    }
    throw new ApiError("Việc này cần tài khoản FixNhanh, không làm được khi đăng nhập bằng khoá S3.", 400);
  }
}
}
