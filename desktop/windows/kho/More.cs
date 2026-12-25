using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Cài đặt nâng cao của kho: nhãn, thư mục công khai, chặn, khoá, trang web, tự sao, chia sẻ cho người khác, nhật ký. */
partial class KhoForm {
  bool Mine { get { return OnStore && cur.Owner == null; } } bool CanPut { get { return cur != null && !cur.Frozen && (cur.Owner == null || cur.CanWrite); } }
  static Dictionary<string, object> One(string k, object v) { return new Dictionary<string, object> { { k, v } }; }
  async void Tags() { using (var f = new TagForm(cur)) if (f.ShowDialog(this) == DialogResult.OK) await Patch(One("tags", f.Value)); }
  async void Paths() { using (var f = new PathForm(cur, Picked().Where(x => x.Folder).Select(x => x.Key).ToArray())) if (f.ShowDialog(this) == DialogResult.OK) await Patch(One("publicPaths", f.Value)); }
  async void Block() { bool to = !cur.NoPublic; if (Ui.Ask(to ? "Chặn công khai kho " + cur.Name + "?\n\nMọi địa chỉ công khai và trang web của kho sẽ ngừng ngay. Không ai công khai lại được cho tới khi bạn bỏ chặn. Link chia sẻ vẫn dùng được." : "Bỏ chặn công khai kho " + cur.Name + "?\n\nKho vẫn riêng tư cho tới khi bạn tự công khai.")) await Patch(One("noPublic", to)); }
  async void Freeze() { bool to = !cur.Frozen; if (Ui.Ask(to ? "Khoá kho " + cur.Name + "?\n\nChỉ xem và tải về được. Không ai thêm, sửa hay xoá file được, kể cả bạn, app khác và access key. Tự xoá file cũ cũng tạm dừng. Mở khoá lúc nào cũng được." : "Mở khoá kho " + cur.Name + "?\n\nFile lại sửa và xoá được. Nếu kho có đặt tự xoá file cũ thì việc đó chạy lại.")) await Patch(One("frozen", to)); }
  async void WebPage() {
    if (!cur.Site) { if (!Ui.Ask("Bật trang web cho kho " + cur.Name + "?\n\nFile index.html trong kho thành trang chủ." + (cur.Public ? "" : " Kho sẽ được công khai: ai có địa chỉ file cũng xem được."))) return; await Patch(new Dictionary<string, object> { { "public", true }, { "site", true } }); await Stores(); if (cur == null || !cur.Site) return; }
    using (var f = new SiteForm(cur)) if (f.ShowDialog(this) == DialogResult.OK) await Patch(One("site", false));
  }
  async void Mirror() { using (var f = new MirrorForm(cur, buckets.Where(b => b.Owner == null && b.Name != cur.Name).Select(b => b.Name).ToArray())) if (f.ShowDialog(this) == DialogResult.OK) await Patch(One("mirrorTo", f.Value)); else dirty = true; }
  async void Invited() { using (var f = new SharedForm()) f.ShowDialog(this); await Stores(); }
  async void SaveList() {
    var b = cur; var dir = AskDir(this, "Chọn nơi lưu danh sách file của kho " + b.Name); if (dir == null) return;
    await Work("Đang lập danh sách...", () => {
      var rows = new List<string[]> { new[] { "File", "Kích thước (byte)", "Sửa lúc", "Địa chỉ công khai" } };
      var todo = new Stack<string>(); todo.Push(""); while (todo.Count > 0) foreach (var e in Store.All(b.Name, todo.Pop(), () => IsDisposed)) if (e.Folder) todo.Push(e.Key); else rows.Add(new[] { e.Key, e.Size.ToString(), e.At.ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss"), e.Url ?? "" });
      var to = Csv.Save(dir, "danh-sach-" + b.Name, rows); BeginInvoke((Action)(() => Launch(to)));
    });
  }
}
static class Csv {
  /** Ô bắt đầu bằng = + - @ bị Excel hiểu là công thức, nên thêm dấu ' phía trước. */
  static string Cell(string s) { s = s ?? ""; double n; if (s.Length > 0 && "=+-@\t\r".IndexOf(s[0]) >= 0 && !double.TryParse(s, out n)) s = "'" + s; return "\"" + s.Replace("\"", "\"\"") + "\""; }
  public static string Save(string dir, string name, IEnumerable<string[]> rows) { Directory.CreateDirectory(dir); Func<string, bool> has = t => File.Exists(Path.Combine(dir, t)); var n = name + ".csv"; if (has(n)) n = Store.Another(n, has); var to = Path.Combine(dir, n); File.WriteAllText(to, string.Join("\r\n", rows.Select(r => string.Join(",", r.Select(Cell)))) + "\r\n", new UTF8Encoding(true)); return to; }
}
class TagForm : Dlg {
  readonly TextBox box; public string[] Value { get { return box.Text.Split(',').Select(t => t.Trim()).Where(t => t != "").ToArray(); } }
  public TagForm(Bucket s) : base("Nhãn của kho") { Title("Nhãn của kho " + s.Name); box = Row("Nhãn", new TextBox { Text = string.Join(", ", s.Tags) }, 420); Note("Cách nhau bằng dấu phẩy, tối đa 10 nhãn. Ví dụ: khách hàng, năm 2026. Rê chuột vào tên kho để xem nhãn."); var ok = Btn("Lưu", () => DialogResult = DialogResult.OK, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok; }
}
class PathForm : Dlg {
  readonly TextBox box; public string[] Value { get { return box.Lines.Select(t => t.Trim()).Where(t => t.Trim('/') != "").ToArray(); } }
  public PathForm(Bucket s, string[] picked) : base("Công khai theo thư mục") {
    Title("Thư mục công khai trong " + s.Name); box = Row("Thư mục", new TextBox { Multiline = true, AcceptsReturn = true, ScrollBars = ScrollBars.Vertical, Height = Ui.Px(110), Lines = s.Paths.Union(picked).ToArray() }, 420); Note("Mỗi dòng một thư mục, ví dụ anh/2026. Ai có địa chỉ file trong đó cũng xem được, phần còn lại của kho vẫn kín. Xoá hết dòng rồi lưu là tắt.");
    if (s.Public) Note("Kho này đang công khai toàn bộ, nên danh sách này chỉ có tác dụng khi bạn tắt công khai kho."); Foot.Controls.Add(Btn("Lưu", () => DialogResult = DialogResult.OK, true)); Foot.Controls.Add(Btn("Huỷ", Close));
  }
}
class SiteForm : Dlg {
  public SiteForm(Bucket s) : base("Trang web của kho") {
    Title("Trang web của kho " + s.Name); var a = Row("Địa chỉ", new TextBox { Text = s.SiteUrl, ReadOnly = true, BackColor = Color.White }, 420); Note("Trang chủ là file index.html. Có file 404.html thì hiện khi người xem gõ sai địa chỉ. Tải file lên là trang đổi ngay."); Note("Trang được tách riêng để an toàn, nên không dùng được cookie và bộ nhớ của trình duyệt.");
    var ok = Btn("Mở trang", () => KhoForm.Launch(s.SiteUrl), true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Chép địa chỉ", () => Say.Copy(s.SiteUrl))); Foot.Controls.Add(Btn("Tắt trang web", () => { if (Ui.Ask("Tắt trang web của kho " + s.Name + "?\n\nKho vẫn công khai. Muốn kín hẳn thì tắt công khai kho.")) DialogResult = DialogResult.OK; })); Foot.Controls.Add(Btn("Đóng", Close)); AcceptButton = ok;
  }
}
class MirrorForm : Dlg {
  readonly ComboBox box; public string Value { get { return box.SelectedIndex <= 0 ? "" : (string)box.SelectedItem; } }
  public MirrorForm(Bucket s, string[] others) : base("Tự sao sang kho khác") {
    Title("Tự sao kho " + s.Name); box = Row("Sao sang", Combo(new[] { "Không sao" }.Concat(others).ToArray(), 1 + Array.IndexOf(others, s.MirrorTo))); Note("File mới và file vừa sửa tự được chép sang khoảng 10 phút một lần. File xoá ở đây vẫn còn ở kho kia. Kho nhận phải trống lúc bật, và bản sao tính vào dung lượng.");
    Note("Hai kho nằm trên cùng máy chủ, nên cách này chống xoá nhầm chứ không thay được bản sao lưu ở nơi khác."); var state = Note(s.MirrorTo == "" ? "" : s.MirrorNote != "" ? s.MirrorNote : s.MirrorAt == "" ? "Chưa sao lần nào." : "Sao lần cuối lúc " + s.MirrorAt + ".");
    var ok = Btn("Lưu", () => DialogResult = DialogResult.OK, true); Foot.Controls.Add(ok); if (s.MirrorTo != "") { Button now = null; now = Btn("Sao ngay", async () => { now.Enabled = false; state.Text = "Đang sao..."; string m; try { var r = await Task.Run(() => Api.Call("POST", "/buckets/" + s.Name + "/mirror")); object n; m = r.TryGetValue("note", out n) && n is string && (string)n != "" ? (string)n : "Đã sao " + r["copied"] + " file."; } catch (Exception e) { m = e.Message; } if (IsDisposed) return; state.Text = m; now.Enabled = true; }); Foot.Controls.Add(now); }
    Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
  }
}
class InviteForm : Dlg {
  readonly TextBox box; readonly CheckBox put; public string Email { get { return box.Text.Trim(); } } public bool Put { get { return put.Checked; } }
  public InviteForm(string b) : base("Chia sẻ kho") { Title("Chia sẻ kho " + b); box = Row("Email", new TextBox()); put = Row(null, new CheckBox { Text = "Cho thêm, sửa và xoá file", AutoSize = true }); Note("Người nhận phải có tài khoản trên trang này và tự bấm nhận. File họ thêm tính vào dung lượng của bạn."); var ok = Btn("Chia sẻ", () => { if (Email != "") DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok; }
}
class MembersForm : Board {
  class Who { public int Id; public string Email; public bool Put; } readonly string b;
  public MembersForm(Bucket s) : base("Người dùng chung kho " + s.Name, "Chia sẻ cả kho cho tài khoản khác. Họ thấy kho này trong app và trên web.", new[] { "Email", "Tên", "Quyền", "" }, new[] { 38, 24, 20, 18 }) {
    b = s.Name; Add("Thêm người...", async () => { using (var f = new InviteForm(b)) { if (f.ShowDialog(this) != DialogResult.OK) return; var m = f.Email; bool p = f.Put; await Do("Đang chia sẻ...", () => Api.Call("POST", "/buckets/" + b + "/members", new { email = m, canWrite = p })); } }, false, true);
    Add("Đổi quyền", async () => { var l = Chosen<Who>(); await Do("Đang đổi...", () => { foreach (var w in l) Api.Call("POST", "/buckets/" + b + "/members", new { email = w.Email, canWrite = !w.Put }); }); }, true);
    Add("Gỡ", async () => { var l = Chosen<Who>(); if (Ui.Ask("Gỡ " + (l.Count == 1 ? l[0].Email : l.Count + " người") + " khỏi kho " + b + "?\n\nHọ không mở được kho này nữa. File họ đã tải về máy thì không thu lại được.")) await Do("Đang gỡ...", () => { foreach (var w in l) Api.Call("DELETE", "/buckets/" + b + "/members/" + w.Id); }); }, true); Add("Đóng", Close, false);
  }
  protected override List<ListViewItem> Load1() { return Api.List("/buckets/" + b + "/members").Cast<Dictionary<string, object>>().Select(d => Item(new Who { Id = Convert.ToInt32(d["id"]), Email = (string)d["email"], Put = (bool)d["canWrite"] }, (string)d["email"], (string)d["name"], (bool)d["canWrite"] ? "Xem và sửa" : "Chỉ xem", (bool)d["accepted"] ? "" : "Chưa nhận")).ToList(); }
  protected override string None { get { return "Chưa chia sẻ cho ai."; } }
}
class SharedForm : Board {
  public SharedForm() : base("Kho được chia sẻ cho bạn", "Kho của người khác mời bạn dùng chung. Nhận rồi thì kho hiện trong danh sách bên trái và trên ổ đĩa.", new[] { "Kho", "Chủ kho", "Quyền", "" }, new[] { 30, 36, 18, 16 }) {
    Add("Nhận kho", async () => { var l = Chosen<string>(); await Do("Đang nhận...", () => { foreach (var n in l) Api.Call("POST", "/shared/" + n); }); }, true, true);
    Add("Bỏ kho này", async () => { var l = Chosen<string>(); if (Ui.Ask("Bỏ " + (l.Count == 1 ? "kho " + l[0] : l.Count + " kho") + " khỏi danh sách của bạn?\n\nFile trong kho không bị xoá. Muốn dùng lại thì chủ kho phải mời lại.")) await Do("Đang bỏ...", () => { foreach (var n in l) Api.Call("DELETE", "/shared/" + n); }); }, true); Add("Đóng", Close, false);
  }
  protected override List<ListViewItem> Load1() { return Api.List("/shared").Cast<Dictionary<string, object>>().Select(d => Item((string)d["bucket"], (string)d["bucket"], (string)d["owner"], (bool)d["canWrite"] ? "Xem và sửa" : "Chỉ xem", (bool)d["accepted"] ? "Đã nhận" : "Đang mời")).ToList(); }
  protected override string None { get { return "Chưa có ai chia sẻ kho cho bạn."; } }
}
class LogForm : Board {
  static readonly Dictionary<string, string> Words = new Dictionary<string, string> { { "bucket.create", "Tạo kho" }, { "bucket.update", "Đổi cài đặt" }, { "bucket.share", "Chia sẻ kho" }, { "bucket.unshare", "Gỡ người dùng chung" }, { "file.upload", "Tải lên" }, { "file.delete", "Xoá" }, { "file.move", "Chuyển" }, { "file.copy", "Chép" }, { "file.rename", "Đổi tên" }, { "file.restore", "Lấy lại" }, { "file.headers", "Sửa headers" }, { "file.tags", "Sửa thẻ" }, { "file.import", "Nhập từ web" }, { "file.pull", "Lấy từ S3 khác" }, { "trash.purge", "Xoá hẳn" }, { "share.create", "Tạo link" }, { "box.create", "Mở hộp nhận file" } };
  public LogForm(Bucket s) : base("Nhật ký kho " + s.Name, "Việc làm qua web, app và ổ đĩa trong 90 ngày gần đây, tối đa 1.000 dòng. Không gồm lượt xem, tải về và việc làm bằng access key.", new[] { "Lúc", "Ai", "Việc", "Chi tiết" }, new[] { 20, 24, 16, 40 }) {
    b = s.Name; Add("Lưu thành file Excel", () => { try { var to = Csv.Save(Config.Now.Folder, "nhat-ky-" + b, new[] { new[] { "Lúc", "Ai", "Việc", "Chi tiết" } }.Concat(Rows.Items.Cast<ListViewItem>().Select(i => i.SubItems.Cast<ListViewItem.ListViewSubItem>().Select(x => x.Text).ToArray()))); KhoForm.Launch(to); } catch (IOException e) { Bad(e.Message); } catch (UnauthorizedAccessException e) { Bad(e.Message); } }, false, true); Add("Đóng", Close, false);
  } readonly string b;
  protected override List<ListViewItem> Load1() { return Api.List("/buckets/" + b + "/log").Cast<Dictionary<string, object>>().Select(d => { string w; if (!Words.TryGetValue((string)d["action"], out w)) w = (string)d["action"]; var t = Say.Time(d["at"]).Value.ToString("HH:mm:ss dd/MM/yyyy"); return Item(null, t, d["email"] as string ?? "", w, (string)d["detail"]); }).ToList(); }
  protected override string None { get { return "Chưa có việc nào."; } }
}
}
