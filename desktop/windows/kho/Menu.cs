using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Thanh menu và các việc gọi từ đó: cài đặt kho, chép cắt dán, xem trước, mở để sửa. */
partial class KhoForm {
  readonly Dictionary<ToolStripItem, Func<bool>> can = new Dictionary<ToolStripItem, Func<bool>>(); ToolStripMenuItem storeMenu, gridItem, peekItem, logItem; MenuStrip menu;
  public static Func<IWin32Window, string, string> AskDir = (o, t) => { using (var d = new FolderBrowserDialog { Description = t, SelectedPath = Config.Now.Folder }) return d.ShowDialog(o) == DialogResult.OK ? d.SelectedPath : null; };
  public static Action<string> Launch = Ui.Open;
  bool Idle { get { return In && tools.Enabled; } } bool OnStore { get { return Idle && cur != null; } } bool Here1 { get { return OnStore && search == null; } }
  int Count { get { return files.SelectedIndices.Count; } } bool OneFile { get { return OnStore && Count == 1 && Picked().All(x => !x.Folder); } }

  static readonly HashSet<string> WebOnly = new HashSet<string> { "Kho được chia sẻ cho bạn...", "Công khai kho...", "Công khai theo thư mục...", "Chặn công khai...", "Chia sẻ kho cho người khác...", "Trang web của kho...", "Khoá kho, chỉ cho xem...", "Tự xoá file cũ...", "Tự sao sang kho khác...", "Sao lưu ra S3 khác...", "Lấy file từ S3 khác về...", "Nhật ký kho...", "Nhãn của kho...", "Nhập file từ đường dẫn web...", "Lấy link chia sẻ...", "Link đã tạo...", "Kết nối S3 khác...", "Mở trang web" }; readonly HashSet<ToolStripItem> webItems = new HashSet<ToolStripItem>();
  void Slim(ToolStripMenuItem m) { ToolStripItem bar = null; bool any = false; foreach (ToolStripItem i in m.DropDownItems) { if (i is ToolStripSeparator) { i.Available = false; if (any) bar = i; any = false; continue; } bool on = !(S3.On && webItems.Contains(i)); i.Available = on; if (!on) continue; if (bar != null) { bar.Available = true; bar = null; } any = true; } }
  void Menus() {
    menu = new MenuStrip { Dock = DockStyle.Top, BackColor = Color.White, ForeColor = Ink, Font = new Font("Segoe UI", 9.75f), Padding = new Padding(Ui.Px(8), Ui.Px(3), 0, Ui.Px(3)), Visible = false, AccessibleName = "Menu" };
    Func<string, ToolStripMenuItem> head = t => { var m = new ToolStripMenuItem(t); menu.Items.Add(m); m.DropDown.Opening += (s, e) => { peekItem.Checked = Config.Now.Peek; gridItem.Checked = Grid; Slim(m); foreach (ToolStripItem i in m.DropDownItems) if (can.ContainsKey(i)) i.Enabled = can[i](); }; m.DropDown.Closed += (s, e) => { foreach (ToolStripItem i in m.DropDownItems) i.Enabled = true; }; return m; }; // bật lại khi đóng, vì mục tắt thì phím tắt cũng không chạy
    // key: phím chạy ở mọi nơi; show: chỉ ghi chú, phím do danh sách file xử lý để không giành phím của ô nhập chữ
    Func<ToolStripMenuItem, string, Keys, string, Func<bool>, Action, ToolStripMenuItem> add = (m, t, key, show, ok, act) => { var i = new ToolStripMenuItem(t); if (key != Keys.None) i.ShortcutKeys = key; if (show != null) i.ShortcutKeyDisplayString = show; can[i] = ok; i.Click += (s, e) => { if (can[i]()) act(); }; m.DropDownItems.Add(i); return i; };
    Action<ToolStripMenuItem> line = m => m.DropDownItems.Add(new ToolStripSeparator()); const Keys C = Keys.Control, S = Keys.Shift; Func<bool> idle = () => Idle, on = () => OnStore, here = () => Here1 && CanPut, mine = () => Mine, edit = () => OnStore && Count > 0 && CanPut, some = () => OnStore && Count > 0, one = () => OnStore && Count == 1, file = () => OneFile, always = () => true;

    var k = storeMenu = head("Kho"); k.DropDown.Opening += (s, e) => { k.DropDownItems["public"].Text = cur != null && cur.Public ? "Tắt công khai..." : "Công khai kho..."; k.DropDownItems["block"].Text = cur != null && cur.NoPublic ? "Bỏ chặn công khai..." : "Chặn công khai..."; k.DropDownItems["freeze"].Text = cur != null && cur.Frozen ? "Mở khoá kho..." : "Khoá kho, chỉ cho xem..."; k.DropDownItems["keeps"].Text = cur != null && cur.Keeps ? "Ngừng giữ bản cũ..." : "Giữ bản cũ của file..."; };
    add(k, "Tạo kho...", C | Keys.N, null, idle, NewStore); add(k, "Xoá kho...", Keys.None, null, mine, DropStore); add(k, "Kho được chia sẻ cho bạn...", C | S | Keys.E, null, idle, Invited); add(k, "Làm mới", Keys.None, "F5", always, Reload); line(k);
    add(k, "Chép tất cả file sang kho khác...", C | S | Keys.C, null, on, () => AllTo("copy")); add(k, "Chuyển tất cả file sang kho khác...", C | S | Keys.M, null, on, () => AllTo("move")); add(k, "Tải tất cả file về máy...", C | S | Keys.D, null, on, AllDown); add(k, "Lưu danh sách file ra Excel...", C | S | Keys.G, null, on, SaveList); line(k);
    add(k, "Công khai kho...", C | Keys.L, null, mine, Publish).Name = "public"; add(k, "Công khai theo thư mục...", C | Keys.O, null, mine, Paths); add(k, "Chặn công khai...", C | Keys.B, null, mine, Block).Name = "block"; add(k, "Chia sẻ kho cho người khác...", C | S | Keys.B, null, mine, () => { using (var f = new MembersForm(cur)) f.ShowDialog(this); }); add(k, "Trang web của kho...", C | Keys.W, null, mine, WebPage); line(k);
    add(k, "Khoá kho, chỉ cho xem...", C | S | Keys.K, null, mine, Freeze).Name = "freeze"; add(k, "Giữ bản cũ của file...", C | S | Keys.V, null, mine, Keep).Name = "keeps"; add(k, "Tự xoá file cũ...", C | Keys.I, null, mine, Expire); add(k, "Tự sao sang kho khác...", C | S | Keys.R, null, mine, Mirror); add(k, "Sao lưu ra S3 khác...", C | S | Keys.S, null, mine, () => { var b = cur.Name; FarOpen(l => new BackupForm(b, l)); }); add(k, "Lấy file từ S3 khác về...", C | S | Keys.I, null, () => Mine && CanPut, () => { var b = cur.Name; var p = search == null ? prefix : ""; FarOpen(l => new PullForm(b, p, l)); }); line(k);
    add(k, "Gắn thành ổ đĩa...", C | Keys.M, null, idle, DriveBox); add(k, "Thùng rác...", C | Keys.T, null, mine, () => { using (var f = new TrashForm(cur)) f.ShowDialog(this); dirty = true; }); add(k, "Nhật ký kho...", C | Keys.J, null, mine, () => { using (var f = new LogForm(cur)) f.ShowDialog(this); }); add(k, "Nhãn của kho...", C | S | Keys.T, null, mine, Tags); add(k, "Dung lượng và file trùng...", C | S | Keys.Y, null, on, () => { var b = cur.Name; string to = null; using (var f = new StatsForm(cur, CanPut, x => to = x)) f.ShowDialog(this); dirty = true; if (to != null) { if (to == "") Go(cur, ""); else Reach(b, to); } }); add(k, "Thông tin kho...", C | Keys.P, null, on, () => { using (var f = new StoreInfo(cur)) f.ShowDialog(this); });

    var t1 = head("File"); add(t1, "Tải file lên...", C | Keys.U, null, here, PickFiles); add(t1, "Tải thư mục lên...", C | S | Keys.U, null, here, PickFolder); add(t1, "Nhập file từ đường dẫn web...", Keys.None, null, here, FromWeb); line(t1);
    add(t1, "Mở", Keys.None, "Enter", one, Open); add(t1, "Mở để sửa", C | Keys.E, null, () => OneFile && CanPut, Edit); add(t1, "Tải về", C | Keys.D, null, some, () => Download(Picked(), Config.Now.Folder)); add(t1, "Tải về nơi khác...", Keys.None, null, some, DownloadTo); line(t1);
    add(t1, "Chép", Keys.None, "Ctrl+C", some, () => Hold(false)); add(t1, "Cắt", Keys.None, "Ctrl+X", edit, () => Hold(true)); add(t1, "Dán", Keys.None, "Ctrl+V", () => Here1 && CanPut && CanPaste, Paste); line(t1);
    add(t1, "Thư mục mới...", C | S | Keys.N, null, here, NewFolder); add(t1, "Đổi tên...", Keys.None, "F2", () => OnStore && CanPut && (Count == 1 || (Count > 1 && search == null)), Rename); add(t1, "Ghim vào cột trái", C | S | Keys.P, null, () => OnStore && PinKey != null, TogglePin).Name = "pin"; t1.DropDown.Opening += (s, e) => { t1.DropDownItems["pin"].Text = PinKey != null && IsPin(cur.Name, PinKey) ? "Bỏ ghim" : "Ghim vào cột trái"; }; add(t1, "Xoá...", Keys.None, "Delete", edit, Delete); line(t1);
    add(t1, "Lấy link chia sẻ...", C | Keys.K, null, () => Mine && Count == 1, Share); add(t1, "Tạo link tải trực tiếp...", C | Keys.G, null, () => OnStore && Picked().Any(x => !x.Folder), () => { using (var f = new UrlForm(cur.Name, Picked().Where(x => !x.Folder).ToList())) f.ShowDialog(this); }); line(t1);
    add(t1, "Bản cũ của file...", C | Keys.H, null, file, () => { using (var f = new OldForm(cur, Picked()[0])) f.ShowDialog(this); dirty = true; }); add(t1, "Thông tin file...", Keys.None, "Alt+Enter", file, Facts);

    var t2 = head("Công cụ"); add(t2, "Link đã tạo...", C | S | Keys.L, null, idle, () => { using (var f = new LinksForm()) f.ShowDialog(this); }); add(t2, "Kết nối S3 khác...", Keys.None, null, idle, () => { using (var f = new FarForm()) f.ShowDialog(this); }); peekItem = add(t2, "Khung xem trước", Keys.F3, null, idle, () => { Config.Now.Peek = !Config.Now.Peek; Config.Now.Save(); PeekFit(); }); add(t2, "Khung chi tiết", Keys.F6, null, idle, () => ShowTab(tab == "" ? shut ?? "tin" : "", true)); gridItem = add(t2, "Xem dạng lưới", Keys.F4, null, idle, ToggleGrid); add(t2, "Lùi lại", Keys.None, "Alt+Left", () => Idle && prev.Enabled, () => Walk(-1)); add(t2, "Đi tới", Keys.None, "Alt+Right", () => Idle && next1.Enabled, () => Walk(1)); line(t2);
    add(t2, "Đổi nơi lưu file tải về...", Keys.None, null, always, () => PickHome()); add(t2, "Tốc độ và số file cùng lúc...", Keys.None, null, always, SpeedBox); add(t2, "Mở nơi lưu file tải về", Keys.None, null, always, () => { Directory.CreateDirectory(Config.Now.Folder); Ui.Open(Config.Now.Folder); }); add(t2, "Mở trang web", Keys.None, null, always, () => Ui.Open(Here())); line(t2);
    add(t2, "Kiểm tra bản mới", Keys.None, null, always, () => NewCheck(true)); logItem = add(t2, "Đăng xuất", Keys.None, null, always, Account);
    stores.MouseUp += (s, e) => { if (e.Button == MouseButtons.Right && stores.HitTest(e.Location).Item != null) storeMenu.DropDown.Show(stores, e.Location); };
    // Việc cần máy chủ FixNhanh thì ẩn đi khi nối thẳng bằng khoá S3
    foreach (var i in menu.Items.Cast<ToolStripMenuItem>().SelectMany(m => m.DropDownItems.OfType<ToolStripMenuItem>()).Where(i => WebOnly.Contains(i.Text)).ToList()) { var was = can[i]; can[i] = () => !S3.On && was(); webItems.Add(i); }
    Controls.Add(menu); MainMenuStrip = menu;
  }

