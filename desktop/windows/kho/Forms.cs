using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
static class Say {
  public static DateTime? Time(object o) { DateTime t; if (o is string && DateTime.TryParse((string)o, null, System.Globalization.DateTimeStyles.RoundtripKind, out t)) return t.ToLocalTime(); if (o == null || o is string) return null; return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(Convert.ToDouble(o)).ToLocalTime(); }
  public static string At(object o) { var t = Time(o); return t == null ? "" : t.Value.ToString("HH:mm dd/MM/yyyy"); }
  public static bool Copy(string s) { if (Ui.Test != null) { Ui.Test("CHEP " + s); return true; } try { Clipboard.SetText(s); return true; } catch (System.Runtime.InteropServices.ExternalException) { Ui.Error("App khác đang giữ bộ nhớ tạm. Hãy thử lại."); return false; } }
}
/** Cửa sổ có một danh sách và vài nút: thùng rác, bản cũ, link đã tạo. */
class Board : Form {
  protected readonly ListView Rows; protected readonly FlowLayoutPanel Foot; protected readonly Label Msg; readonly List<Button> needs = new List<Button>(); bool busy; readonly int[] wide;
  protected Board(string title, string note, string[] cols, int[] w) {
    Text = title; Icon = Ui.AppIcon; Font = new Font("Segoe UI", 9.75f); BackColor = Color.White; AutoScaleMode = AutoScaleMode.None; StartPosition = FormStartPosition.CenterParent; MinimizeBox = false; ShowInTaskbar = false; wide = w;
    var a = Screen.PrimaryScreen.WorkingArea; Size = new Size(Math.Min(a.Width, Ui.Px(720)), Math.Min(a.Height, Ui.Px(460))); MinimumSize = new Size(Ui.Px(480), Ui.Px(300)); Padding = new Padding(Ui.Px(16)); KeyPreview = true; KeyDown += (s, e) => { if (e.KeyCode == Keys.Escape) Close(); };
    Rows = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, HideSelection = false, BorderStyle = BorderStyle.FixedSingle, ShowItemToolTips = true, AccessibleName = title }; for (int i = 0; i < cols.Length; i++) Rows.Columns.Add(cols[i]);
    Rows.Resize += (s, e) => KhoForm.Once(Rows, Fit); Rows.SelectedIndexChanged += (s, e) => Sync(); Rows.HandleCreated += (s, e) => Native.SetWindowTheme(Rows.Handle, "explorer", null);
    Msg = new Label { Dock = DockStyle.Bottom, Height = Ui.Px(28), TextAlign = ContentAlignment.MiddleLeft, ForeColor = Color.FromArgb(82, 96, 126), AutoEllipsis = true }; Foot = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true, FlowDirection = FlowDirection.RightToLeft, Padding = new Padding(0, Ui.Px(6), 0, 0) };
    var top = new Label { Dock = DockStyle.Top, AutoSize = false, Height = Ui.Px(note.Length > 95 ? 50 : 30), Text = note, ForeColor = Color.FromArgb(82, 96, 126) }; Controls.Add(Rows); Controls.Add(top); Controls.Add(Msg); Controls.Add(Foot); Shown += (s, e) => { Fit(); Reload(); };
  }
  void Fit() { int all = wide.Sum(), w = Rows.ClientSize.Width - SystemInformation.VerticalScrollBarWidth; for (int i = 0; i < wide.Length; i++) Rows.Columns[i].Width = w * wide[i] / all; }
  /** need: nút chỉ bật khi có dòng được chọn. */
  protected Button Add(string t, Action a, bool need, bool main = false) { var b = Dlg.Btn(t, a, main); if (need) needs.Add(b); Foot.Controls.Add(b); var on = b.BackColor; var ink = b.ForeColor; b.EnabledChanged += (s, e) => b.BackColor = b.Enabled ? on : Color.FromArgb(247, 249, 253); return b; }
  protected void Sync() { foreach (Control c in Foot.Controls) c.Enabled = !busy && (!needs.Contains(c as Button) || Rows.SelectedItems.Count > 0); }
  protected List<T> Chosen<T>() { return Rows.SelectedItems.Cast<ListViewItem>().Select(i => (T)i.Tag).ToList(); }
  protected async Task Do(string t, Action work, bool reload = true) {
    if (busy) return; busy = true; Sync(); UseWaitCursor = true; Msg.Text = t; string bad = null; try { await Task.Run(work); } catch (Exception e) { bad = e.Message; } if (IsDisposed) return; busy = false; UseWaitCursor = false; if (reload) await Fill(); if (IsDisposed) return; Sync(); if (bad != null) Bad(bad);
  }
  protected void Bad(string m) { Msg.ForeColor = Color.FromArgb(178, 34, 52); Msg.Text = m; }
  async void Reload() { await Fill(); }
  async Task Fill() {
    busy = true; Sync(); Msg.ForeColor = Color.FromArgb(82, 96, 126); Msg.Text = "Đang mở..."; List<ListViewItem> l = null; string bad = null; try { l = await Task.Run((Func<List<ListViewItem>>)Load1); } catch (Exception e) { bad = e.Message; } if (IsDisposed) return;
    busy = false; Rows.BeginUpdate(); Rows.Items.Clear(); if (l != null) Rows.Items.AddRange(l.ToArray()); Rows.EndUpdate(); Sync(); if (bad != null) Bad(bad); else Msg.Text = l.Count == 0 ? None : l.Count.ToString("N0") + " mục";
  }
  protected virtual List<ListViewItem> Load1() { return new List<ListViewItem>(); } protected virtual string None { get { return "Chưa có gì."; } }
  protected static ListViewItem Item(object tag, params string[] t) { return new ListViewItem(t) { Tag = tag, ToolTipText = t[0] }; }
}
class TrashForm : Board {
  class Gone { public string Key, Marker; } readonly string b;
  public TrashForm(Bucket s) : base("Thùng rác của " + s.Name, s.Keeps ? "File đã xoá nằm ở đây cho tới khi bạn xoá hẳn. Chúng vẫn tính vào dung lượng." : "Kho này không giữ bản cũ, nên file xoá từ giờ không vào thùng rác. Bật ở menu Kho, mục Giữ bản cũ của file.", new[] { "File", "Xoá lúc" }, new[] { 70, 30 }) {
    b = s.Name; Add("Lấy lại", async () => { var l = Chosen<Gone>(); await Do("Đang lấy lại...", () => { foreach (var g in l) Api.Call("POST", "/buckets/" + b + "/restore", new { key = g.Key, marker = g.Marker }); }); }, true, true);
    Add("Xoá hẳn", () => Purge(Chosen<Gone>()), true); Add("Dọn sạch thùng rác", () => Purge(Rows.Items.Cast<ListViewItem>().Select(i => (Gone)i.Tag).ToList()), false); Add("Đóng", Close, false);
  }
  async void Purge(List<Gone> l) { if (l.Count == 0 || !Ui.Ask("Xoá hẳn " + (l.Count == 1 ? Store.Last(l[0].Key) : l.Count.ToString("N0") + " file") + "?\n\nKhông lấy lại được nữa.")) return; await Do("Đang xoá hẳn...", () => Api.Call("POST", "/buckets/" + b + "/purge", new { keys = l.Select(g => g.Key).ToArray() })); }
  protected override List<ListViewItem> Load1() { return Api.List("/buckets/" + b + "/trash").Cast<Dictionary<string, object>>().OrderByDescending(d => d["deleted"] as string, StringComparer.Ordinal).Select(d => Item(new Gone { Key = (string)d["key"], Marker = (string)d["marker"] }, (string)d["key"], Say.At(d["deleted"]))).ToList(); }
  protected override string None { get { return "Thùng rác trống."; } }
}
class OldForm : Board {
  class Ver { public string Id; public bool Now; public DateTime? At; } readonly string b, key;
  public OldForm(Bucket s, Entry e) : base("Bản cũ của " + Store.Last(e.Key), s.Keeps ? "Lấy lại một bản sẽ thêm bản đó thành bản mới nhất, các bản khác vẫn còn." : "Kho này chưa giữ bản cũ. Bật ở menu Kho, mục Giữ bản cũ của file.", new[] { "Lưu lúc", "Kích thước", "" }, new[] { 45, 25, 30 }) {
    b = s.Name; key = e.Key; Rows.MultiSelect = false;
    Add("Lấy lại bản này", async () => { var v = Chosen<Ver>()[0]; if (v.Now) { Bad("Đây đang là bản mới nhất."); return; } await Do("Đang lấy lại...", () => Api.Call("POST", "/buckets/" + b + "/restore", new { key = key, version = v.Id })); }, true, true);
    Add("Tải bản này về", async () => { var v = Chosen<Ver>()[0]; string to = null; await Do("Đang tải về...", () => to = Take(b, key, v.Id, v.At, () => IsDisposed), false); if (to != null) { Msg.ForeColor = Color.FromArgb(82, 96, 126); Msg.Text = "Đã lưu " + to; } }, true); Add("Đóng", Close, false);
  }
  public static string Take(string b, string key, string id, DateTime? at0, Func<bool> quit) {
    var n = Store.Safe(Store.Last(key)); var x = Path.GetExtension(n); n = n.Substring(0, n.Length - x.Length) + (at0 == null ? "" : " " + at0.Value.ToString("yyyy-MM-dd HH-mm-ss")) + x; Directory.CreateDirectory(Config.Now.Folder); Func<string, bool> has = t => File.Exists(Path.Combine(Config.Now.Folder, t)); if (has(n)) n = Store.Another(n, has); var to = Path.Combine(Config.Now.Folder, n); bool ok = false;
    try { using (var o = new FileStream(to, FileMode.CreateNew, FileAccess.Write)) Jobs.Fetch(b, key, quit, q => { }, at => { o.SetLength(at); o.Position = at; }, (d, c) => o.Write(d, 0, c), c => { }, id); Native.MarkWeb(to); ok = true; return to; } finally { if (!ok) File.Delete(to); }
  }
  protected override List<ListViewItem> Load1() { return Api.List("/buckets/" + b + "/versions?key=" + Store.Esc(key)).Cast<Dictionary<string, object>>().Select(d => Item(new Ver { Id = (string)d["id"], Now = (bool)d["latest"], At = Say.Time(d["modified"]) }, (Say.Time(d["modified"]) ?? DateTime.MinValue).ToString("HH:mm:ss dd/MM/yyyy"), Dlg1.Big(Convert.ToDouble(d["size"])), (bool)d["latest"] ? "Đang dùng" : "")).ToList(); }
}
class LinksForm : Board {
  class Sent { public int Id; public string Url, Name; }
  public LinksForm() : base("Link đã tạo", "Mọi link chia sẻ của tài khoản, kể cả link tạo trên trang web.", new[] { "File", "Kho", "Hết hạn", "Lượt tải", "Mật khẩu" }, new[] { 38, 18, 20, 12, 12 }) {
    Add("Chép link", () => { if (Say.Copy(string.Join("\r\n", Chosen<Sent>().Select(s => s.Url)))) { Msg.ForeColor = Color.FromArgb(82, 96, 126); Msg.Text = "Đã chép."; } }, true, true); Add("Mã QR", async () => { var s = Chosen<Sent>()[0]; string q = null; await Do("Đang mở...", () => q = (string)Api.Call("GET", "/shares/" + s.Id + "/qr")["qr"], false); if (q != null) { Msg.Text = ""; using (var f = new QrForm(s.Name, q)) f.ShowDialog(this); } }, true);
    Add("Gỡ link", async () => { var l = Chosen<Sent>(); if (Ui.Ask("Gỡ " + (l.Count == 1 ? "link của " + l[0].Name : l.Count + " link") + "?\n\nNgười đang giữ link sẽ không mở được nữa. File trong kho vẫn còn.")) await Do("Đang gỡ...", () => { foreach (var s in l) Api.Call("DELETE", "/shares/" + s.Id); }); }, true); Add("Đóng", Close, false);
  }
  protected override List<ListViewItem> Load1() { return Api.List("/shares").Cast<Dictionary<string, object>>().Select(d => { var t = Say.Time(d["expiresAt"]); return Item(new Sent { Id = Convert.ToInt32(d["id"]), Url = (string)d["url"], Name = Store.Last((string)d["key"]) }, (string)d["key"], (string)d["bucket"], t == null ? "Không" : t < DateTime.Now ? "Đã hết hạn" : t.Value.ToString("HH:mm dd/MM/yyyy"), d["downloads"] + (d["maxDownloads"] == null ? "" : "/" + d["maxDownloads"]), (bool)d["hasPassword"] ? "Có" : ""); }).ToList(); }
  protected override string None { get { return "Chưa có link nào."; } }
}
static class Dlg1 { public static string Big(double n) { var u = new[] { "B", "KB", "MB", "GB", "TB" }; int i = 0; n = Math.Max(0, n); while (n >= 1024 && i < 4) { n /= 1024; i++; } return n.ToString(i == 0 ? "0" : "0.#") + " " + u[i]; } }
class QrForm : Dlg {
  public QrForm(string name, string data) : base("Mã QR") { Title(name); var b = Convert.FromBase64String(data.Substring(data.IndexOf(',') + 1)); var p = new PictureBox { Image = Image.FromStream(new MemoryStream(b)), SizeMode = PictureBoxSizeMode.Zoom, Size = new Size(Ui.Px(260), Ui.Px(260)) }; Grid.Controls.Add(p); Grid.SetColumnSpan(p, 2); Note("Quét bằng camera điện thoại để mở link."); Foot.Controls.Add(Btn("Đóng", Close)); }
}
class DropForm : Dlg {
  public DropForm(Bucket s) : base("Xoá kho") {
    Title("Xoá kho " + s.Name); Note(S3.On ? "Chỉ xoá được kho đang trống. Còn file hoặc bản cũ thì kho được giữ nguyên." : "Xoá vĩnh viễn " + s.Objects.ToString("N0") + " file (" + Dlg1.Big(s.Bytes) + "), mọi bản cũ và link chia sẻ của kho. Không lấy lại được."); var box = Row("Gõ lại tên kho", new TextBox());
    var ok = Btn("Xoá kho", () => DialogResult = DialogResult.OK, true); ok.BackColor = Color.FromArgb(178, 34, 52); ok.Enabled = false; box.TextChanged += (a, e) => ok.Enabled = box.Text.Trim() == s.Name; Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close));
  }
}
class PickStore : Dlg {
  readonly ComboBox box; public string Value { get { return (string)box.SelectedItem; } }
  public PickStore(string from, string[] others, bool copy) : base(copy ? "Chép tất cả file" : "Chuyển tất cả file") {
    Title((copy ? "Chép" : "Chuyển") + " mọi file trong " + from); box = Row("Sang kho", Combo(others, 0)); Note(copy ? "Bản chép cũng tính vào dung lượng. Có tên trùng ở kho kia thì app dừng lại và chưa chép gì." : "Kho " + from + " sẽ trống sau khi chuyển. Có tên trùng ở kho kia thì app dừng lại và chưa chuyển gì."); var ok = Btn(copy ? "Chép" : "Chuyển", () => DialogResult = DialogResult.OK, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
  }
}
class SpeedForm : Dlg {
  static readonly int[] Steps = { 0, 256, 512, 1024, 2048, 5120, 10240, 20480, 51200 }; readonly ComboBox a; readonly NumericUpDown b; public int Speed { get { return Steps[a.SelectedIndex]; } } public int Lanes { get { return (int)b.Value; } }
  public SpeedForm() : base("Tốc độ và số file cùng lúc") {
    int at = Array.FindLastIndex(Steps, s => s <= Config.Now.Speed); a = Row("Tốc độ tối đa", Combo(Steps.Select(s => s == 0 ? "Không giới hạn" : Dlg1.Big(s * 1024.0) + "/giây").ToArray(), at), 200); b = Row("Số file cùng lúc", new NumericUpDown { Minimum = 1, Maximum = 8, Value = Math.Max(1, Math.Min(8, Config.Now.Lanes)) }, 100);
    Note("Giới hạn tính chung cho mọi file trong thẻ Đang chạy. Ổ đĩa gắn từ kho và kéo file ra ngoài không bị giới hạn. Nhiều file nhỏ thì tăng số file cùng lúc sẽ nhanh hơn; mạng yếu thì nên để 1 hoặc 2.");
    var ok = Btn("Lưu", () => DialogResult = DialogResult.OK, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
  }
}
class ExpireForm : Dlg {
  readonly NumericUpDown a, b; public int Days { get { return (int)a.Value; } } public int Old { get { return (int)b.Value; } }
  public ExpireForm(Bucket s) : base("Tự xoá file cũ") {
    Title("Tự xoá trong kho " + s.Name); Note("Điền số ngày. Số 0 là không tự xoá."); a = Row("Xoá file sau", new NumericUpDown { Maximum = 3650, Value = s.Expire }, 100); b = Row("Xoá bản cũ sau", new NumericUpDown { Maximum = 3650, Value = s.Old }, 100); Note("Tính từ ngày file được tải lên, áp dụng cho cả file đang có trong kho. Hợp với kho chứa bản sao lưu hoặc nhật ký.");
    var ok = Btn("Lưu", () => { if (Days > 0 && Days != s.Expire && !Ui.Ask("File trong kho " + s.Name + " quá " + Days + " ngày sẽ tự bị xoá, kể cả file đang có. Vẫn lưu?")) return; DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
  }
}
class WebForm : Dlg {
  readonly TextBox box; public string Value { get { return box.Text.Trim(); } }
  public WebForm() : base("Nhập file từ đường dẫn web") {
    box = Row("Đường dẫn", new TextBox(), 420); Note("Máy chủ tự tải file về thư mục đang mở, không tốn mạng của máy bạn. Chỉ nhận đường dẫn tải thẳng tới file."); var ok = Btn("Nhập", () => { Uri u; if (!Uri.TryCreate(Value, UriKind.Absolute, out u) || (u.Scheme != "http" && u.Scheme != "https")) { Ui.Error("Đường dẫn phải bắt đầu bằng http:// hoặc https://"); return; } DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
  }
}
class UrlForm : Dlg {
  static readonly int[] Secs = { 3600, 86400, 604800 };
  public UrlForm(string b, List<Entry> l) : base("Link tải trực tiếp") {
    if (l.Count > 200) l = l.Take(200).ToList(); Title(l.Count == 1 ? Store.Last(l[0].Key) : l.Count + " file"); var time = Row("Dùng được trong", Combo(new[] { "1 giờ", "1 ngày", "7 ngày" }, 1)); Note("Bấm link là tải ngay, hợp để dán vào chương trình tải. Không gỡ được trước hạn" + (S3.On ? "" : "; cần gỡ thì dùng Lấy link chia sẻ") + ". Mỗi lần tối đa 200 file."); var box = Row("Link", new TextBox { Multiline = true, ReadOnly = true, WordWrap = false, ScrollBars = ScrollBars.Both, BackColor = Color.White, Height = Ui.Px(120) }, 420); var err = Note(""); Button ok = null;
    ok = Btn("Tạo và chép link", async () => { ok.Enabled = false; err.Text = "Đang tạo..."; int s = Secs[time.SelectedIndex]; try { var r = await Task.Run(() => l.Select(e => (string)Api.Call("GET", "/buckets/" + b + "/url?expires=" + s + "&key=" + Store.Esc(e.Key))["url"]).ToArray()); if (IsDisposed) return; box.Lines = r; err.Text = Say.Copy(box.Text) ? "Đã chép." : ""; } catch (Exception e) { err.Text = e.Message; } finally { if (!IsDisposed) ok.Enabled = true; } }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Đóng", Close)); AcceptButton = ok;
  }
}
class StoreInfo : Dlg {
  public StoreInfo(Bucket s) : base("Thông tin kho") {
    Title(s.Name); Action<string, string> r = (k, v) => Row(k, new TextBox { Text = v, ReadOnly = true, BorderStyle = BorderStyle.None, BackColor = Color.White });
    if (S3.On) { r("Địa chỉ S3", Config.Now.S3Url); r("Dung lượng", "Xem ở menu Kho, mục Dung lượng và file trùng"); if (s.Made != "") r("Tạo lúc", s.Made); r("Giữ bản cũ", s.Keeps ? "Có" : "Không"); var done = Btn("Đóng", Close); Foot.Controls.Add(done); AcceptButton = done; return; }
    r("Dung lượng", Dlg1.Big(s.Bytes)); r("Số file", s.Objects.ToString("N0")); r("Tạo lúc", s.Made); r("Quyền xem", s.Public ? "Công khai" : "Riêng tư"); r("Giữ bản cũ", s.Keeps ? "Có" : "Không"); r("Tự xoá file", s.Expire > 0 ? "Sau " + s.Expire + " ngày" : "Không"); r("Tự xoá bản cũ", s.Old > 0 ? "Sau " + s.Old + " ngày" : "Không"); r("Khoá", s.Frozen ? "Đang khoá, chỉ xem và tải về" : "Không"); if (s.Owner != null) r("Chủ kho", s.Owner + (s.CanWrite ? "" : ", bạn chỉ xem được")); else { r("Chặn công khai", s.NoPublic ? "Có" : "Không"); if (s.Paths.Length > 0) r("Thư mục công khai", string.Join(", ", s.Paths)); if (s.Site) r("Trang web", s.SiteUrl); if (s.MirrorTo != "") r("Tự sao sang", s.MirrorTo + (s.MirrorNote == "" ? "" : ". " + s.MirrorNote)); if (s.Tags.Length > 0) r("Nhãn", string.Join(", ", s.Tags)); } var ok = Btn("Đóng", Close); Foot.Controls.Add(ok); AcceptButton = ok;
  }
}
class FileInfoForm : Dlg {
  public FileInfoForm(string b, Entry e, Dictionary<string, object> d) : base("Thông tin file") {
    Title(Store.Last(e.Key)); Action<string, string> r = (k, v) => Row(k, new TextBox { Text = v, ReadOnly = true, BorderStyle = BorderStyle.None, BackColor = Color.White }, 420);
    r("Nằm ở", b + "/" + e.Key); double n = Convert.ToDouble(d["size"]); r("Kích thước", Dlg1.Big(n) + " (" + n.ToString("N0") + " byte)"); r("Loại", d["type"] as string ?? ""); r("Sửa lúc", Say.At(d["modified"])); r("Mã kiểm tra", d["etag"] as string ?? ""); var url = d["url"] as string; r("Địa chỉ công khai", url ?? (S3.On ? "Dùng mục Tạo link tải trực tiếp" : "Không có, kho đang riêng tư"));
    if (url != null) Foot.Controls.Add(Btn("Chép địa chỉ", () => Say.Copy(url), true)); var ok = Btn("Đóng", Close); Foot.Controls.Add(ok); AcceptButton = ok;
  }
}
}
