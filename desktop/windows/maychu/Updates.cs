using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace FixNhanh {
class Asset { public string Url, Sum; }
class Release { public string Version; public Asset Site, App; public List<string> Notes = new List<string>(); }
/** Hỏi và tải bản mới từ Releases của kho GitHub. Chỉ nhận file khớp mã sha256 mà GitHub ghi cho đúng bản đó. */
static class Updates {
  public static string Api = "https://api.github.com/repos/fixnhanh-linux/s3-web-fixnhanh/releases/latest"; public static string NewKey = "https://github.com/settings/personal-access-tokens/new";
  public static string Folder { get { return Path.Combine(Config.Dir, "cap-nhat"); } }
  public static string Json(object o) { return new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(o); }
  public static bool Newer(string a, string b) { Version x, y; return Version.TryParse(a, out x) && (!Version.TryParse(b, out y) || x > y); }
  /** Mã GitHub chỉ gửi tới đúng máy chủ API; đường tải thật nằm ở máy khác nên đi theo mà không kèm mã. */
  static HttpWebResponse Open(string url, string accept, string key) {
    ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; var api = new Uri(Api); var u = new Uri(url);
    for (int i = 0; i < 6; i++) {
      if (u.Scheme != "https" && u.Scheme != api.Scheme) throw new Exception("Đường tải không an toàn."); var q = (HttpWebRequest)WebRequest.Create(u); q.UserAgent = App.Agent; q.Accept = accept; q.AllowAutoRedirect = false; q.Timeout = 30000; q.ReadWriteTimeout = 60000; if (!string.IsNullOrEmpty(key) && u.Authority == api.Authority && u.Scheme == api.Scheme) q.Headers["Authorization"] = "Bearer " + key;
      HttpWebResponse a; try { a = (HttpWebResponse)q.GetResponse(); } catch (WebException e) {
        var r = e.Response as HttpWebResponse; if (r == null) throw new Exception("Không kết nối được GitHub. Kiểm tra mạng."); int c = (int)r.StatusCode; r.Close();
        throw new Exception(c == 401 ? "Mã GitHub sai hoặc đã hết hạn. Hãy nhập mã mới." : c == 404 ? string.IsNullOrEmpty(key) ? "Kho GitHub đang riêng tư. Hãy nhập mã GitHub để app xem được bản mới." : "Mã GitHub này không xem được kho s3-web-fixnhanh." : c == 403 || c == 429 ? "GitHub đang giới hạn lượt hỏi. App sẽ tự thử lại." : "GitHub báo lỗi " + c + ".");
      }
      int s = (int)a.StatusCode; if (s < 300 || s > 399) return a; var to = a.Headers["Location"]; a.Close(); if (to == null) break; u = new Uri(u, to);
    } throw new Exception("GitHub chuyển hướng quá nhiều lần.");
  }
  public static Release Latest(string key) {
    string t; using (var a = Open(Api, "application/vnd.github+json", key)) using (var r = new StreamReader(a.GetResponseStream(), Encoding.UTF8)) t = r.ReadToEnd();
    var j = new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = 5000000 }.DeserializeObject(t) as Dictionary<string, object>; object v; Func<Dictionary<string, object>, string, string> get = (o, k) => o != null && o.TryGetValue(k, out v) ? Convert.ToString(v) : "";
    var m = Regex.Match(get(j, "tag_name"), @"^may-chu-(\d{1,5}(\.\d{1,5}){1,3})$"); if (!m.Success) throw new Exception("Bản mới nhất trên GitHub không phải của app này."); var o1 = new Release { Version = m.Groups[1].Value };
    foreach (var x in ((j.TryGetValue("assets", out v) ? v as object[] : null) ?? new object[0]).OfType<Dictionary<string, object>>()) { var d = Regex.Match(get(x, "digest"), "^sha256:([0-9a-f]{64})$"); if (!d.Success) continue; var f = new Asset { Url = get(x, "url"), Sum = d.Groups[1].Value }; if (get(x, "name") == "fixnhanh-install.sh") o1.Site = f; else if (get(x, "name") == "FixNhanhMayChu.exe") o1.App = f; }
    var l = get(j, "body").Replace("\r", "").Split('\n').Select(x => x.Trim()).Where(x => x != "").ToList(); if (l.Any(x => x.StartsWith("- "))) l = l.Where(x => x.StartsWith("- ")).Select(x => x.Substring(2)).ToList(); o1.Notes = l.Select(x => x.Replace("**", "").Replace("`", "")).Take(12).ToList(); return o1;
  }
  public static string Get(Asset f, string key, string name) {
    Directory.CreateDirectory(Folder); var to = Path.Combine(Folder, name); File.Delete(to); string sum; using (var a = Open(f.Url, "application/octet-stream", key)) using (var i = a.GetResponseStream()) using (var o = File.Create(to)) i.CopyTo(o);
    using (var h = SHA256.Create()) using (var i = File.OpenRead(to)) sum = BitConverter.ToString(h.ComputeHash(i)).Replace("-", "").ToLowerInvariant(); if (sum != f.Sum) { File.Delete(to); throw new Exception("File tải về bị sai lệch nên không cài. Hãy thử lại."); } return to;
  }
  public static Func<bool> CanReplace = () => Setup.Installed;
  public static Action<string> Launch = f => Process.Start(new ProcessStartInfo(f, "--nang-cap") { UseShellExecute = false }).Dispose();
  /** Bản mới tự chép đè lên bản cũ khi bản cũ đã thoát, rồi mở lại. Hỏng thì vẫn mở bản đang có. Giữ nguyên lựa chọn tự chạy. */
  public static int Replace() {
    int c = 0; for (int i = 0; i < 150 && Program.Running(); i++) System.Threading.Thread.Sleep(100);
    for (int i = 0; ; i++) try { Setup.Install(Setup.AutoStart, false); break; } catch (Exception) { if (i == 5) { c = 1; break; } System.Threading.Thread.Sleep(1000); }
    if (File.Exists(Setup.Exe)) Process.Start(new ProcessStartInfo(Setup.Exe, "--khoi-dong") { UseShellExecute = false }).Dispose(); return c;
  }
}
class UpdateForm : Dlg {
  public string Choice; readonly MainForm main; readonly Label state, notes; readonly Button go;
  public string Say { get { return state.Text + " | " + notes.Text; } }
  public UpdateForm(MainForm m) : base("Cập nhật") {
    main = m; Title("Cập nhật trang và app"); state = Note(""); notes = Note(""); state.MinimumSize = notes.MinimumSize = new Size(Ui.Px(500), 0);
    go = Btn("Cập nhật ngay", () => { Choice = "tai"; Close(); }, true); Foot.Controls.Add(go); Foot.Controls.Add(Btn("Mã GitHub", async () => { using (var f = new KeyForm()) { if (f.ShowDialog(this) != DialogResult.OK) return; main.SetKey(f.Key); } state.Text = "Đang hỏi GitHub..."; await main.Check(); if (!IsDisposed) Draw(); })); Foot.Controls.Add(Btn("Chọn file có sẵn", () => { Choice = "file"; Close(); })); Foot.Controls.Add(Btn("Đóng", Close)); Draw();
  }
  void Draw() {
    var r = main.Fresh; go.Enabled = main.HasNew; state.ForeColor = main.CheckError != null ? Board.Of(Mood.Bad) : Skin.Ink;
    state.Text = main.CheckError ?? (r == null ? "Chưa hỏi được bản mới." : main.HasNew ? "Có bản " + r.Version + ". Đang dùng: trang " + main.SiteVersion + ", app " + App.Version + ". Trang ngắt khoảng một phút, dữ liệu giữ nguyên." : "Đang ở bản mới nhất: " + r.Version + ".");
    notes.Text = main.HasNew ? string.Join("\n", r.Notes.Select(x => "- " + x)) : "App tự hỏi GitHub mỗi 30 phút. Có bản mới sẽ báo ở đây và trên web Quản trị.";
  }
}
class KeyForm : Dlg {
  public string Key;
  public KeyForm() : base("Mã GitHub") {
    Note("Kho s3-web-fixnhanh đang riêng tư, nên app cần một mã chỉ đọc để xem bản mới. Mã được Windows mã hoá và chỉ nằm trên máy này."); Note("1. Bấm Mở GitHub và đăng nhập.\n2. Repository access: chọn Only select repositories, rồi chọn s3-web-fixnhanh.\n3. Permissions: thêm Contents, để Read-only.\n4. Bấm Generate token, chép mã và dán vào đây.");
    var t = Row("Mã", new TextBox { UseSystemPasswordChar = true, MaxLength = 255 }, 380); var ok = Btn("Lưu", () => { Key = t.Text.Trim(); DialogResult = DialogResult.OK; }, true); ok.Enabled = false; t.TextChanged += (s, e) => ok.Enabled = Regex.IsMatch(t.Text.Trim(), "^[A-Za-z0-9_]{20,255}$"); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Mở GitHub", () => Ui.Open(Updates.NewKey))); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
  }
}
}