  /* ---- Cả kho ---- */
  async void DropStore() {
    var b = cur; using (var f = new DropForm(b)) if (f.ShowDialog(this) != DialogResult.OK) return;
    Jobs.Halt(Jobs.Snapshot().Where(j => j.Bucket == b.Name)); UseWaitCursor = true; tools.Enabled = false; bool ok = false;
    try { ok = await Guard(() => Task.Run(() => Api.Call("DELETE", "/buckets/" + b.Name, new { confirm = b.Name }))); } finally { UseWaitCursor = false; tools.Enabled = true; }
    if (ok) { round++; loading = false; cur = null; prefix = ""; search = null; find.Text = ""; Arrange(new List<Entry>()); Crumbs(); } await Stores();
  }
  async void AllTo(string mode) {
    var from = cur.Name; var others = buckets.Where(b => b.Name != from && !b.Locked).Select(b => b.Name).ToArray(); if (others.Length == 0) { Ui.Error("Bạn chỉ có một kho. Hãy tạo thêm kho trước."); return; }
    string to; using (var f = new PickStore(from, others, mode == "copy")) { if (f.ShowDialog(this) != DialogResult.OK) return; to = f.Value; }
    await Work(mode == "copy" ? "Đang chép..." : "Đang chuyển...", () => { var l = Store.All(from, "", () => false); if (l.Count == 0) throw new Exception("Kho này chưa có file nào."); Shift(l, from, to, "", mode); });
  }
  async void AllDown() { var b = cur.Name; var dir = AskDir(this, "Chọn nơi lưu, app tạo thư mục " + b + " ở đó"); if (dir == null) return; await Guard(async () => { var l = await Task.Run(() => Store.All(b, "", () => false)); if (l.Count == 0) { Ui.Error("Kho này chưa có file nào."); return; } if (cur != null && cur.Name == b) Download(l, Path.Combine(dir, b)); }); }
  Task Patch(object body) { var b = cur.Name; return Work("Đang lưu...", () => Api.Call("PATCH", "/buckets/" + b, body)); }
  async void Publish() { bool to = !cur.Public; if (Ui.Ask(to ? "Công khai kho " + cur.Name + "?\n\nAi có địa chỉ file cũng xem và tải được mọi file trong kho, không cần đăng nhập." : "Tắt công khai kho " + cur.Name + "?\n\nĐịa chỉ công khai đã gửi đi sẽ không mở được nữa. Link chia sẻ vẫn dùng được.")) await Patch(new Dictionary<string, object> { { "public", to } }); }
  async void Keep() { bool to = !cur.Keeps; if (Ui.Ask(to ? "Giữ bản cũ trong kho " + cur.Name + "?\n\nFile bị sửa hoặc xoá sẽ lấy lại được. Bản cũ cũng tính vào dung lượng." : "Ngừng giữ bản cũ trong kho " + cur.Name + "?\n\nTừ giờ file bị sửa hoặc xoá sẽ không lấy lại được. Các bản cũ đã lưu vẫn còn.")) await Patch(new { versioning = to }); }
  async void Expire() { using (var f = new ExpireForm(cur)) if (f.ShowDialog(this) == DialogResult.OK) await Patch(new { expireDays = f.Days, noncurrentDays = f.Old }); }

