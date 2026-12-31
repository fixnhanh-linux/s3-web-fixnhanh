using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace FixNhanh {
/** Nhật ký các việc app đã làm từ lúc mở, chỉ giữ trong bộ nhớ. */
static class Diary {
  public class Line { public DateTime At; public string What, Where, Result; public bool Bad; }
  static readonly List<Line> all = new List<Line>(); public static int Version;
  public static void Add(string what, string where, string result, bool bad) { lock (all) { all.Add(new Line { At = DateTime.Now, What = what, Where = where, Result = result, Bad = bad }); if (all.Count > 1000) all.RemoveAt(0); Version++; } }
  public static List<Line> Get() { lock (all) return Enumerable.Reverse(all).ToList(); }
  public static void Clear() { lock (all) { all.Clear(); Version++; } }
  static readonly Dictionary<string, string> Words = new Dictionary<string, string> { { "POST folders", "Tạo thư mục" }, { "POST delete", "Xoá" }, { "POST restore", "Lấy lại" }, { "POST purge", "Xoá hẳn" }, { "POST headers", "Sửa headers" }, { "POST tags", "Sửa thẻ" }, { "POST acl", "Đổi quyền" }, { "POST members", "Chia sẻ kho" }, { "DELETE members", "Gỡ người dùng chung" }, { "POST mirror", "Sao sang kho khác" } };
  /** Chỉ ghi những việc có trong danh sách, để mật khẩu hay khoá không bao giờ lọt vào nhật ký. */
  public static void Seen(string method, string path, object body, string bad) {
    if (method == "GET") return; var s = path.Split('?')[0].Trim('/').Split('/'); string what = null, where = s.Length > 1 ? s[1] : ""; if (s[0] == "shares") { what = method == "DELETE" ? "Gỡ link" : method == "POST" ? "Tạo link" : null; where = ""; } else if (s[0] == "imports" && method == "POST") what = "Nhập từ web"; else if (s[0] != "buckets") return;
    else if (s.Length == 1) what = method == "POST" ? "Tạo kho" : null; else if (s.Length == 2) what = method == "DELETE" ? "Xoá kho" : method == "PATCH" ? "Đổi cài đặt kho" : null; else Words.TryGetValue(method + " " + s[2], out what);
    Func<string, string> get = k => { var p = body == null ? null : body.GetType().GetProperty(k); return p == null ? null : p.GetValue(body, null) as string; }; if (s.Length > 2 && s[2] == "transfer") { var m = get("mode"); what = m == "move" ? "Chuyển" : m == "copy" ? "Chép" : "Đổi tên"; } if (what == null) return;
    var one = get("key") ?? get("path") ?? (s.Length == 1 ? get("name") : null); var many = body == null || body.GetType().GetProperty("keys") == null ? null : body.GetType().GetProperty("keys").GetValue(body, null) as string[]; if (one == null && many != null) one = many.Length == 1 ? many[0] : many.Length.ToString("N0") + " mục";
    if (s[0] == "shares" && get("bucket") != null) where = get("bucket"); if (s[0] == "imports") where = get("bucket"); if (one != null) where += (where == "" ? "" : "/") + one; var to = get("toBucket"); if (to != null) where += " sang " + to + "/" + get("to"); else if (what == "Đổi tên") where += " thành " + get("name"); Add(what, where, bad ?? "Xong", bad != null);
  }
}
/** Một thẻ trong hàng thẻ, có gạch chân khi đang mở. */
class TabBtn : Button {
  bool hot; public bool On; public TabBtn() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true); FlatStyle = FlatStyle.Flat; FlatAppearance.BorderSize = 0; Cursor = Cursors.Hand; AccessibleRole = AccessibleRole.PageTab; UseMnemonic = false; }
  protected override void OnMouseEnter(EventArgs e) { hot = true; Invalidate(); base.OnMouseEnter(e); } protected override void OnMouseLeave(EventArgs e) { hot = false; Invalidate(); base.OnMouseLeave(e); }
  protected override void OnPaint(PaintEventArgs e) {
    if (SystemInformation.HighContrast && !On) { base.OnPaint(e); return; } var g = e.Graphics; var r = ClientRectangle; g.Clear(On ? Color.White : Parent.BackColor); if (hot && !On) Skin.Fill(g, Rectangle.Inflate(r, -Ui.Px(1), -Ui.Px(3)), 6, Skin.Hover);
    TextRenderer.DrawText(g, Text, Font, r, On ? Ui.Brand : Skin.Ink, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding); if (On) using (var b = new SolidBrush(Ui.Brand)) g.FillRectangle(b, 0, r.Height - Ui.Px(3), r.Width, Ui.Px(3));
    if (Focused && ShowFocusCues) Skin.Edge(g, Rectangle.Inflate(r, -Ui.Px(2), -Ui.Px(4)), 4, Ui.Brand);
  }
}
/** Hàng thẻ dưới danh sách file: việc đang chạy, quyền, headers, thẻ, thông tin, xem trước, bản cũ, nhật ký. */
partial class KhoForm {
  static readonly string[] TabIds = { "viec", "quyen", "headers", "the", "tin", "xem", "cu", "nhat-ky" }, TabNames = { "Đang chạy", "Quyền", "Headers", "Thẻ", "Thông tin", "Xem trước", "Bản cũ", "Nhật ký" };
  static readonly Dictionary<string, string[]> TabCols = new Dictionary<string, string[]> { { "quyen", new[] { "Ai", "34", "Được làm gì", "26", "Vì sao", "40" } }, { "headers", new[] { "Header", "34", "Giá trị", "66" } }, { "the", new[] { "Tên thẻ", "40", "Giá trị", "60" } }, { "tin", new[] { "Mục", "24", "Giá trị", "76" } }, { "cu", new[] { "Lưu lúc", "40", "Kích thước", "25", "", "35" } }, { "nhat-ky", new[] { "Lúc", "13", "Việc", "20", "File", "42", "Kết quả", "25" } } };
  class Act { public Button B; public string Tab; public Func<bool> Show, On; } class Facts1 { public bool Bare; public List<ListViewItem> Rows = new List<ListViewItem>(); public string Note = ""; public object Data; }
  readonly TabBtn[] tabs = new TabBtn[8]; readonly List<Act> acts = new List<Act>(); FlowLayoutPanel strip, actBar; Panel workPage, factPage, viewPage, mainBox; ListView facts; Label factNote; Splitter bar1; readonly System.Windows.Forms.Timer factTimer = new System.Windows.Forms.Timer { Interval = 250 };
  string tab = "", back, factKey, factTab; int factId, tall, diarySeen = -1; bool wasBusy; Facts1 fact; Entry factFor; string factStore;

