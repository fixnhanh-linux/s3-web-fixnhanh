using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace FixNhanh {
class Box { public object Value; }
class ApiError : Exception { public int Status; public ApiError(string m, int s) : base(m) { Status = s; } }
/** Gọi API của web. File đi thẳng tới kho lưu trữ bằng đường dẫn đã ký, giống như trình duyệt. */
static class Api {
  static Api() { ServicePointManager.SecurityProtocol = (SecurityProtocolType)(3072 | 12288); ServicePointManager.Expect100Continue = false; ServicePointManager.DefaultConnectionLimit = 8; }
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 50000000 };

  public static HttpWebRequest Make(string method, string url) {
    var q = (HttpWebRequest)WebRequest.Create(url);
    q.Method = method; q.UserAgent = App.Agent; q.Timeout = 60000; q.ReadWriteTimeout = 120000; q.AllowAutoRedirect = false;
    return q;
  }
  static string Text(WebResponse r) { using (var s = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) return s.ReadToEnd(); }
  public static IList List(string path) { string s; return (IList)Send("GET", path, null, out s); }
  public static Dictionary<string, object> Call(string method, string path, object body, out string sid) { return Send(method, path, body, out sid) as Dictionary<string, object> ?? new Dictionary<string, object>(); }
  /** App Kho nối thẳng tới S3 thì tự trả lời ở đây, không gọi web. Trả về null là để web làm. */
  public static Func<string, string, object, Box> Direct;
  /** Được gọi sau mỗi lời gọi, kèm câu lỗi nếu hỏng. App Kho dùng để ghi nhật ký. */
  public static Action<string, string, object, string> Seen;
  static object Send(string method, string path, object body, out string sid) {
    if (Seen == null) return Send1(method, path, body, out sid);
    try { var r = Send1(method, path, body, out sid); Seen(method, path, body, null); return r; } catch (Exception e) { Seen(method, path, body, e.Message); throw; }
  }
  static object Send1(string method, string path, object body, out string sid) {
    var c = Config.Now; sid = null; if (Direct != null) { var x = Direct(method, path, body); if (x != null) return x.Value; }
    var q = Make(method, c.Server + "/api" + path);
    if (path.EndsWith("/transfer") || path.EndsWith("/delete") || path.EndsWith("/purge") || method == "DELETE") q.Timeout = 30 * 60000; // nhiều file thì máy chủ làm lâu
    q.Headers["X-Requested-With"] = "app";
    var mine = c.GetSession(); if (mine != null) q.Headers["Cookie"] = "sid=" + mine + "; __Host-sid=" + mine; // trang https dùng tên có tiền tố
    try {
      if (body != null) {
        var b = Encoding.UTF8.GetBytes(Json.Serialize(body)); q.ContentType = "application/json"; q.ContentLength = b.Length;
        using (var s = q.GetRequestStream()) s.Write(b, 0, b.Length);
      } else if (method != "GET") q.ContentLength = 0;
      using (var r = (HttpWebResponse)q.GetResponse()) {
        if ((int)r.StatusCode >= 300) throw new ApiError("Địa chỉ web không đúng (máy chủ chuyển hướng). Kiểm tra lại " + App.Site, (int)r.StatusCode);
        var set = r.Headers["Set-Cookie"];
        if (set != null) { var m = System.Text.RegularExpressions.Regex.Match(set, @"\bsid=([\w-]+)"); if (m.Success) sid = m.Groups[1].Value; }
        var t = Text(r);
        try { return Json.DeserializeObject(t); }
        catch { throw new ApiError("Địa chỉ này không phải trang FixNhanh S3. Kiểm tra lại " + App.Site, 0); }
      }
    } catch (IOException) { throw new ApiError("Mất kết nối với " + c.Server + ".", 0);
    } catch (WebException e) {
      var r = e.Response as HttpWebResponse;
      if (r == null) throw new ApiError(App.Offline ?? "Không kết nối được " + c.Server + ". Kiểm tra mạng và địa chỉ web " + App.Site, 0);
      using (r) {
        string msg = null;
        try { msg = Json.Deserialize<Dictionary<string, object>>(Text(r))["error"] as string; } catch { }
        throw new ApiError(msg ?? "Máy chủ báo lỗi " + (int)r.StatusCode + ".", (int)r.StatusCode);
      }
    }
  }
  public static Dictionary<string, object> Call(string method, string path, object body = null) { string s; return Call(method, path, body, out s); }

  static void Put(string url, string type, Func<Stream> open, long from, long len, Action<long> sent) {
    for (int attempt = 1; ; attempt++) {
      try {
        var q = Make("PUT", url);
        q.AllowWriteStreamBuffering = false; q.ContentLength = len; q.Timeout = 30 * 60000;
        if (type != null) q.ContentType = type;
        using (var src = open()) {
          src.Seek(from, SeekOrigin.Begin); var dst = q.GetRequestStream();
          try {
            var buf = new byte[81920]; long left = len;
            while (left > 0) { int n = src.Read(buf, 0, (int)Math.Min(buf.Length, left)); if (n <= 0) throw new IOException("File bị thay đổi khi đang gửi."); try { dst.Write(buf, 0, n); } catch (IOException) { throw new WebException("Mất kết nối khi gửi file."); } left -= n; sent(from + len - left); }
            try { dst.Close(); } catch (IOException) { throw new WebException("Mất kết nối khi gửi file."); }
          } catch { q.Abort(); throw; } // đóng luồng gửi dở sẽ che mất lỗi thật
        }
        using (q.GetResponse()) return;
      } catch (WebException e) {
        var r = e.Response as HttpWebResponse; int code = r == null ? 0 : (int)r.StatusCode; if (r != null) r.Close();
        if (attempt >= 3 || (code >= 400 && code < 500)) throw new ApiError(code == 0 ? "Mất kết nối khi gửi file." : "Kho lưu trữ từ chối (" + code + ").", code);
        System.Threading.Thread.Sleep(1500);
      }
    }
  }
  /** Gửi một file vào kho của tài khoản. still: ném lỗi nếu file đã đổi; track: ghi nhớ lượt đang gửi dở. */
  public static void UploadTo(string bucket, string key, long size, string type, Func<Stream> open, Action<long> sent, Action still, Action<string, bool> track) {
    var u = Call("POST", "/buckets/" + bucket + "/uploads", new { key = key, size = size, type = type }); var id = (string)u["id"]; track(id, true); bool keep = false;
    try {
      if (u.ContainsKey("url") && u["url"] != null) Put((string)u["url"], u["type"] as string, open, 0, size, sent);
      else {
        long part = Convert.ToInt64(u["partSize"]); int parts = Convert.ToInt32(u["parts"]);
        for (int n = 1; n <= parts; n++) { still(); long from = (n - 1) * part; Put((string)Call("GET", "/uploads/" + id + "/part/" + n)["url"], null, open, from, Math.Min(part, size - from), sent); }
        still();
      }
      Call("POST", "/uploads/" + id + "/complete");
    } catch { try { Call("DELETE", "/uploads/" + id); } catch (ApiError e) { keep = e.Status == 0; } throw; } finally { if (!keep) track(id, false); }
  }
  public static Link Upload(string name, Func<Stream> open, long size, string type, string password, Action<int> percent) {
    var d = Call("POST", "/public/drops", new Dictionary<string, object> { { "files", new[] { new { name = name, size = size } } }, { "hours", Hours() }, { "password", string.IsNullOrEmpty(password) ? null : password } });
    var id = (string)((System.Collections.IList)d["files"])[0]; var token = (string)d["token"];
    Action<long> sent = n => { if (percent != null) percent(size == 0 ? 100 : (int)(n * 100 / size)); };
    try {
      var u = Call("POST", "/public/drop-uploads/" + id + "/begin", new { type = type });
      if (u.ContainsKey("url") && u["url"] != null) Put((string)u["url"], u["type"] as string, open, 0, size, sent);
      else {
        long part = Convert.ToInt64(u["partSize"]); int parts = Convert.ToInt32(u["parts"]);
        for (int n = 1; n <= parts; n++) { long from = (n - 1) * part; Put((string)Call("GET", "/public/drop-uploads/" + id + "/part/" + n)["url"], null, open, from, Math.Min(part, size - from), sent); }
      }
      Call("POST", "/public/drop-uploads/" + id + "/complete");
    } catch { try { Call("DELETE", "/public/drops/" + token, new { manage = d["manage"] }); } catch { } throw; }
    return new Link { Url = (string)d["url"], Token = token, Manage = (string)d["manage"], Name = name, At = DateTime.Now, Expires = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(Convert.ToDouble(d["expiresAt"])).ToLocalTime() };
  }
  /** Quản trị viên có thể đặt thời hạn tối đa ngắn hơn lựa chọn trong app. */
  static int Hours() {
    var c = (Dictionary<string, object>)Call("GET", "/config")["drops"];
    return Math.Min(Config.Now.Hours, Convert.ToInt32(c["maxDays"]) * 24);
  }
  public static Task<Link> UploadAsync(string name, byte[] data, string type, string password, Action<int> percent) { return Task.Run(() => Upload(name, () => new MemoryStream(data), data.Length, type, password, percent)); }
  public static Task<Link> UploadFileAsync(string path, string password, Action<int> percent) { return Task.Run(() => Upload(Path.GetFileName(path), () => new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite), new FileInfo(path).Length, "application/octet-stream", password, percent)); }
}
}