  /* ---- Chép, cắt, dán trong kho ---- */
  const string Mark = "FixNhanh.Kho"; List<Entry> clip; string clipFrom; bool clipCut;
  void Hold(bool cut) {
    var l = Picked(); if (l.Count == 0 || cur == null) return; clip = l; clipFrom = cur.Name; clipCut = cut;
    if (Ui.Test == null) try { var d = new DataObject(); d.SetData(Mark, "1"); d.SetText(string.Join("\r\n", l.Select(x => Store.Last(x.Key)))); Clipboard.SetDataObject(d, true); } catch (System.Runtime.InteropServices.ExternalException) { clip = null; Ui.Error("App khác đang giữ bộ nhớ tạm. Hãy thử lại."); return; }
    foot.Text = (cut ? "Đã cắt " : "Đã chép ") + Many(l) + ". Mở nơi cần dán rồi bấm Ctrl+V.";
  }
  bool OwnClip { get { if (clip == null) return false; if (Ui.Test != null) return true; try { return Clipboard.ContainsData(Mark); } catch (System.Runtime.InteropServices.ExternalException) { return false; } } }
  bool CanPaste { get { try { return OwnClip || Clipboard.ContainsFileDropList(); } catch (System.Runtime.InteropServices.ExternalException) { return false; } } }
  async void PasteOwn() { var l = clip; var from = clipFrom; bool cut = clipCut; var b = cur.Name; var to = prefix; if (cut) clip = null; await Work(cut ? "Đang chuyển..." : "Đang chép...", () => Shift(l, from, b, to, cut ? "move" : "copy")); }
  /** Chép hoặc chuyển trong kho. Xem hết tên trùng trước để không dừng giữa chừng. */
  static void Shift(List<Entry> l, string from, string bucket, string to, string mode) {
    var there = new HashSet<string>(Store.All(bucket, to, () => false).Select(x => x.Name + (x.Folder ? "/" : ""))); var hit = l.FirstOrDefault(x => there.Contains(Store.Last(x.Key) + (x.Folder ? "/" : "")));
    if (hit != null) throw new Exception("Nơi đến đã có " + Store.Last(hit.Key) + ". Hãy đổi tên trước khi " + (mode == "copy" ? "chép." : "chuyển."));
    foreach (var c in Chunks(l)) Api.Call("POST", "/buckets/" + from + "/transfer", new { mode = mode, keys = c.Select(x => x.Key).ToArray(), toBucket = bucket, to = to });
  }