  void TabsInit(Control jobs1, Control jobsBar, Panel main, Splitter split) {
    mainBox = main; bar1 = split; workPage = new Panel { Dock = DockStyle.Fill, Visible = false }; workPage.Controls.Add(jobs1); workPage.Controls.Add(jobsBar); workPage.Controls.Add(JobBar()); work.SmallImageList = new ImageList { ImageSize = new Size(1, Ui.Px(24)) }; viewPage = new Panel { Dock = DockStyle.Fill, Visible = false };
    strip = new FlowLayoutPanel { Dock = DockStyle.Top, Height = Ui.Px(34), WrapContents = false, BackColor = Soft, Padding = new Padding(Ui.Px(8), 0, 0, 0), AccessibleRole = AccessibleRole.PageTabList, AccessibleName = "Chi tiết" }; strip.Paint += (s, e) => { using (var p = new Pen(Skin.Line)) { e.Graphics.DrawLine(p, 0, 0, strip.Width, 0); e.Graphics.DrawLine(p, 0, strip.Height - 1, strip.Width, strip.Height - 1); } };
    for (int i = 0; i < tabs.Length; i++) { var id = TabIds[i]; var t = tabs[i] = new TabBtn { Text = TabNames[i], Margin = new Padding(0, Ui.Px(1), Ui.Px(2), 0), Height = Ui.Px(32) }; t.Click += (s, e) => ShowTab(id == tab ? "" : id, true); strip.Controls.Add(t); } strip.Resize += (s, e) => TabFit();
    facts = List(false); facts.Name = "facts"; facts.AccessibleName = "Chi tiết"; facts.SmallImageList = new ImageList { ImageSize = new Size(1, Ui.Px(24)) }; facts.HeaderStyle = ColumnHeaderStyle.Nonclickable; facts.Resize += (s, e) => Once(facts, FactFit); facts.SelectedIndexChanged += (s, e) => ActSync(); facts.ItemActivate += (s, e) => { var a = acts.FirstOrDefault(x => x.Tab == tab && x.B.Tag != null && x.B.Visible && x.B.Enabled); if (a != null) a.B.PerformClick(); }; facts.KeyDown += (s, e) => { if (e.KeyData == (Keys.Control | Keys.C)) { CopyFacts(); e.Handled = true; } };
    factNote = new Label { AutoSize = false, Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft, ForeColor = Mute, AutoEllipsis = true, UseMnemonic = false, Name = "factNote" }; actBar = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = Padding.Empty, Anchor = AnchorStyles.Right };
    var head = new TableLayoutPanel { Dock = DockStyle.Top, Height = Ui.Px(42), ColumnCount = 2, Padding = new Padding(Ui.Px(12), Ui.Px(4), Ui.Px(10), Ui.Px(2)) }; head.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); head.ColumnStyles.Add(new ColumnStyle()); head.Controls.Add(factNote); head.Controls.Add(actBar);
    var pad = new Panel { Dock = DockStyle.Fill, Padding = new Padding(Ui.Px(8), 0, 0, 0) }; pad.Controls.Add(facts); factPage = new Panel { Dock = DockStyle.Fill, Visible = false }; factPage.Controls.Add(pad); factPage.Controls.Add(head); foreach (var c in new Control[] { workPage, factPage, viewPage, strip }) bottom.Controls.Add(c);
    Acts(); factTimer.Tick += (s, e) => FactsNow(); split.SplitterMoved += (s, e) => { if (tab != "" && split.Visible) tall = bottom.Height; }; Api.Seen = Diary.Seen; tab = TabIds.Contains(Config.Now.Tab) ? Config.Now.Tab : ""; ShowTab(tab, false);
  }
  static readonly Font tabFont = new Font("Segoe UI", 9.75f), tabSmall = new Font("Segoe UI", 8.25f);
  void TabFit() {
    int room = strip.ClientSize.Width - strip.Padding.Horizontal - tabs.Length * Ui.Px(2); Func<Font, int> all = f => tabs.Sum(t => TextRenderer.MeasureText(t.Text, f, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width); var font = all(tabFont) + tabs.Length * Ui.Px(6) > room ? tabSmall : tabFont; foreach (var t in tabs) if (t.Font != font) t.Font = font; var w = tabs.Select(t => TextRenderer.MeasureText(t.Text, t.Font, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width).ToArray(); int pad = Math.Max(Ui.Px(4), Math.Min(Ui.Px(24), (room - w.Sum()) / tabs.Length));
    for (int i = 0; i < tabs.Length; i++) if (tabs[i].Width != w[i] + pad) tabs[i].Width = w[i] + pad;
  }
  void BottomFit() { int h = tab == "" ? strip.Height : Math.Max(Ui.Px(130), Math.Min(tall > 0 ? tall : Ui.Px(230), ClientSize.Height * (tall > 0 ? 60 : 36) / 100)); if (bottom.Height != h) bottom.Height = h; bar1.Visible = tab != ""; }
  /** user: do người dùng bấm, nên nhớ cho lần mở app sau. */
  string shut; void ShowTab(string id, bool user) {
    if (id == "" && tab != "") shut = tab;
    if (user) { back = null; if (id != "viec") { Config.Now.Tab = id; Config.Now.Save(); } } tab = id; bottom.SuspendLayout(); workPage.Visible = id == "viec"; viewPage.Visible = id == "xem"; factPage.Visible = TabCols.ContainsKey(id); for (int i = 0; i < tabs.Length; i++) { tabs[i].On = TabIds[i] == id; tabs[i].Invalidate(); } BottomFit(); bottom.ResumeLayout(); PeekFit(); factKey = null; FactsNow();
  }
  /** Có việc mới thì mở thẻ Đang chạy, dọn danh sách xong thì trở lại thẻ cũ. */
  void TabJobs(int live) {
    bool busy = live > 0 || planQuit != null; if (busy && !wasBusy && tab != "viec") { if (back == null) back = tab; ShowTab("viec", false); } wasBusy = busy; if (!busy && jobs.Count == 0 && back != null) { if (tab == "viec") ShowTab(back, false); back = null; }
    var t = TabNames[0] + (live > 0 ? " (" + live.ToString("N0") + ")" : ""); if (tabs[0].Text != t) { tabs[0].Text = t; TabFit(); tabs[0].Invalidate(); } if (tab == "nhat-ky" && diarySeen != Diary.Version) { factKey = null; FactsNow(); }
  }
  static void JobSeen(Job j) { Diary.Add(j.Up ? "Tải lên" : "Tải về", j.Bucket + "/" + j.Key, j.S == St.Done ? "Xong, " + Big(j.Size) : j.S == St.Stop ? "Đã dừng" : j.Error, j.S == St.Fail); }

  /* ---- Thanh lọc dưới danh sách việc ---- */
  static readonly string[] SiftNames = { "Đang chạy", "Đang chờ", "Đã dừng", "Lỗi", "Xong", "Tất cả" }, SiftIcons = { "\uE768", "\uE823", "\uE71A", "\uE783", "\uE73E", "\uEA37" }; static readonly St[] SiftSt = { St.Run, St.Wait, St.Stop, St.Fail, St.Done };
  readonly Pill[] sifts = new Pill[6]; Pill runAll, stopAll, dropAll, tidy; int sift = 5; List<Job> shownJobs = new List<Job>(); Action jobSnug = () => { };
  Control JobBar() {
    var bar = new TableLayoutPanel { Dock = DockStyle.Bottom, Height = Ui.Px(38), ColumnCount = 2, BackColor = Soft, Padding = new Padding(Ui.Px(8), Ui.Px(4), Ui.Px(10), 0) }; bar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); bar.ColumnStyles.Add(new ColumnStyle()); var a = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false, Margin = Padding.Empty }; var b = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = Padding.Empty };
    Func<string, string, Action, Pill> make = (t, i, go) => { var p = (Pill)Dlg.Btn(t, go); p.Icon = i; p.BackColor = Soft; p.Padding = new Padding(Ui.Px(5), Ui.Px(2), Ui.Px(5), Ui.Px(2)); p.Margin = new Padding(0, 0, Ui.Px(2), 0); p.AccessibleName = t; tip.SetToolTip(p, t); return p; };
    for (int i = 0; i < 6; i++) { int n = i; sifts[i] = make(SiftNames[i], SiftIcons[i], () => { sift = n; Sift(); work.Invalidate(); }); a.Controls.Add(sifts[i]); }
    b.Controls.Add(runAll = make("Chạy hết", "\uEB9D", () => { Jobs.Retry(Jobs.Snapshot()); Draw(); })); b.Controls.Add(stopAll = make("Dừng hết", "\uEE95", () => { if (planQuit != null) planQuit(); Jobs.Halt(Jobs.Snapshot()); Draw(); }));
    b.Controls.Add(dropAll = make("Huỷ hết", "\uE711", () => { var l = Jobs.Snapshot(); int n = l.Count(j => j.S != St.Done); if (n > 0 && !Ui.Ask("Huỷ " + n.ToString("N0") + " việc chưa xong?\n\nCác việc này dừng lại và bị bỏ khỏi danh sách. File đã gửi hoặc tải xong vẫn còn.")) return; if (planQuit != null) planQuit(); Jobs.Cancel(l); Draw(); })); dropAll.Tone = Red; b.Controls.Add(tidy = make("Dọn danh sách", "\uEA99", () => { Jobs.Tidy(); Draw(); }));
    tip.SetToolTip(runAll, "Chạy lại mọi việc đã dừng hoặc bị lỗi"); tip.SetToolTip(dropAll, "Dừng và bỏ mọi việc khỏi danh sách"); tip.SetToolTip(tidy, "Bỏ các việc đã xong, đã dừng và bị lỗi khỏi danh sách"); bar.Controls.Add(a); bar.Controls.Add(b);
    // Hẹp thì ô lọc không có việc nào chỉ còn biểu tượng, hẹp nữa thì tới các nút bên phải rồi các ô còn lại
    jobSnug = () => { var right1 = new[] { tidy, dropAll, stopAll, runAll }; int room = bar.ClientSize.Width - bar.Padding.Horizontal - Ui.Px(8); var small = new HashSet<Pill>(); Func<int> need = () => sifts.Concat(right1).Sum(p => p.WidthIf(small.Contains(p)) + p.Margin.Horizontal); foreach (var p in sifts.Where(x => x.Tag == null).Concat(right1).Concat(sifts.Where(x => x.Tag != null))) { if (need() <= room) break; small.Add(p); } foreach (var p in sifts.Concat(right1)) p.Small = small.Contains(p); }; bar.Resize += (s, e) => jobSnug(); return bar;
  }
  /** Lọc danh sách theo ô đang chọn, giữ nguyên các dòng đang được chọn. */
  void Sift() {
    var n = new int[6]; foreach (var j in jobs) { n[Array.IndexOf(SiftSt, j.S)]++; n[5]++; } var l = sift == 5 ? jobs : jobs.Where(j => j.S == SiftSt[sift]).ToList();
    if (!l.SequenceEqual(shownJobs)) { var had = new HashSet<Job>(PickedJobs()); Native.RowState(work, -1, 2, false); shownJobs = l.ToList(); work.VirtualListSize = shownJobs.Count; if (had.Count > 0) for (int i = 0; i < shownJobs.Count; i++) if (had.Contains(shownJobs[i])) Native.RowState(work, i, 2, true); WorkFit(); work.Invalidate(); }
    bool moved1 = false; for (int i = 0; i < 6; i++) { var p = sifts[i]; bool bad = i == 3 && n[3] > 0; var t = SiftNames[i] + (n[i] > 0 ? " (" + n[i].ToString("N0") + ")" : ""); var back1 = sift == i ? bad ? Color.FromArgb(250, 196, 202) : Skin.Pick : bad ? Color.FromArgb(253, 226, 229) : Soft; object tag = n[i] > 0 || sift == i ? "co" : null; if (p.Text != t || p.Tag != tag) { p.Text = t; p.Tag = tag; tip.SetToolTip(p, t); moved1 = true; } if (p.BackColor != back1) p.BackColor = back1; p.Tone = bad ? Red : Color.Empty; var ink = bad ? Red : Ink; if (p.ForeColor != ink) p.ForeColor = ink; } if (moved1) jobSnug();
    runAll.Enabled = n[2] + n[3] > 0; stopAll.Enabled = n[0] + n[1] > 0 || planQuit != null; dropAll.Enabled = n[5] > 0 || planQuit != null; tidy.Enabled = n[2] + n[3] + n[4] > 0;
  }
  public string JobSum { get { Draw(); return sum.Text; } }
  public string JobState { get { Draw(); var all = sifts.Concat(new[] { runAll, stopAll, dropAll, tidy }).ToArray(); return string.Join("|", all.Select(p => p.Text + (p.Enabled ? "" : " (tắt)"))) + "\n" + string.Join("\n", Enumerable.Range(0, work.VirtualListSize).Select(i => "- " + string.Join(" | ", work.Items[i].SubItems.Cast<ListViewItem.ListViewSubItem>().Select(s => s.Text)))) + "\n" + (sifts[5].Right <= sifts[5].Parent.ClientSize.Width && tidy.Parent.Right <= tidy.Parent.Parent.ClientSize.Width ? "vua" : "tran"); } }
  public bool JobPress(string t) { var p = sifts.Concat(new[] { runAll, stopAll, dropAll, tidy }).First(x => x.AccessibleName == t); if (!p.Enabled) return false; p.PerformClick(); return true; }

  /* ---- Nội dung ---- */
  void FactFit() { if (factTab == null || facts.Columns.Count == 0) return; var c = TabCols[factTab]; int w = facts.ClientSize.Width - Ui.Px(4); for (int i = 0; i < facts.Columns.Count; i++) facts.Columns[i].Width = w * int.Parse(c[i * 2 + 1]) / 100; if (facts.IsHandleCreated) Native.ShowScrollBar(facts.Handle, 0, false); }
  void FactsSoon(bool again = false) { if (facts == null || !TabCols.ContainsKey(tab)) return; if (again) factKey = null; factTimer.Stop(); factTimer.Start(); }
  static ListViewItem Fact(object tag, params string[] t) { return new ListViewItem(t.Select(x => x ?? "").ToArray()) { Tag = tag, ToolTipText = t.Length > 1 ? t[1] : t[0] }; }
  static ListViewItem Dim(ListViewItem i) { i.ForeColor = Mute; return i; }
  async void FactsNow() {
    factTimer.Stop(); if (!TabCols.ContainsKey(tab) || !In) { factId++; return; } var l = Picked(); var e = l.Count == 1 ? l[0] : null; var b = cur; var t = tab;
    var key = t == "nhat-ky" ? t : t + "|" + (b == null ? "" : b.Name + "|" + b.Public + b.Keeps + b.Frozen + b.Bytes + "|" + string.Join(",", b.Paths) + "|" + b.NoPublic + string.Join(",", b.Tags)) + "|" + l.Count + "|" + (e == null ? l.Sum(x => x.Size) + "" : e.Key + "|" + e.At.Ticks + "|" + e.Size); if (key == factKey) { ActSync(); return; } factKey = key; int me = ++factId;
    if (factTab != t) { factTab = t; facts.BeginUpdate(); facts.Items.Clear(); facts.Columns.Clear(); var c = TabCols[t]; for (int i = 0; i < c.Length; i += 2) facts.Columns.Add(c[i]); facts.EndUpdate(); FactFit(); }
    bool same = b != null && factStore == b.Name && (factFor == null ? null : factFor.Key) == (e == null ? null : e.Key); factFor = e; factStore = b == null ? null : b.Name; fact = null; if (!same) facts.Items.Clear(); factNote.ForeColor = Mute; factNote.Text = "Đang mở..."; ActSync(); Facts1 got = null; string bad = null; diarySeen = Diary.Version;
    bool whole = e == null || e.Folder; string need = t == "nhat-ky" ? null : b == null ? "Chọn một kho ở bên trái." : t != "tin" && l.Count > 1 ? "Đang chọn " + l.Count.ToString("N0") + " mục. Chọn một file để xem " + (t == "quyen" ? "quyền." : t == "headers" ? "headers." : t == "the" ? "thẻ." : "các bản cũ.") : t == "headers" && whole && !S3.On ? "Chọn một file để xem headers." : null;
    if (need != null) got = new Facts1 { Note = need, Bare = true }; else if (t == "nhat-ky") got = DiaryFacts(); else if (t == "tin" && (e == null || e.Folder)) got = Known(b, l, e);
    else { if (t == "tin" && !same) Lay(Known(b, l, e), false); try { got = await Task.Run(() => t == "tin" ? FileFacts(b, l, e) : t == "headers" ? HeadFacts(b, e) : t == "the" ? TagFacts(b, e) : t == "cu" ? OldFacts(b, e) : RightFacts(b, e)); } catch (Exception x) { bad = x.Message; } }
    if (me != factId || IsDisposed) return; if (got == null) { facts.Items.Clear(); facts.Visible = !(bare = true); factNote.ForeColor = Red; factNote.Text = bad; ActSync(); return; } fact = need != null ? null : got; Lay(got, true);
  }
  bool bare; void Lay(Facts1 f, bool note) { facts.BeginUpdate(); facts.Items.Clear(); facts.Items.AddRange(f.Rows.ToArray()); facts.EndUpdate(); facts.Visible = !(bare = f.Bare); FactFit(); if (IsHandleCreated) BeginInvoke((Action)FactFit); // thanh cuộn dọc vừa hiện làm hẹp chỗ
    if (note) factNote.Text = f.Note; ActSync(); }
  static Facts1 Known(Bucket b, List<Entry> l, Entry e) {
    var f = new Facts1(); Action<string, string> add = (k, v) => { if (!string.IsNullOrEmpty(v)) f.Rows.Add(Fact(null, k, v)); };
    if (e != null) { f.Note = Store.Last(e.Key); add("Tên", Store.Last(e.Key)); add("Nằm ở", b.Name + "/" + e.Key); if (e.Folder) add("Loại", "Thư mục"); else { add("Kích thước", Big(e.Size) + " (" + e.Size.ToString("N0") + " byte)"); add("Sửa lúc", e.At.ToLocalTime().ToString("HH:mm:ss dd/MM/yyyy")); } add("Địa chỉ S3", "s3://" + b.Name + "/" + e.Key); return f; }
    if (l.Count > 1) { f.Note = "Đang chọn " + l.Count.ToString("N0") + " mục"; add("Số mục", l.Count.ToString("N0")); add("Thư mục", l.Count(x => x.Folder).ToString("N0")); add("Tổng kích thước file", Big(l.Sum(x => x.Size)) + (l.Any(x => x.Folder) ? ", chưa tính trong thư mục" : "")); return f; }
    f.Note = "Kho " + b.Name; add("Tên kho", b.Name); if (!S3.On) { add("Dung lượng", Big(b.Bytes)); add("Số file", b.Objects.ToString("N0")); add("Ai xem được", b.Public ? "Công khai" : b.Paths.Length > 0 ? "Riêng tư, trừ " + b.Paths.Length + " thư mục công khai" : "Riêng tư"); } add("Giữ bản cũ", b.Keeps ? "Có" : "Không"); if (b.Frozen) add("Đang khoá", "Chỉ xem và tải về"); add("Tạo lúc", b.Made); add("Chủ kho", b.Owner); add("Nhãn", string.Join(", ", b.Tags)); return f;
  }
  static Facts1 FileFacts(Bucket b, List<Entry> l, Entry e) { var f = Known(b, l, e); var d = Api.Call("GET", "/buckets/" + b.Name + "/info?key=" + Store.Esc(e.Key)); f.Rows.Insert(3, Fact(null, "Loại", d["type"] as string)); f.Rows.Add(Fact(null, "Mã kiểm tra (ETag)", d["etag"] as string)); var u = d["url"] as string; if (u != null || !S3.On) f.Rows.Add(Fact(null, "Địa chỉ công khai", u ?? "Không có, file đang riêng tư")); f.Data = u; return f; }
  static Dictionary<string, object> Sub(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) ? v as Dictionary<string, object> ?? new Dictionary<string, object>() : new Dictionary<string, object>(); }
  /** Chưa chọn file, hoặc chọn thư mục: thẻ nói về cả kho. */
  static string OfStore(Bucket b, Entry e, string what) { return e == null ? "Kho " + b.Name + ". Chọn một file để xem " + what + " của file đó." : "Thư mục không có " + what + " riêng, đây là " + what + " của kho " + b.Name + "."; }
  static Facts1 HeadFacts(Bucket b, Entry e) {
    if (e == null || e.Folder) return new Facts1 { Note = OfStore(b, e, "headers"), Rows = Sub(Api.Call("GET", "/buckets/" + b.Name + "/headers"), "fixed").OrderBy(x => x.Key).Select(x => Dim(Fact(null, x.Key, x.Value as string))).ToList() };
    var d = Api.Call("GET", "/buckets/" + b.Name + "/headers?key=" + Store.Esc(e.Key)); var f = new Facts1 { Data = d, Note = Store.Last(e.Key) }; foreach (var x in Sub(d, "headers").OrderBy(x => x.Key != "content-type")) f.Rows.Add(Fact(x.Key, x.Key, x.Value as string)); foreach (var x in Sub(d, "meta")) f.Rows.Add(Fact(HeadForm.Own + x.Key, HeadForm.Own + x.Key, x.Value as string)); foreach (var x in Sub(d, "fixed")) if (!string.IsNullOrEmpty(x.Value as string)) f.Rows.Add(Dim(Fact(null, x.Key, x.Value as string))); return f;
  }
  static Facts1 TagFacts(Bucket b, Entry e) {
    if (e == null || e.Folder) {
      if (!S3.On) return new Facts1 { Note = b.Tags.Length == 0 ? "Kho " + b.Name + " chưa có nhãn. Chọn một file để xem thẻ của file đó." : OfStore(b, e, "thẻ"), Bare = b.Tags.Length == 0, Rows = b.Tags.Select(x => Fact(null, x, "Nhãn của kho")).ToList() };
      try { var s = Api.List("/buckets/" + b.Name + "/tags").Cast<Dictionary<string, object>>().Select(x => new KeyValuePair<string, string>((string)x["key"], (string)x["value"])).ToList(); return new Facts1 { Data = s, Bare = s.Count == 0, Note = s.Count == 0 ? "Kho " + b.Name + " chưa có thẻ nào. Chọn một file để xem thẻ của file đó." : OfStore(b, e, "thẻ"), Rows = s.Select(x => Fact(x.Key, x.Key, x.Value)).ToList() }; }
      catch (ApiError x) { if (x.Status == 0 || x.Status == 401) throw; return new Facts1 { Bare = true, Note = (x.Status == 403 ? "Khoá này không được xem thẻ của kho." : "Nhà cung cấp này không có thẻ cho cả kho.") + " Chọn một file để xem thẻ của file đó." }; }
    }
    var l = Api.List("/buckets/" + b.Name + "/tags?key=" + Store.Esc(e.Key)).Cast<Dictionary<string, object>>().Select(x => new KeyValuePair<string, string>((string)x["key"], (string)x["value"])).ToList(); return new Facts1 { Data = l, Note = Store.Last(e.Key) + (l.Count == 0 ? " chưa có thẻ nào." : ", " + l.Count + " trong tối đa 10 thẻ"), Rows = l.Select(x => Fact(x.Key, x.Key, x.Value)).ToList() }; }
  static Facts1 OldFacts(Bucket b, Entry e) {
    if (e == null || e.Folder) return new Facts1 { Bare = true, Note = b.Keeps ? "Kho " + b.Name + " đang giữ bản cũ. Chọn một file để xem các bản." : "Kho " + b.Name + " chưa giữ bản cũ, file bị sửa hoặc xoá sẽ mất hẳn." };
    var l = Api.List("/buckets/" + b.Name + "/versions?key=" + Store.Esc(e.Key)).Cast<Dictionary<string, object>>().ToList(); return new Facts1 { Note = b.Keeps ? Store.Last(e.Key) + ", " + l.Count + " bản" : "Kho này chưa giữ bản cũ. Bật ở menu Kho, mục Giữ bản cũ của file.", Rows = l.Select(d => Fact(d, (Say.Time(d["modified"]) ?? DateTime.MinValue).ToString("HH:mm:ss dd/MM/yyyy"), Big(Convert.ToDouble(d["size"])), (bool)d["latest"] ? "Đang dùng" : "")).ToList() }; }
  Facts1 DiaryFacts() { var l = Diary.Get(); return new Facts1 { Data = l, Note = l.Count == 0 ? "Chưa có việc nào từ lúc mở app." : l.Count.ToString("N0") + " việc từ lúc mở app, mới nhất ở trên", Rows = l.Select(x => { var i = Fact(null, x.At.ToString("HH:mm:ss"), x.What, x.Where, x.Result); i.ToolTipText = x.Where + "\n" + x.Result; if (x.Bad) i.ForeColor = Red; return i; }).ToList() }; }
  /** Nối thẳng S3 mà chưa chọn file: quyền của cả kho. Thư mục không có quyền riêng. */
  static Facts1 StoreRights(Bucket b, Entry e) {
    var f = new Facts1(); var l = Api.List("/buckets/" + b.Name + "/acl").Cast<Dictionary<string, object>>().ToList(); bool open = false;
    foreach (var x in l) { var kind = (string)x["kind"]; bool pol = kind == "policy"; if (kind == "all" || (pol && true.Equals(x["open"]))) open = true; f.Rows.Add(Fact(null, (string)x["who"], (string)x["right"], pol ? "Bucket policy của kho" : true.Equals(x["owner"]) ? "Chủ của kho" : "Đặt cho cả kho")); }
    if (!open) f.Rows.Insert(0, Fact(null, "Mọi người", l.Any(x => (string)x["kind"] == "policy") ? "Không rõ" : "Không mở ở mức kho", "Từng file vẫn có thể được mở riêng"));
    f.Note = e == null ? "Kho " + b.Name + ". Chọn một file để xem quyền của file đó." : "Thư mục không có quyền riêng, đây là quyền của kho " + b.Name + "."; return f;
  }
  static Facts1 RightFacts(Bucket b, Entry e) {
    var f = new Facts1 { Note = e == null ? "Kho " + b.Name : Store.Last(e.Key) }; if (S3.On && (e == null || e.Folder)) return StoreRights(b, e); if (S3.On) { var l = Api.List("/buckets/" + b.Name + "/acl?key=" + Store.Esc(e.Key)).Cast<Dictionary<string, object>>().ToList(); f.Data = l.Any(x => (string)x["kind"] == "all" && (string)x["right"] != "Xem quyền"); foreach (var x in l) f.Rows.Add(Fact(null, (string)x["who"], (string)x["right"], true.Equals(x["owner"]) ? "Chủ của file" : "Đặt riêng cho file này")); f.Note += true.Equals(f.Data) ? ", ai có địa chỉ cũng xem được" : ""; return f; }
    var path = e == null ? null : b.Paths.FirstOrDefault(p => e.Key.StartsWith(p, StringComparison.Ordinal)); bool open = b.Public || path != null; f.Data = open; f.Rows.Add(Fact(null, "Mọi người có địa chỉ file", open ? "Xem và tải về" : "Không xem được", b.Public ? "Kho đang công khai" : path != null ? "Thư mục " + path.TrimEnd('/') + " đang công khai" : b.NoPublic ? "Kho đang chặn công khai" : "Kho đang riêng tư"));
    if (b.Owner != null) { f.Rows.Add(Fact(null, b.Owner, "Toàn quyền", "Chủ kho")); f.Rows.Add(Fact(null, Config.Now.Email + " (bạn)", b.CanWrite && !b.Frozen ? "Xem, thêm, sửa, xoá" : "Chỉ xem", b.Frozen ? "Kho đang khoá" : "Chủ kho chia sẻ cho bạn")); return f; }
    f.Rows.Add(Fact(null, Config.Now.Email + " (bạn)", b.Frozen ? "Chỉ xem, kho đang khoá" : "Toàn quyền", "Chủ kho")); foreach (var m in Api.List("/buckets/" + b.Name + "/members").Cast<Dictionary<string, object>>()) f.Rows.Add(Fact(null, (string)m["email"], (bool)m["canWrite"] && !b.Frozen ? "Xem, thêm, sửa, xoá" : "Chỉ xem", (bool)m["accepted"] ? "Bạn chia sẻ kho cho họ" : "Đã mời, chưa nhận"));
    foreach (var k in Api.List("/keys").Cast<Dictionary<string, object>>()) { var only = k["buckets"] as IList; if ((only != null && !only.Contains(b.Name)) || !(bool)k["enabled"]) continue; var x = Say.Time(k["expiresAt"]); if (x != null && x < DateTime.Now) continue; f.Rows.Add(Fact(null, "Access key " + k["name"], (string)k["perm"] == "rw" && !b.Frozen ? "Xem, thêm, sửa, xoá" : "Chỉ xem", x == null ? "Khoá bạn đã tạo" : "Khoá bạn đã tạo, hết hạn " + Say.At(k["expiresAt"]))); }
    if (e != null) foreach (var s in Api.List("/shares").Cast<Dictionary<string, object>>().Where(s => (string)s["bucket"] == b.Name && ((string)s["key"] == e.Key || (((string)s["key"]).EndsWith("/") && e.Key.StartsWith((string)s["key"], StringComparison.Ordinal))))) { var x = Say.Time(s["expiresAt"]); if (x != null && x < DateTime.Now) continue; f.Rows.Add(Fact(null, "Người có link chia sẻ", "Xem và tải về", ((bool)s["hasPassword"] ? "Cần mật khẩu, " : "") + (x == null ? "không hết hạn" : "hết hạn " + Say.At(s["expiresAt"])))); } return f;
  }

  /* ---- Nút ---- */
  void Act1(string id, string text, Func<bool> show, Func<bool> on, Action a, bool enter = false) { var b = Dlg.Btn(text, a); b.Margin = new Padding(Ui.Px(6), 0, 0, 0); b.Visible = false; b.Tag = enter ? "enter" : null; actBar.Controls.Add(b); acts.Add(new Act { B = b, Tab = id, Show = show, On = on }); }
  void ActSync() { if (actBar == null) return; actBar.SuspendLayout(); foreach (var a in acts) { bool v = a.Tab == tab && fact != null && a.Show(); if (a.B.Visible != v || !a.B.IsHandleCreated) a.B.Visible = v; if (v) a.B.Enabled = tools.Enabled && a.On(); } actBar.ResumeLayout(); }
  object FactRow { get { return facts.SelectedItems.Count == 1 ? facts.SelectedItems[0].Tag : null; } }
  void CopyFacts() { var l = facts.SelectedItems.Cast<ListViewItem>().Select(i => tab == "tin" || tab == "headers" || tab == "the" ? i.SubItems[1].Text : string.Join("\t", i.SubItems.Cast<ListViewItem.ListViewSubItem>().Select(s => s.Text))).ToArray(); if (l.Length > 0) Say.Copy(string.Join("\r\n", l)); }
  /** Lưu thay đổi của file đang xem rồi đọc lại. */
  async Task FactSave(string what, string t, object body) { var b = factStore; await Work(t, () => Api.Call("POST", "/buckets/" + b + "/" + what, body)); FactsSoon(true); ActSync(); }
  void Acts() {
    Func<bool> yes = () => true, row = () => facts.SelectedItems.Count > 0, own = () => FactRow != null, web = () => !S3.On && cur != null && cur.Owner == null, edit = () => CanPut, isFile = () => factFor != null && !factFor.Folder, onFile = () => CanPut && isFile(), tagged = () => CanPut && fact.Data is List<KeyValuePair<string, string>>;
    Act1("tin", "Chép giá trị", yes, row, CopyFacts, true); Act1("tin", "Chép địa chỉ công khai", () => fact.Data is string, yes, () => Say.Copy((string)fact.Data));
    Act1("headers", "Thêm...", onFile, yes, () => HeadEdit(null)); Act1("headers", "Sửa...", onFile, own, () => HeadEdit((string)FactRow), true); Act1("headers", "Xoá", onFile, () => own() && (string)FactRow != "content-type", HeadDrop); Act1("headers", "Chép giá trị", yes, row, CopyFacts);
    Act1("the", "Nhãn của kho...", () => web() && !isFile(), yes, () => { Tags(); }); Act1("the", "Thêm...", tagged, () => TagList.Count < (isFile() ? 10 : 50), () => TagEdit(null)); Act1("the", "Sửa...", tagged, own, () => TagEdit((string)FactRow), true); Act1("the", "Xoá", tagged, own, async () => { var k = (string)FactRow; if (Ui.Ask("Xoá thẻ " + k + " của " + (isFile() ? Store.Last(factFor.Key) : "kho " + factStore) + "?")) await TagSave(isFile() ? factFor.Key : null, TagList.Where(x => x.Key != k).ToList()); });
    Act1("cu", "Thùng rác...", () => Mine && !isFile(), yes, () => { using (var f = new TrashForm(cur)) f.ShowDialog(this); dirty = true; }); Act1("cu", "Giữ bản cũ của file...", () => Mine && !isFile() && !cur.Keeps, yes, Keep); Act1("cu", "Lấy lại bản này", onFile, () => own() && !(bool)((Dictionary<string, object>)FactRow)["latest"], async () => { var d = (Dictionary<string, object>)FactRow; var n = facts.SelectedItems[0].Text; var k = factFor.Key; if (Ui.Ask("Lấy lại bản lưu lúc " + n + " của " + Store.Last(k) + "?\n\nBản đó thành bản mới nhất, các bản khác vẫn còn.")) await FactSave("restore", "Đang lấy lại...", new { key = k, version = (string)d["id"] }); });
    Act1("cu", "Tải bản này về", isFile, own, OldDown, true);
    Act1("quyen", "Cho mọi người xem", () => S3.On && false.Equals(fact.Data), yes, () => Acl(true)); Act1("quyen", "Chỉ mình tôi xem", () => S3.On && true.Equals(fact.Data), yes, () => Acl(false));
    Act1("quyen", "Lấy link...", () => web() && factFor != null, yes, () => { Share(); FactsSoon(true); }); Act1("quyen", "Người dùng chung...", web, yes, () => { using (var f = new MembersForm(cur)) f.ShowDialog(this); FactsSoon(true); }); Act1("quyen", "Công khai kho...", () => web() && !cur.Public, () => !cur.NoPublic, Publish); Act1("quyen", "Tắt công khai...", () => web() && cur.Public, yes, Publish);
    Act1("nhat-ky", "Nhật ký trên máy chủ...", web, yes, () => { using (var f = new LogForm(cur)) f.ShowDialog(this); }); Act1("nhat-ky", "Lưu ra Excel", yes, () => facts.Items.Count > 0, () => { try { Launch(Csv.Save(Config.Now.Folder, "nhat-ky-app", new[] { new[] { "Lúc", "Việc", "File", "Kết quả" } }.Concat(Diary.Get().Select(x => new[] { x.At.ToString("yyyy-MM-dd HH:mm:ss"), x.What, x.Where, x.Result })))); } catch (IOException e) { Ui.Error(e.Message); } catch (UnauthorizedAccessException e) { Ui.Error(e.Message); } }); Act1("nhat-ky", "Xoá nhật ký", yes, () => facts.Items.Count > 0, () => { Diary.Clear(); });
  }
  async void Acl(bool open) { var k = factFor.Key; if (Ui.Ask(open ? "Cho mọi người xem " + Store.Last(k) + "?\n\nAi có địa chỉ file cũng xem và tải được, không cần đăng nhập." : "Chỉ để mình bạn xem " + Store.Last(k) + "?\n\nMọi quyền riêng đã đặt cho file này sẽ bị gỡ.")) await FactSave("acl", "Đang đổi quyền...", new Rights1 { key = k, @public = open }); }
  class Rights1 { public string key { get; set; } public bool @public { get; set; } }
  async void OldDown() { var d = (Dictionary<string, object>)FactRow; var b = factStore; var k = factFor.Key; string to = null; UseWaitCursor = true; factNote.Text = "Đang tải về..."; bool ok = await Guard(() => Task.Run(() => { to = OldForm.Take(b, k, (string)d["id"], Say.Time(d["modified"]), () => IsDisposed); })); if (IsDisposed) return; UseWaitCursor = false; if (ok) Diary.Add("Tải bản cũ", b + "/" + k, "Xong", false); if (factFor != null && factFor.Key == k && tab == "cu") factNote.Text = ok ? "Đã lưu " + to : "Chưa tải được bản này."; }
  static Dictionary<string, string> Texts(Dictionary<string, object> d) { return d.ToDictionary(x => x.Key, x => x.Value as string ?? ""); }
  async void HeadEdit(string name) {
    var d = (Dictionary<string, object>)fact.Data; var heads = Texts(Sub(d, "headers")); var meta = Texts(Sub(d, "meta")); var k = factFor.Key; string was = name == null ? "" : name.StartsWith(HeadForm.Own) ? meta[name.Substring(HeadForm.Own.Length)] : heads[name];
    using (var f = new HeadForm(Store.Last(k), name, was, heads.Keys, cur.Keeps)) { if (f.ShowDialog(this) != DialogResult.OK || (f.Value == was && name != null)) return; if (f.Key.StartsWith(HeadForm.Own)) meta[f.Key.Substring(HeadForm.Own.Length)] = f.Value; else heads[f.Key] = f.Value; }
    await FactSave("headers", "Đang lưu headers...", new { key = k, etag = (string)d["etag"], headers = heads, meta = meta });
  }
  async void HeadDrop() {
    var name = (string)FactRow; var d = (Dictionary<string, object>)fact.Data; var heads = Texts(Sub(d, "headers")); var meta = Texts(Sub(d, "meta")); var k = factFor.Key; if (!Ui.Ask("Xoá header " + name + " của " + Store.Last(k) + "?")) return; if (name.StartsWith(HeadForm.Own)) meta.Remove(name.Substring(HeadForm.Own.Length)); else heads.Remove(name);
    await FactSave("headers", "Đang lưu headers...", new { key = k, etag = (string)d["etag"], headers = heads, meta = meta });
  }
  List<KeyValuePair<string, string>> TagList { get { return (fact == null ? null : fact.Data as List<KeyValuePair<string, string>>) ?? new List<KeyValuePair<string, string>>(); } }
  async void TagEdit(string name) {
    var l = TagList.ToList(); var k = factFor == null || factFor.Folder ? null : factFor.Key; int at = l.FindIndex(x => x.Key == name); using (var f = new PairForm(name == null ? "Thêm thẻ" : "Sửa thẻ", name ?? "", at < 0 ? "" : l[at].Value, l.Where(x => x.Key != name).Select(x => x.Key).ToArray())) { if (f.ShowDialog(this) != DialogResult.OK) return; var n = new KeyValuePair<string, string>(f.Key, f.Value); if (at < 0) l.Add(n); else l[at] = n; } await TagSave(k, l);
  }
  Task TagSave(string k, List<KeyValuePair<string, string>> l) { return FactSave("tags", "Đang lưu thẻ...", new { key = k, tags = l.Select(x => new { key = x.Key, value = x.Value }).ToArray() }); }
  public string TabState { get { return tab + "\n" + string.Join("|", tabs.Select(t => t.Text)) + "\n" + factNote.Text + (bare ? " (gọn)" : "") + "\n" + string.Join("|", acts.Where(a => a.B.Visible && a.Tab == tab).Select(a => a.B.Text + (a.B.Enabled ? "" : " (tắt)"))) + "\n" + string.Join("\n", facts.Items.Cast<ListViewItem>().Select(i => "- " + string.Join(" | ", i.SubItems.Cast<ListViewItem.ListViewSubItem>().Select(s => s.Text)))) + "\n" + bottom.Height + " " + (tabs[7].Right <= strip.ClientSize.Width ? "vua" : "tran"); } }
  public void TabPress(string t) { if (t == "Đang chạy") { tabs[0].PerformClick(); return; } var b = tabs.FirstOrDefault(x => x.Text == t); if (b != null) b.PerformClick(); }
  public string TabAct(string t, string row) { if (row != null) { facts.SelectedItems.Clear(); foreach (ListViewItem i in facts.Items) if (i.Text == row || row == "#" + i.Index) i.Selected = true; } var a = acts.FirstOrDefault(x => x.Tab == tab && x.B.Visible && x.B.Text == t); if (a == null || !a.B.Enabled) return "tat"; BeginInvoke((Action)a.B.PerformClick); return "ok"; }
}
class HeadForm : Dlg {
  public const string Own = "x-amz-meta-"; static readonly string[] Plain = { "cache-control", "content-disposition", "content-encoding", "content-language", "content-type" }, Hints = { "Trình duyệt được giữ file bao lâu. Ví dụ: max-age=86400", "Mở trong trình duyệt hay tải về. Ví dụ: attachment", "Cách nén của file. Ví dụ: gzip", "Ngôn ngữ của file. Ví dụ: vi", "Loại file. Ví dụ: image/png" };
  readonly ComboBox pick; readonly TextBox name, box; readonly string old; public string Key { get { return old ?? ((string)pick.SelectedItem == Other ? Own + name.Text.Trim().ToLowerInvariant() : (string)pick.SelectedItem); } } public string Value { get { return box.Text.Trim(); } } const string Other = "Tự đặt tên";
  public HeadForm(string file, string key, string value, IEnumerable<string> had, bool keeps) : base(key == null ? "Thêm header" : "Sửa header") {
    old = key; Title(file); if (key == null) { pick = Row("Header", Combo(Plain.Where(p => !had.Contains(p)).Concat(new[] { Other }).ToArray(), 0)); name = Row("Tên riêng", new TextBox { MaxLength = 100 }); } else Row("Header", new TextBox { Text = key, ReadOnly = true }); box = Row("Giá trị", new TextBox { Text = value, MaxLength = 1000 }); var hint = Note(""); Note("Chỉ dùng chữ không dấu, số và ký hiệu. Giờ sửa của file sẽ đổi theo lúc lưu." + (keeps ? " Kho đang giữ bản cũ nên mỗi lần lưu thêm một bản của file." : ""));
    Action tell = () => { int i = Array.IndexOf(Plain, old ?? (string)pick.SelectedItem); hint.Text = i >= 0 ? Hints[i] : "Tên được lưu với phần đầu " + Own; if (name != null) name.Enabled = i < 0; }; if (pick != null) pick.SelectedIndexChanged += (s, e) => tell(); tell();
    var ok = Btn("Lưu", () => { string bad = old == null && name.Enabled && !System.Text.RegularExpressions.Regex.IsMatch(name.Text.Trim(), "^[A-Za-z0-9][A-Za-z0-9._-]*$") ? "Tên riêng chỉ gồm chữ không dấu, số, dấu gạch và dấu chấm." : Value == "" ? "Nhập giá trị. Muốn bỏ header thì dùng nút Xoá." : Value.Any(c => c < 32 || c > 126) ? "Giá trị chỉ được dùng chữ không dấu, số và ký hiệu." : null; if (bad != null) Ui.Error(bad); else DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok; Shown += (s, e) => { if (old != null) { box.Focus(); box.SelectAll(); } };
  }
}
class PairForm : Dlg {
  readonly TextBox a, b; public string Key { get { return a.Text.Trim(); } } public string Value { get { return b.Text.Trim(); } }
  public PairForm(string title, string key, string value, string[] had) : base(title) { a = Row("Tên thẻ", new TextBox { Text = key, MaxLength = 128 }); b = Row("Giá trị", new TextBox { Text = value, MaxLength = 256 }); Note("Ví dụ: tên thẻ khach-hang, giá trị Minh Anh. Viết không dấu, dùng được số, dấu cách và các dấu + - = . _ : / @"); var ok = Btn("Lưu", () => { if (Key == "") Ui.Error("Nhập tên thẻ."); else if (had.Contains(Key)) Ui.Error("Đã có thẻ tên " + Key + "."); else DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok; }
}
}
