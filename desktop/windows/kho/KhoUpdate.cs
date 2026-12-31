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
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace FixNhanh {
class NewKho { public string Site, Version, Sum; public long Size; }
/** Hỏi trang đã cho tải app xem có bản mới không, tải về rồi tự thay. Chỉ nhận file khớp mã kiểm tra, đúng tên app và đúng số bản. */
static class KhoUpdate {
  public static string From; public static Func<bool> CanReplace = () => Setup.Installed; public const string Done = "--da-nang-cap";
  public static Action<string> Start = f => Process.Start(new ProcessStartInfo(f, "--nang-cap") { UseShellExecute = false }).Dispose();
  public static string Site { get { return From ?? Config.Embedded() ?? Config.Now.Server; } }
  static string Folder { get { return Path.Combine(Config.Dir, "cap-nhat"); } }
  /** Trang http trong mạng nhà có thể bị người khác chen vào, nên chỉ mở trang tải chứ không tự thay app. */
  public static bool Safe(string site) { Uri u; return Uri.TryCreate(site, UriKind.Absolute, out u) && (u.Scheme == "https" || u.IsLoopback); }
  public static bool Newer(string a, string b) { Version x, y; return Version.TryParse(a, out x) && (!Version.TryParse(b, out y) || x > y); }
  static HttpWebResponse Open(string url) {
    HttpWebResponse r; try { r = (HttpWebResponse)Api.Make("GET", url).GetResponse(); } catch (WebException e) { if (e.Response != null) e.Response.Close(); throw new Exception("Không kết nối được trang tải app. Kiểm tra mạng rồi thử lại."); }
    if ((int)r.StatusCode != 200) { r.Close(); throw new Exception("Trang tải app không trả lời đúng."); } return r;
  }
  /** Bản mới hơn bản đang chạy, hoặc null. */
  public static NewKho Ask() {
    var site = Site; string t; using (var r = Open(site + "/api/config")) using (var s = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) t = s.ReadToEnd();
    Dictionary<string, object> d = null; try { var c = new JavaScriptSerializer().DeserializeObject(t) as Dictionary<string, object>; object v; if (c != null && c.TryGetValue("desktopStore", out v)) d = v as Dictionary<string, object>; } catch (ArgumentException) { }
    object ver = null, sum = null, size = null; if (d == null || !d.TryGetValue("version", out ver) || !d.TryGetValue("sha256", out sum) || !d.TryGetValue("size", out size)) throw new Exception("Trang này chưa cho biết bản mới của app.");
    var n = new NewKho { Site = site, Version = ver as string ?? "", Sum = sum as string ?? "" }; long.TryParse(Convert.ToString(size), out n.Size);
    if (!Regex.IsMatch(n.Version, @"^\d{1,5}(\.\d{1,5}){1,3}$") || !Regex.IsMatch(n.Sum, "^[0-9a-f]{64}$") || n.Size < 1 || n.Size > 100 << 20) throw new Exception("Trang này chưa cho biết bản mới của app.");
    return Newer(n.Version, App.Version) ? n : null;
  }
  public static string Hash(string f) { using (var h = SHA256.Create()) using (var i = File.OpenRead(f)) return BitConverter.ToString(h.ComputeHash(i)).Replace("-", "").ToLowerInvariant(); }
  public static string Get(NewKho n, Action<int> percent) {
    Directory.CreateDirectory(Folder); var to = Path.Combine(Folder, "FixNhanhKho-moi.exe"); long got = 0;
    try {
      using (var r = Open(n.Site + "/tai/FixNhanhKho.exe")) using (var i = r.GetResponseStream()) using (var o = File.Create(to)) { var b = new byte[81920]; int k; while ((k = i.Read(b, 0, b.Length)) > 0) { got += k; if (got > n.Size) break; o.Write(b, 0, k); percent((int)(got * 100 / n.Size)); } }
      if (got < n.Size) throw new IOException(); // đứt giữa chừng
      var v = FileVersionInfo.GetVersionInfo(to); Version x, y; if (got != n.Size || Hash(to) != n.Sum || v.ProductName != App.Name || !Version.TryParse(v.FileVersion, out x) || !Version.TryParse(n.Version, out y) || Full(x) != Full(y)) throw new Exception("File tải về bị sai lệch nên không cài. Hãy thử lại sau.");
      return to;
    } catch (Exception e) { try { File.Delete(to); } catch (IOException) { } if (e is WebException || e is IOException) throw new Exception("Tải bản mới chưa xong. Kiểm tra mạng rồi thử lại."); throw; }
  }
  static Version Full(Version v) { return new Version(v.Major, v.Minor, Math.Max(0, v.Build), Math.Max(0, v.Revision)); }
  /** Dọn file của lần cập nhật trước. File còn đang chạy thì để lần sau. */
  public static void Tidy() { try { if (Directory.Exists(Folder)) Directory.Delete(Folder, true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
  /** Chép bản mới đè lên bản cũ. Hỏng giữa chừng thì trả lại bản cũ, để máy không bị mất app. */
  public static void Swap(string exe, string me, Action install, int tries = 6) {
    var old = me + ".cu"; bool had = File.Exists(exe); if (had) File.Copy(exe, old, true);
    for (int i = 1; ; i++) try { install(); if (Hash(exe) != Hash(me)) throw new IOException("File app chép chưa đủ."); break; } catch (Exception) {
      if (i < tries) { System.Threading.Thread.Sleep(1000); continue; } if (had && Hash(exe) != Hash(old)) File.Copy(old, exe, true); throw;
    }
  }
  /** Bản mới chạy từ thư mục tạm: chờ bản cũ thoát, thay nó rồi mở lại. */
  public static int Replace() {
    for (int i = 0; i < 300 && Program.Running(); i++) System.Threading.Thread.Sleep(100); string bad = null;
    try { Swap(Setup.Exe, System.Reflection.Assembly.GetExecutingAssembly().Location, () => Setup.Install(Setup.AutoStart, false)); } catch (Exception e) { bad = e.Message; }
    try { if (File.Exists(Setup.Exe)) Process.Start(new ProcessStartInfo(Setup.Exe, bad == null ? Done : "") { UseShellExecute = false }).Dispose(); } catch (Exception e) { bad = bad ?? e.Message; }
    if (bad != null) Ui.Error("Chưa cập nhật được, app vẫn ở bản cũ. " + bad); return bad == null ? 0 : 1;
  }
}
/** Dải báo bản mới trên cùng cửa sổ. */
partial class KhoForm {
  TableLayoutPanel newBar; Label newText; Button newYes, newNo; NewKho newest; string swap, hushed; bool fetching; readonly Timer newAsk = new Timer { Interval = 5000 };
  public string NewState { get { return !newBar.Visible ? "an" : newText.Text + "|" + (newYes.Visible ? newYes.Text + (newYes.Enabled ? "" : " (tat)") : "") + "|" + newNo.Text + "|" + (newBar.Top == 0 && newBar.Width == ClientSize.Width && (In ? menu.Top == newBar.Bottom && newBar.Height >= newYes.Height : true)); } }
  void NewInit() {
    newBar = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, ColumnCount = 3, Padding = new Padding(Ui.Px(16), Ui.Px(5), Ui.Px(12), Ui.Px(5)), BackColor = Skin.Tint, Visible = false, Name = "banmoi" }; newBar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); newBar.ColumnStyles.Add(new ColumnStyle()); newBar.ColumnStyles.Add(new ColumnStyle());
    newText = new Label { AutoSize = true, Anchor = AnchorStyles.Left, ForeColor = Ink, UseMnemonic = false }; newYes = Dlg.Btn("Cập nhật", NewGo, true); newYes.Name = "banmoi-co"; newNo = Dlg.Btn("Để sau", () => { if (newest != null) hushed = newest.Version; NewHide(); }); newNo.Name = "banmoi-khong";
    foreach (var b in new[] { newYes, newNo }) { b.Margin = new Padding(Ui.Px(8), 0, 0, 0); b.Anchor = AnchorStyles.Right; } newBar.Controls.Add(newText); newBar.Controls.Add(newYes); newBar.Controls.Add(newNo); Controls.Add(newBar);
    newAsk.Tick += (s, e) => { newAsk.Interval = 6 * 3600000; NewCheck(false); }; newAsk.Start(); FormClosed += (s, e) => { newAsk.Stop(); if (swap != null) try { KhoUpdate.Start(swap); } catch (Exception x) { Ui.Error("Chưa cập nhật được. " + x.Message); } };
    if (Environment.GetCommandLineArgs().Contains(KhoUpdate.Done)) NewShow("Đã cập nhật lên bản " + App.Version + ".", false);
  }
  void NewShow(string text, bool offer) {
    newText.Text = text; newYes.Visible = offer; newYes.Enabled = !fetching; newNo.Visible = !fetching; newNo.Text = offer ? "Để sau" : "Đóng"; newBar.Visible = true; Controls.SetChildIndex(newBar, Controls.Count - 1);
  }
  void NewHide() { newBar.Visible = false; }
  /** loud: người dùng tự bấm kiểm tra, nên không có bản mới hay lỗi cũng phải trả lời. */
  public async void NewCheck(bool loud) {
    if (fetching) return; if (loud) { hushed = null; NewShow("Đang hỏi bản mới...", false); } NewKho n = null; string bad = null;
    try { n = await Task.Run(() => { KhoUpdate.Tidy(); return KhoUpdate.Ask(); }); } catch (Exception e) { bad = e.Message; }
    if (IsDisposed || fetching) return; if (bad != null) { if (loud) NewShow(bad, false); return; } newest = n;
    if (n == null) { if (loud) NewShow("Đang dùng bản mới nhất: " + App.Version + ".", false); return; } if (n.Version == hushed) return;
    bool self = KhoUpdate.CanReplace() && KhoUpdate.Safe(n.Site); newYes.Text = self ? "Cập nhật" : "Mở trang tải"; NewShow("Có bản " + n.Version + ". Bạn đang dùng bản " + App.Version + ".", true); if (!Visible && tray != null && tray.Visible) Tell("App có bản mới " + n.Version + ". Mở app để cập nhật.");
  }
  async void NewGo() {
    var n = newest; if (n == null || fetching) return; if (!KhoUpdate.CanReplace() || !KhoUpdate.Safe(n.Site)) { Launch(n.Site + "/chup"); return; }
    if (Jobs.Busy) { NewShow("Đang gửi hoặc tải file. Chờ xong rồi bấm Cập nhật.", true); return; }
    string f = null, bad = null; fetching = true; NewShow("Đang tải bản " + n.Version + "...", true); int last = -1; Action<int> say = p => { if (p == last) return; last = p; try { BeginInvoke((Action)(() => { if (fetching) newText.Text = "Đang tải bản " + n.Version + ": " + p + "%"; })); } catch (InvalidOperationException) { } };
    try { f = await Task.Run(() => KhoUpdate.Get(n, say)); } catch (Exception e) { bad = e.Message; } fetching = false; if (IsDisposed) return;
    if (bad != null) { NewShow(bad, true); return; } if (Application.OpenForms.Cast<Form>().Any(x => x != this && x.Modal) || Jobs.Busy) { NewShow("Hãy đóng hộp thoại đang mở và chờ gửi file xong, rồi bấm Cập nhật.", true); return; }
    swap = f; Exit(); if (IsDisposed) return; swap = null; NewShow("Chưa cập nhật. Bấm Cập nhật khi bạn sẵn sàng đóng app.", true); // người dùng chọn không đóng
  }
}
}