  /* ---- File ---- */
  async void FromWeb() {
    string url, b = cur.Name, p = prefix; using (var f = new WebForm()) { if (f.ShowDialog(this) != DialogResult.OK) return; url = f.Value; }
    await Guard(async () => {
      var id = (string)(await Task.Run(() => Api.Call("POST", "/imports", new { bucket = b, prefix = p, url = url })))["id"]; foot.Text = "Máy chủ đang tải file từ đường dẫn. Bạn cứ làm việc khác.";
      for (int i = 0; i < 3600 && !IsDisposed && In; i++) {
        await Task.Delay(1000); var j = (await Task.Run(() => Api.List("/imports"))).Cast<Dictionary<string, object>>().FirstOrDefault(x => (string)x["id"] == id); if (j == null) return; var s = (string)j["status"];
        if (s == "error") throw new Exception("Không nhập được " + j["name"] + ". " + j["error"]); if (s == "done") { dirty = true; return; }
      }
    });
  }
  async void Facts() { var b = cur.Name; var e = Picked()[0]; Dictionary<string, object> d = null; if (await Guard(async () => { d = await Task.Run(() => Api.Call("GET", "/buckets/" + b + "/info?key=" + Store.Esc(e.Key))); })) using (var f = new FileInfoForm(b, e, d)) f.ShowDialog(this); }

