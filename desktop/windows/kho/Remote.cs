using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Nối với S3 của nhà cung cấp khác. Máy chủ làm việc sao chép, app chỉ ra lệnh và xem tiến độ. */
class Far {
  public int Id; public string Name, Where, Used; public override string ToString() { return Name; }
  public static List<Far> All() { return Api.List("/remotes").Cast<Dictionary<string, object>>().Select(d => new Far { Id = Convert.ToInt32(d["id"]), Name = (string)d["name"], Where = ((string)d["endpoint"]).Replace("https://", "") + "/" + d["bucket"] + "/" + d["prefix"], Used = string.Join(", ", ((System.Collections.IList)d["usedBy"]).Cast<string>()) }).ToList(); }
  public static string Tell(Dictionary<string, object> r, string idle) {
    var j = r["job"] as Dictionary<string, object>; if (j == null) return idle; var n = Convert.ToInt64(j["copied"]); var skip = Convert.ToInt64(j["skipped"]); var note = j["note"] as string ?? ""; var sum = n.ToString("N0") + " file (" + Dlg1.Big(Convert.ToDouble(j["bytes"])) + ")";
    if ((string)j["status"] == "running") { var f = j["name"] as string ?? ""; return "Đang chép, đã xong " + sum + "." + (f == "" ? "" : "\n" + (f.Length > 60 ? "..." + f.Substring(f.Length - 57) : f)); }
    return ((string)j["status"] == "error" ? "Chưa xong, đã chép " : "Xong, đã chép ") + sum + (skip > 0 ? ", bỏ qua " + skip.ToString("N0") : "") + "." + (note == "" ? "" : "\n" + note);
  }
  public static bool Runs(Dictionary<string, object> r) { var j = r["job"] as Dictionary<string, object>; return j != null && (string)j["status"] == "running"; }
}
class FarForm : Board {
  public FarForm() : base("Kết nối S3 khác", "Nối với S3 của nơi khác như Amazon, Cloudflare R2, Backblaze, Wasabi để sao lưu kho ra đó hoặc lấy file về.", new[] { "Tên", "Địa chỉ", "Kho đang sao lưu ra đây" }, new[] { 22, 50, 28 }) {
    Add("Thêm kết nối...", async () => { using (var f = new FarAdd()) if (f.ShowDialog(this) != DialogResult.OK) return; await Do("Đang mở...", () => { }); }, false, true);
    Add("Xoá kết nối", async () => { var l = Chosen<Far>(); if (Ui.Ask("Xoá " + (l.Count == 1 ? "kết nối " + l[0].Name : l.Count + " kết nối") + "?\n\nCác kho đang sao lưu qua đó sẽ ngừng sao lưu. File đã có ở bên kia vẫn còn.")) await Do("Đang xoá...", () => { foreach (var r in l) Api.Call("DELETE", "/remotes/" + r.Id); }); }, true); Add("Đóng", Close, false);
  }
  protected override List<ListViewItem> Load1() { return Far.All().Select(r => Item(r, r.Name, r.Where, r.Used)).ToList(); }
  protected override string None { get { return "Chưa có kết nối nào."; } }
}
class FarAdd : Dlg {
  static readonly string[] Kinds = { "Amazon S3", "Cloudflare R2", "Backblaze B2", "Wasabi", "Nơi khác" }, Hosts = { "https://s3.<vùng>.amazonaws.com", "https://<mã tài khoản>.r2.cloudflarestorage.com", "https://s3.<vùng>.backblazeb2.com", "https://s3.<vùng>.wasabisys.com", "https://" }, Regions = { "us-east-1", "auto", "us-west-004", "us-east-1", "us-east-1" };
  public FarAdd() : base("Thêm kết nối S3") {
    var kind = Row("Nhà cung cấp", Combo(Kinds, 0)); var name = Row("Tên gợi nhớ", new TextBox { Text = Kinds[0] }); var region = Row("Vùng", new TextBox { Text = Regions[0] }); var host = Row("Địa chỉ S3", new TextBox(), 420); var bucket = Row("Bucket bên kia", new TextBox()); var prefix = Row("Thư mục bên kia", new TextBox()); var key = Row("Access key", new TextBox(), 420); var pass = Row("Secret key", new TextBox { UseSystemPasswordChar = true }, 420);
    Note("Thư mục có thể để trống. Nên tạo một khoá riêng chỉ có quyền với bucket này. Khoá được mã hoá trên máy chủ và không hiện lại được."); var err = Note(""); err.ForeColor = System.Drawing.Color.FromArgb(178, 34, 52); Button ok = null; string auto = "";
    Action fill = () => { int i = kind.SelectedIndex; var h = Hosts[i].Replace("<vùng>", region.Text.Trim()); if (host.Text == auto) host.Text = h; auto = h; }; fill(); region.TextChanged += (s, e) => fill();
    kind.SelectedIndexChanged += (s, e) => { if (Kinds.Contains(name.Text)) name.Text = kind.Text; if (Regions.Contains(region.Text)) region.Text = Regions[kind.SelectedIndex]; fill(); };
    ok = Btn("Thử và lưu", async () => {
      if (host.Text.Contains("<")) { err.Text = "Thay phần trong dấu < > của địa chỉ bằng thông tin của bạn."; return; } ok.Enabled = false; err.Text = "Đang thử kết nối..."; var body = new { name = name.Text, endpoint = host.Text.Trim(), region = region.Text.Trim(), bucket = bucket.Text.Trim(), prefix = prefix.Text.Trim(), accessKey = key.Text.Trim(), secretKey = pass.Text.Trim() };
      try { await Task.Run(() => Api.Call("POST", "/remotes", body)); if (!IsDisposed) DialogResult = DialogResult.OK; } catch (Exception e) { if (!IsDisposed) { err.Text = e.Message; ok.Enabled = true; } }
    }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
  }
}
/** Hộp có tiến độ cập nhật mỗi giây; đóng lại thì máy chủ vẫn làm tiếp. */
class FarRun : Dlg {
  readonly System.Windows.Forms.Timer t = new System.Windows.Forms.Timer { Interval = 1000 }; bool asking; protected Label State; protected readonly string Path1; protected Dictionary<string, object> Last;
  protected FarRun(string title, string path) : base(title) { Path1 = path; t.Tick += (s, e) => Poll(); Shown += (s, e) => { Poll(); t.Start(); }; FormClosed += (s, e) => t.Dispose(); }
  protected async void Poll() { if (asking) return; asking = true; try { var r = await Task.Run(() => Api.Call("GET", Path1)); if (!IsDisposed) { Last = r; Show1(r); } } catch (Exception e) { if (!IsDisposed) State.Text = e.Message; } finally { asking = false; } }
  protected virtual void Show1(Dictionary<string, object> r) { }
  protected async Task<bool> Send(string method, object body = null) { t.Stop(); try { await Task.Run(() => Api.Call(method, Path1, body)); if (!IsDisposed) { t.Start(); Poll(); } return true; } catch (Exception e) { if (!IsDisposed) State.Text = e.Message; return false; } }
}
class BackupForm : FarRun {
  readonly ComboBox box; readonly Button now; int saved; readonly List<Far> all;
  public BackupForm(string b, List<Far> l) : base("Sao lưu ra S3 khác", "/buckets/" + b + "/backup") {
    all = l; Title("Sao lưu kho " + b + " ra nơi khác"); box = Row("Sao lưu ra", Combo(new[] { "Không sao lưu" }.Concat(l.Select(x => x.Name)).ToArray(), 0)); Note("Mỗi giờ một lần, file mới và file vừa sửa được chép sang thư mục " + b + " ở bên kia. File xoá ở đây vẫn còn ở bên kia. Chỉ chép bản mới nhất, không chép bản cũ."); State = Note("\n\n");
    var ok = Btn("Lưu", async () => { var id = box.SelectedIndex <= 0 ? 0 : all[box.SelectedIndex - 1].Id; if (await Send("PUT", new { remote = id })) DialogResult = DialogResult.OK; }, true); now = Btn("Sao lưu ngay", async () => { now.Enabled = false; await Send("POST"); }); now.Enabled = false; Foot.Controls.Add(ok); Foot.Controls.Add(now); Foot.Controls.Add(Btn("Đóng", Close)); AcceptButton = ok;
  }
  protected override void Show1(Dictionary<string, object> r) {
    if (saved == 0) { saved = r["remote"] == null ? -1 : Convert.ToInt32(r["remote"]); if (!box.DroppedDown && box.SelectedIndex <= 0) box.SelectedIndex = 1 + all.FindIndex(x => x.Id == saved); } now.Enabled = saved > 0 && !Far.Runs(r); var at = Say.At(r["at"]); var note = r["note"] as string ?? ""; State.Text = saved <= 0 ? "Kho này chưa sao lưu ra ngoài." : Far.Tell(r, at == "" ? "Chưa sao lưu lần nào." : note != "" ? note : "") + (at == "" ? "" : "\nLần cuối lúc " + at + ".");
  }
}
class PullForm : FarRun {
  readonly Button go, stop;
  public PullForm(string b, string prefix, List<Far> l) : base("Lấy file từ S3 khác về", "/buckets/" + b + "/pull") {
    Title("Lấy file về kho " + b); var box = Row("Lấy từ", Combo(l.Select(x => x.Name).ToArray(), 0)); var to = Row("Vào thư mục", new TextBox { Text = prefix }); Note("Lấy mọi file của kết nối đó. Vào thư mục để trống là để ngay ngoài kho. File trùng tên thì bỏ qua, nên chạy lại là lấy tiếp phần còn thiếu. Đóng hộp này thì máy chủ vẫn làm tiếp."); State = Note("\n\n");
    go = Btn("Bắt đầu lấy", async () => { go.Enabled = false; if (!await Send("POST", new { remote = l[box.SelectedIndex].Id, prefix = to.Text.Trim() }) && !IsDisposed) go.Enabled = true; }, true); stop = Btn("Dừng", async () => { stop.Enabled = false; await Send("DELETE"); }); stop.Enabled = false; Foot.Controls.Add(go); Foot.Controls.Add(stop); Foot.Controls.Add(Btn("Đóng", Close)); AcceptButton = go;
  }
  protected override void Show1(Dictionary<string, object> r) { bool on = Far.Runs(r); go.Enabled = !on; stop.Enabled = on; State.Text = Far.Tell(r, ""); }
}
partial class KhoForm {
  async void FarOpen(Func<List<Far>, Form> make) {
    List<Far> l = null; if (!await Guard(async () => { l = await Task.Run(() => Far.All()); })) return;
    if (l.Count == 0) { if (!Ui.Ask("Bạn chưa có kết nối S3 nào. Thêm bây giờ?")) return; using (var f = new FarAdd()) if (f.ShowDialog(this) != DialogResult.OK) return; if (!await Guard(async () => { l = await Task.Run(() => Far.All()); }) || l.Count == 0) return; }
    if (cur == null) return; using (var f = make(l)) f.ShowDialog(this); dirty = true;
  }
}
}