  /* ---- Xem trước ---- */
  Panel peek; PictureBox pic; TextBox words; Label about; readonly System.Windows.Forms.Timer look = new System.Windows.Forms.Timer { Interval = 250 }; int lookId; string shownKey;
  static readonly HashSet<string> Pics = new HashSet<string>(".jpg .jpeg .png .gif .bmp".Split(' ')), Words = new HashSet<string>(".txt .md .csv .json .log .xml .html .css .js .ini .yml .yaml .sql .py .sh .conf .srt".Split(' '));
  Control Peeker() {
    peek = new Panel { Dock = DockStyle.Right, Width = Ui.Px(250), BackColor = Soft, Padding = new Padding(Ui.Px(16)), Visible = false, Name = "peek" }; peek.Paint += (s, e) => { using (var p = new Pen(Skin.Line)) e.Graphics.DrawLine(p, 0, 0, 0, peek.Height); if (plain && peek.Dock == DockStyle.Right) { int d = Ui.Px(52); var c = new Rectangle((peek.Width - d) / 2, peek.Height / 2 - d - Ui.Px(18), d, d); Skin.Fill(e.Graphics, c, 26, Skin.Tint); Skin.Glyph(e.Graphics, Skin.Eye, c, 22, Ui.Brand); } }; peek.Resize += (s, e) => { PeekLay(); peek.Invalidate(); }; pic = new PictureBox { Dock = DockStyle.Fill, SizeMode = PictureBoxSizeMode.Zoom, Visible = false }; words = new TextBox { Dock = DockStyle.Fill, Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, BorderStyle = BorderStyle.None, BackColor = Color.White, Visible = false, AccessibleName = "Xem trước chữ" };
    about = new Label { Dock = DockStyle.Bottom, Height = Ui.Px(96), ForeColor = Mute, Padding = new Padding(0, Ui.Px(8), 0, 0), AutoEllipsis = true, UseMnemonic = false }; peek.Controls.Add(pic); peek.Controls.Add(words); peek.Controls.Add(about); look.Tick += (s, e) => LookNow(); return peek;
  }
  /** Chưa chọn file thì lời nhắc nằm giữa khung, có file thì thông tin nằm dưới ảnh. */
  bool plain; void PeekLay() { if (peek.Dock != DockStyle.Right) { about.TextAlign = ContentAlignment.TopLeft; peek.Invalidate(); return; } about.TextAlign = plain ? ContentAlignment.TopCenter : ContentAlignment.TopLeft; about.Height = plain ? Math.Max(Ui.Px(40), peek.Height / 2 - Ui.Px(8)) : Ui.Px(96); peek.Invalidate(); }
  void PeekFit() {
    bool inTab = In && tab == "xem"; if (viewPage != null && inTab != (peek.Parent == viewPage)) { peek.Visible = false; if (inTab) { viewPage.Controls.Add(peek); peek.Dock = DockStyle.Fill; about.Dock = DockStyle.Left; about.Width = Ui.Px(230); } else { mainBox.Controls.Add(peek); mainBox.Controls.SetChildIndex(peek, 1); peek.Dock = DockStyle.Right; about.Dock = DockStyle.Bottom; } PeekLay(); shownKey = null; }
    if (inTab) { if (!peek.Visible) { peek.Visible = true; shownKey = null; } Look(); return; }
    bool on = Config.Now.Peek && In && peek.Parent.ClientSize.Width >= Ui.Px(590); int w = Math.Max(Ui.Px(200), Math.Min(Ui.Px(250), peek.Parent.ClientSize.Width * 3 / 10)); if (peek.Width != w) peek.Width = w; if (peek.Visible != on) { peek.Visible = on; shownKey = null; Look(); } }
  void Look() { if (peek == null || !peek.Visible) return; look.Stop(); look.Start(); }
  void PeekClear() { var old = pic.Image; pic.Image = null; if (old != null) old.Dispose(); pic.Visible = words.Visible = false; words.Text = ""; }
  async void LookNow() {
    look.Stop(); var l = Picked(); var e = l.Count == 1 ? l[0] : null; var key = e == null || cur == null ? "" : cur.Name + "/" + e.Key + "|" + e.At.Ticks + "|" + e.Size; if (key == shownKey) return; shownKey = key; int me = ++lookId; PeekClear(); plain = e == null; PeekLay();
    if (e == null) { about.Text = l.Count == 0 ? "Chọn một file để xem trước." : "Đã chọn " + l.Count.ToString("N0") + " mục."; return; }
    var head = Store.Last(e.Key) + "\n" + (e.Folder ? "Thư mục" : Kind(e).Value + "\n" + Big(e.Size) + ", " + e.At.ToLocalTime().ToString("HH:mm dd/MM/yyyy")); about.Text = head; if (e.Folder || e.Size == 0) return;
    var x = Path.GetExtension(Store.Safe(Store.Last(e.Key))).ToLowerInvariant(); bool img = Pics.Contains(x), txt = Words.Contains(x); if (!img && !txt) return; long max = img ? 25L << 20 : 1 << 20; if (e.Size > max) { about.Text = head + "\nFile lớn nên không xem trước."; return; }
    var b = cur.Name; about.Text = head + "\nĐang mở..."; Bitmap pict = null; string text = null, bad = "";
    try { await Task.Run(() => { var d = Grab(b, e.Key, max, () => me != lookId); if (img) pict = Shrink(d); else text = Plain(d); }); } catch (Exception) { bad = "\nKhông xem trước được file này."; }
    if (me != lookId || IsDisposed) { if (pict != null) pict.Dispose(); return; } about.Text = head + bad; if (pict != null) { pic.Image = pict; pic.Visible = true; } else if (text != null) { words.Text = text; words.Visible = true; }
  }
  static byte[] Grab(string b, string key, long max, Func<bool> quit) { using (var m = new MemoryStream()) { Jobs.Fetch(b, key, quit, q => { }, at => m.SetLength(at), (d, n) => m.Write(d, 0, n), n => { if (n > max) throw new Exception("File quá lớn."); }); return m.ToArray(); } }
  static Bitmap Shrink(byte[] d) {
    using (var m = new MemoryStream(d)) using (var i = Image.FromStream(m, false, false)) {
      if ((long)i.Width * i.Height > 80000000) throw new Exception("Ảnh quá lớn."); double k = Math.Min(1, 900.0 / Math.Max(i.Width, i.Height)); var r = new Bitmap(Math.Max(1, (int)(i.Width * k)), Math.Max(1, (int)(i.Height * k)));
      using (var g = Graphics.FromImage(r)) { g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic; g.DrawImage(i, 0, 0, r.Width, r.Height); }
      if (i.PropertyIdList.Contains(0x112)) { int o = BitConverter.ToUInt16(i.GetPropertyItem(0x112).Value, 0); r.RotateFlip(o == 3 ? RotateFlipType.Rotate180FlipNone : o == 6 ? RotateFlipType.Rotate90FlipNone : o == 8 ? RotateFlipType.Rotate270FlipNone : RotateFlipType.RotateNoneFlipNone); } return r; // ảnh điện thoại chụp dọc
    }
  }
  static string Plain(byte[] d) { using (var r = new StreamReader(new MemoryStream(d), Encoding.UTF8, true)) { var b = new char[20000]; int n = r.ReadBlock(b, 0, b.Length); return new string(b, 0, n).Replace("\0", " ").Replace("\r\n", "\n").Replace("\n", "\r\n") + (n == b.Length ? "\r\n..." : ""); } }

  /* ---- Mở để sửa: tải ra bản tạm, bấm lưu ở app khác thì gửi lên lại ---- */
  class Draft { public string Bucket, Key, File, Tag, Owner, Base, Seen, Sent; public int Calm; public bool Busy; public Job Job; }
  readonly List<Draft> drafts = new List<Draft>(); readonly System.Windows.Forms.Timer watch = new System.Windows.Forms.Timer { Interval = 1000 };
  static readonly HashSet<string> Runs = new HashSet<string>(".exe .com .scr .bat .cmd .ps1 .vbs .vbe .js .jse .wsf .wsh .msi .msp .hta .lnk .url .reg .jar .cpl .dll .pif .scf .inf .msc .application .appref-ms .gadget .iso .img .vhd .vhdx .chm .settingcontent-ms".Split(' '));
  static string Stamp(string p) { var f = new FileInfo(p); return f.Exists ? f.Length + "|" + f.LastWriteTimeUtc.Ticks : null; }
  static string TagOf(string b, string key) { try { return (string)Api.Call("GET", "/buckets/" + b + "/info?key=" + Store.Esc(key))["etag"]; } catch (ApiError e) { if (e.Status == 404) return null; throw; } }
  async void Edit() {
    var e = Picked()[0]; var b = cur.Name; var name = Store.Safe(Store.Last(e.Key)); if (Runs.Contains(Path.GetExtension(name).ToLowerInvariant())) { Ui.Error("File này có thể tự chạy nên app không mở thẳng. Hãy tải về nếu bạn tin nguồn gửi."); return; } if (e.Size > 500L << 20) { Ui.Error("File trên 500 MB. Hãy tải về, sửa xong rồi tải lên."); return; }
    foot.Text = "Đang mở " + name + "..."; var who = last; string open = null;
    await Guard(async () => {
      var old = drafts.FirstOrDefault(d => d.Bucket == b && d.Key == e.Key && d.Owner == who && File.Exists(d.File)); var tag = await Task.Run(() => TagOf(b, e.Key)); if (tag == null) throw new Exception("File không còn trong kho.");
      if (old != null && (old.Tag == tag || old.Busy || old.Job != null || Stamp(old.File) != old.Base)) { open = old.File; return; }
      var dir = Path.Combine(Path.GetTempPath(), App.Id, Guid.NewGuid().ToString("N")); var f = Path.Combine(dir, name);
      await Task.Run(() => { Directory.CreateDirectory(dir); using (var o = new FileStream(f, FileMode.CreateNew, FileAccess.Write)) Jobs.Fetch(b, e.Key, () => IsDisposed, q => { }, at => { o.SetLength(at); o.Position = at; }, (d, n) => o.Write(d, 0, n), n => { }); Native.MarkWeb(f); if (TagOf(b, e.Key) != tag) throw new Exception("File vừa được sửa ở nơi khác. Hãy mở lại."); });
      if (old != null) drafts.Remove(old); drafts.Add(new Draft { Bucket = b, Key = e.Key, File = f, Tag = tag, Owner = who, Base = Stamp(f) }); open = f; watch.Start();
    });
    if (open != null) { Launch(open); foot.Text = "Sửa xong cứ bấm lưu, file tự lên kho. Đừng đóng FixNhanh Kho trong lúc sửa."; } else Buttons();
  }
  void Watch() {
    if (!In || Jobs.Locked || last != S3.Who) return; // đang chuyển tài khoản thì chưa gửi gì
    foreach (var d in drafts.ToList()) {
      if (d.Owner != last || d.Busy) continue; var now = Stamp(d.File); if (now == null) continue; // nhiều app lưu bằng cách xoá rồi ghi lại
      if (d.Job != null) { if (d.Job.S == St.Wait || d.Job.S == St.Run) continue; if (d.Job.S == St.Done || d.Job.Landed) { Settled(d); continue; } if (now == d.Sent) continue; d.Job = null; }
      if (now == d.Base) { d.Calm = 0; continue; } if (now != d.Seen) { d.Seen = now; d.Calm = 0; continue; } if (++d.Calm < 2) continue; // đợi ghi xong hẳn
      try { using (new FileStream(d.File, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) { } } catch (IOException) { continue; } catch (UnauthorizedAccessException) { continue; } Push(d, now);
    }
  }
  /** Bản của mình đã tới kho, kể cả khi file vừa được lưu tiếp nên lượt gửi bị tính là hỏng: nhớ lại dấu của nó, khỏi tưởng người khác sửa. */
  async void Settled(Draft d) { d.Busy = true; try { var t = await Task.Run(() => TagOf(d.Bucket, d.Key)); d.Tag = t; d.Base = d.Sent; if (d.Job.S == St.Fail) { d.Job.S = St.Stop; d.Job.Error = null; } d.Job = null; d.Calm = 0; dirty = true; shownKey = null; } catch (ApiError) { } finally { d.Busy = false; } }
  async void Push(Draft d, string now) {
    d.Busy = true;
    try {
      var tag = await Task.Run(() => TagOf(d.Bucket, d.Key));
      if (tag != null && tag != d.Tag && !Ui.Ask(Store.Last(d.Key) + " trên kho vừa bị người khác hoặc máy khác sửa.\n\nThay bằng bản của bạn? Chọn No (Không) thì bản của bạn được lưu thành file riêng.")) {
        var dir = d.Key.Substring(0, d.Key.LastIndexOf('/') + 1); var n = Store.Last(d.Key); var x = Path.GetExtension(n); var mine = n.Substring(0, n.Length - x.Length) + " (bản của tôi)" + x; var there = await Task.Run(() => new HashSet<string>(Store.All(d.Bucket, dir, () => false).Select(i => i.Name))); d.Key = dir + (there.Contains(mine) ? Store.Another(mine, there.Contains) : mine);
      }
      d.Sent = now; d.Job = new Job { Up = true, Bucket = d.Bucket, Key = d.Key, Local = d.File, Size = new FileInfo(d.File).Length, Temp = true }; Jobs.Add(new[] { d.Job });
    } catch (ApiError e) { d.Calm = -10; if (e.Status == 401) { var t = Guard(() => { throw e; }); } } catch (IOException) { d.Calm = 0; } finally { d.Busy = false; }
  }
  /** Xoá bản tạm đã gửi xong; bản chưa gửi được thì để lại trên máy. */
  void DropDrafts() { foreach (var d in drafts) if (d.Job == null && Stamp(d.File) == d.Base) try { Directory.Delete(Path.GetDirectoryName(d.File), true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
}
}
