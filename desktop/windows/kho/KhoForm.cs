using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Cửa sổ chính: kho bên trái, file bên phải, tiến độ gửi và tải ở dưới. */
partial class KhoForm : Form {
  static readonly Color Soft = Color.FromArgb(244, 247, 253), Ink = Color.FromArgb(28, 42, 72), Mute = Color.FromArgb(82, 96, 126), Red = Color.FromArgb(178, 34, 52);
  readonly ListView stores, files, work; readonly FlowLayoutPanel crumbs, tools; readonly TextBox find; readonly Label who, room, foot, sum; readonly EmptyView empty; readonly Meter disk, total; readonly Panel bottom, right, left, door; readonly Button up, down, folder, link, name, del; readonly ImageList icons = new ImageList { ColorDepth = ColorDepth.Depth32Bit, ImageSize = new Size(Ui.Px(26), Ui.Px(30)) };
  readonly Dictionary<string, KeyValuePair<int, string>> kinds = new Dictionary<string, KeyValuePair<int, string>>(); readonly System.Windows.Forms.Timer tick = new System.Windows.Forms.Timer { Interval = 300 }; readonly ToolTip tip = new ToolTip();
  List<Bucket> buckets = new List<Bucket>(); List<Entry> rows = new List<Entry>(); List<Job> jobs = new List<Job>(); string prefix = "", search; Bucket cur; int round, sort, seen = -1, hot = -1; bool desc, asking, loading; volatile bool dirty; DateTime fresh = DateTime.MinValue, clock = DateTime.UtcNow; long moved; double speed; DragOut drag; List<Entry> dragged; Action planQuit;
  public static Func<int, bool, int> Clash = (n, isUp) => { using (var f = new ClashForm(n, isUp)) { f.ShowDialog(); return f.How; } };
  public string Prefix { get { return prefix; } } public List<Entry> Rows { get { return rows; } } public bool Loading { get { return loading; } } public string Status { get { return foot.Text; } }

  static KhoForm() { Dlg.NewButton = () => new Pill(); Dlg.Wrap = t => new Field(t); Dlg.Dress = Skin.Dress; ToolStripManager.Renderer = new MenuLook(); }
  static Button Icon1(Button b, string i) { var p = b as Pill; if (p != null) p.Icon = i; return b; }
  public KhoForm() {
    Text = App.Name; Icon = Ui.AppIcon; Font = new Font("Segoe UI", 9.75f); BackColor = Color.White; ForeColor = Ink; AutoScaleMode = AutoScaleMode.None; KeyPreview = true; StartPosition = FormStartPosition.CenterScreen;
    var a = Screen.PrimaryScreen.WorkingArea; MinimumSize = new Size(Math.Min(a.Width, Ui.Px(760)), Math.Min(a.Height, Ui.Px(520))); Size = new Size(Math.Min(a.Width, Ui.Px(1080)), Math.Min(a.Height, Ui.Px(680)));
    string t; icons.Images.Add(Skin.Tall(Native.FileIcon("thu-muc", true, out t), icons.ImageSize));

    // Bên trái
    left = new Panel { Dock = DockStyle.Left, Width = Ui.Px(260), BackColor = Soft, Padding = new Padding(0, 0, 1, 0) }; left.Paint += (s, e) => { using (var p = new Pen(Skin.Line)) e.Graphics.DrawLine(p, left.Width - 1, 0, left.Width - 1, left.Height); }; left.Resize += (s, e) => left.Invalidate();
    stores = List(false); stores.BackColor = Soft; stores.SmallImageList = new ImageList { ImageSize = new Size(1, Ui.Px(36)) }; stores.OwnerDraw = true; stores.HandleCreated += (s, e) => Native.SetWindowTheme(stores.Handle, null, null); stores.DrawItem += (s, e) => { }; stores.DrawSubItem += StoreRow; int over = -1; stores.MouseMove += (s, e) => { var h = stores.GetItemAt(e.X, e.Y); int i = h == null ? -1 : h.Index; if (i != over) { over = i; storeHot = i; stores.Invalidate(); } }; stores.MouseLeave += (s, e) => { over = storeHot = -1; stores.Invalidate(); }; stores.HeaderStyle = ColumnHeaderStyle.None; stores.MultiSelect = false; stores.Columns.Add("", Ui.Px(210)); stores.AccessibleName = "Các kho"; stores.SelectedIndexChanged += (s, e) => { if (stores.SelectedItems.Count > 0) { var b = (Bucket)stores.SelectedItems[0].Tag; if (cur == null || cur.Name != b.Name) Go(b, ""); } };
    stores.Resize += (s, e) => Once(stores, () => stores.Columns[0].Width = Math.Max(40, stores.ClientSize.Width - 2));
    var head = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, ColumnCount = 2, Padding = new Padding(Ui.Px(16), Ui.Px(12), Ui.Px(10), Ui.Px(8)) }; head.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); head.ColumnStyles.Add(new ColumnStyle());
    head.Controls.Add(new Label { Text = "Kho của tôi", AutoSize = true, Anchor = AnchorStyles.Left, Font = new Font(Font.FontFamily, 11.5f, FontStyle.Bold), ForeColor = Ui.Brand }); head.Controls.Add(Icon1(Dlg.Btn("Tạo kho", NewStore), Skin.Plus));
    var me = new TableLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true, ColumnCount = 2, Padding = new Padding(Ui.Px(16), Ui.Px(12), Ui.Px(10), Ui.Px(12)) }; me.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); me.ColumnStyles.Add(new ColumnStyle()); me.Paint += (s, e) => { using (var p = new Pen(Skin.Line)) e.Graphics.DrawLine(p, Ui.Px(16), 0, me.Width - Ui.Px(16), 0); };
    room = new Label { AutoSize = true, ForeColor = Mute, Margin = new Padding(0, 0, 0, Ui.Px(6)) }; disk = new Meter { Anchor = AnchorStyles.Left | AnchorStyles.Right, Warn = true, Margin = new Padding(Ui.Px(3), 0, Ui.Px(6), Ui.Px(10)), AccessibleName = "Dung lượng đã dùng" }; who = new Label { AutoEllipsis = true, Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft, UseMnemonic = false, Margin = Padding.Empty };
    var more = Dlg.Btn(Skin.Icons ? "" : "Tuỳ chọn", null); Icon1(more, Skin.Gear); more.AccessibleName = "Tuỳ chọn"; tip.SetToolTip(more, "Tuỳ chọn"); if (Skin.Icons) { more.AutoSize = false; more.Padding = Padding.Empty; more.Size = new Size(Ui.Px(32), Ui.Px(32)); } more.Margin = new Padding(Ui.Px(6), 0, 0, 0); var mm = new ContextMenuStrip { ShowImageMargin = false, Font = new Font("Segoe UI", 9.5f) }; mm.Items.Add("Đổi nơi lưu file tải về...", null, (s, e) => PickHome()); mm.Items.Add("Mở nơi lưu file tải về", null, (s, e) => { Directory.CreateDirectory(Config.Now.Folder); Ui.Open(Config.Now.Folder); }); mm.Items.Add("Mở trang web", null, (s, e) => Ui.Open(Here())); mm.Items.Add(new ToolStripSeparator()); var log = mm.Items.Add("", null, (s, e) => Account()); mm.Opening += (s, e) => log.Text = In ? "Đăng xuất" : "Đăng nhập"; mm.Items[0].AccessibleName = "Đổi nơi lưu"; Gear = mm; more.Click += (s, e) => { Seats(mm); mm.Show(more, 0, -mm.PreferredSize.Height); };
    foreach (var c in new Control[] { room, disk, who, more }) me.Controls.Add(c); me.SetColumnSpan(room, 2); me.SetColumnSpan(disk, 2); left.Controls.Add(stores); left.Controls.Add(Pins()); left.Controls.Add(head); left.Controls.Add(me);

    // Thanh trên
    var top = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, ColumnCount = 3, Padding = new Padding(Ui.Px(16), Ui.Px(12), Ui.Px(16), Ui.Px(8)) }; top.ColumnStyles.Add(new ColumnStyle()); top.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); top.ColumnStyles.Add(new ColumnStyle());
    crumbs = new FlowLayoutPanel { AutoSize = true, Anchor = AnchorStyles.Left | AnchorStyles.Right, Margin = new Padding(0, Ui.Px(2), 0, 0) };
    find = new TextBox { AccessibleName = "Tìm trong thư mục này" }; var seek = new Field(find, Skin.Search) { Size = new Size(Ui.Px(240), Ui.Px(34)), Margin = new Padding(Ui.Px(8), 0, 0, 0) }; find.HandleCreated += (s, e) => SendCue(find, "Tìm trong thư mục này"); find.KeyDown += (s, e) => { if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; Find(find.Text); } else if (e.KeyCode == Keys.Escape) { e.SuppressKeyPress = true; if (find.Text != "" || search != null) { find.Text = ""; Find(""); } files.Focus(); } }; find.TextChanged += (s, e) => { if (find.Text == "" && search != null) Find(""); };
    top.Controls.Add(Nav()); top.Controls.Add(crumbs); top.Controls.Add(seek);
    tools = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, Ui.Px(10), 0, 0) }; top.Controls.Add(tools); top.SetColumnSpan(tools, 3);
    up = Dlg.Btn("Tải lên", null, true); var um = new ContextMenuStrip { ShowImageMargin = false, Font = new Font("Segoe UI", 9.5f) }; um.Items.Add("Chọn file...", null, (s, e) => PickFiles()); um.Items.Add("Chọn thư mục...", null, (s, e) => PickFolder()); up.Click += (s, e) => um.Show(up, 0, up.Height);
    down = Dlg.Btn("Tải về", () => Download(Picked(), Config.Now.Folder)); folder = Dlg.Btn("Thư mục mới", NewFolder); link = Dlg.Btn("Lấy link", Share); name = Dlg.Btn("Đổi tên", Rename); del = Dlg.Btn("Xoá", Delete); var re = Dlg.Btn("Làm mới", Reload); gridBtn = Dlg.Btn("Lưới", ToggleGrid);
    foreach (var b in new[] { up, down, folder, link, name, del, re, gridBtn }) { b.Margin = new Padding(0, 0, Ui.Px(6), Ui.Px(4)); b.Padding = new Padding(Ui.Px(8), Ui.Px(4), Ui.Px(8), Ui.Px(4)); tip.SetToolTip(b, b.Text); tools.Controls.Add(b); } Icon1(up, Skin.Up); Icon1(down, Skin.Down); Icon1(folder, Skin.Folder); Icon1(link, Skin.Link); Icon1(name, Skin.Name); Icon1(del, Skin.Bin); Icon1(re, Skin.Again); ((Pill)re).Small = true; Icon1(gridBtn, Skin.Tiles); ((Pill)gridBtn).Small = true;
    // Hẹp thì các nút phụ chỉ còn biểu tượng, để thanh nút luôn gọn một hàng
    var extra = new[] { link, name, del, folder, down }.Cast<Pill>().ToArray();
    Action snug = () => { int left1 = top.ClientSize.Width - top.Padding.Horizontal - tools.Controls.Cast<Pill>().Sum(b => b.WidthIf(!extra.Contains(b) && b.Small) + b.Margin.Horizontal); bool one = left1 < 0, two = left1 + extra.Take(3).Sum(b => b.WidthIf(false) - b.WidthIf(true)) < 0; for (int i = 0; i < 5; i++) extra[i].Small = i < 3 ? one : two; }; top.Resize += (s, e) => snug();

    // Danh sách file
    files = List(true); files.Name = "files"; files.AccessibleName = "File trong thư mục"; files.AllowColumnReorder = false; files.Columns.Add("Tên", Ui.Px(380)); files.Columns.Add("Kích thước", Ui.Px(100), HorizontalAlignment.Right); files.Columns.Add("Sửa lúc", Ui.Px(140)); files.Columns.Add("Loại", Ui.Px(170));
    files.RetrieveVirtualItem += (s, e) => { var r = e.ItemIndex < rows.Count ? rows[e.ItemIndex] : new Entry { Name = "", Key = "" }; var k = Kind(r); e.Item = new ListViewItem(new[] { r.Name, r.Folder ? "" : Big(r.Size), r.Folder || r.At.Year < 1980 ? "" : r.At.ToLocalTime().ToString("HH:mm dd/MM/yyyy"), k.Value }, k.Key); };
    files.SearchForVirtualItem += (s, e) => { if (!e.IsTextSearch) { e.Index = Near(e.Direction); return; } for (int i = 0; i < rows.Count; i++) { int at = (e.StartIndex + i) % rows.Count; if (rows[at].Name.StartsWith(e.Text ?? "", StringComparison.CurrentCultureIgnoreCase)) { e.Index = at; return; } } };
    files.SelectedIndexChanged += (s, e) => Buttons(); files.VirtualItemsSelectionRangeChanged += (s, e) => Buttons(); files.ItemActivate += (s, e) => Open(); files.ColumnClick += (s, e) => { if (sort == e.Column) desc = !desc; else { sort = e.Column; desc = false; } Arrange(rows); };
    Action fit = () => { int w = files.ClientSize.Width; bool wide = w > Ui.Px(620); files.Columns[3].Width = wide ? Ui.Px(170) : 0; files.Columns[0].Width = Math.Max(Ui.Px(110), w - Ui.Px(wide ? 412 : 242)); if (files.IsHandleCreated && files.Columns.Cast<ColumnHeader>().Sum(c => c.Width) <= files.ClientSize.Width) Native.ShowScrollBar(files.Handle, 0, false); }; fitCols = fit;
    files.Resize += (s, e) => Once(files, () => { fit(); if (IsHandleCreated) BeginInvoke((Action)(() => Once(files, fit))); }); // danh sách ảo hay để sót thanh cuộn ngang sau khi cột đã vừa
    files.ItemDrag += (s, e) => { if (e.Button == MouseButtons.Left) DragStart(); };
    foreach (var c in new Control[] { files, stores, pins }) { c.AllowDrop = true; c.DragEnter += Over; c.DragOver += Over; c.DragLeave += (s, e) => Glow(null, -1); c.DragDrop += Drop; }
    var cm = new ContextMenuStrip { ShowImageMargin = false, Font = new Font("Segoe UI", 9.5f) }; var open = cm.Items.Add("Mở", null, (s, e) => Open()); var o1 = cm.Items.Add("Mở để sửa", null, (s, e) => { if (OneFile) Edit(); }); var d1 = cm.Items.Add("Tải về", null, (s, e) => Download(Picked(), Config.Now.Folder)); var d2 = cm.Items.Add("Tải về nơi khác...", null, (s, e) => DownloadTo()); cm.Items.Add(new ToolStripSeparator()); var k1 = (ToolStripMenuItem)cm.Items.Add("Chép", null, (s, e) => Hold(false)); k1.ShortcutKeyDisplayString = "Ctrl+C"; var k2 = (ToolStripMenuItem)cm.Items.Add("Cắt", null, (s, e) => Hold(true)); k2.ShortcutKeyDisplayString = "Ctrl+X"; var n2 = (ToolStripMenuItem)cm.Items.Add("Dán", null, (s, e) => Paste()); n2.ShortcutKeyDisplayString = "Ctrl+V"; cm.Items.Add(new ToolStripSeparator()); var c1 = cm.Items.Add("Lấy link...", null, (s, e) => Share()); var c2 = (ToolStripMenuItem)cm.Items.Add("Đổi tên...", null, (s, e) => Rename()); c2.ShortcutKeyDisplayString = "F2"; var c3 = (ToolStripMenuItem)cm.Items.Add("Xoá...", null, (s, e) => Delete()); c3.ShortcutKeyDisplayString = "Delete"; cm.Items.Add(new ToolStripSeparator()); var n1 = cm.Items.Add("Thư mục mới...", null, (s, e) => NewFolder()); var i1 = (ToolStripMenuItem)cm.Items.Add("Thông tin file...", null, (s, e) => { if (OneFile) Facts(); }); i1.ShortcutKeyDisplayString = "Alt+Enter"; var p1 = cm.Items.Add("", null, (s, e) => TogglePin());
    cm.Opening += (s, e) => { int n = files.SelectedIndices.Count; open.Enabled = c1.Enabled = n == 1; c2.Enabled = name.Enabled; p1.Enabled = PinKey != null; p1.Text = PinKey != null && IsPin(cur.Name, PinKey) ? "Bỏ ghim" : "Ghim vào cột trái"; d1.Enabled = d2.Enabled = c3.Enabled = n > 0; n1.Enabled = cur != null && search == null; n2.Enabled = n1.Enabled && CanPaste; o1.Enabled = i1.Enabled = OneFile; k1.Enabled = k2.Enabled = n > 0; }; files.ContextMenuStrip = cm;
    empty = new EmptyView { Name = "empty", Visible = false, AllowDrop = true, ContextMenuStrip = cm }; empty.DragEnter += Over; empty.DragOver += Over; empty.DragLeave += (s, e) => Glow(null, -1); empty.DragDrop += Drop; empty.MouseDown += (s, e) => files.Focus();
    // Khung trống chiếm hết chỗ, danh sách co lại chứ không ẩn để phím tắt như Ctrl+V vẫn dùng được
    var host = new Panel { Dock = DockStyle.Fill, Padding = new Padding(Ui.Px(8), 0, 0, 0) }; empty.Dock = DockStyle.Top; host.Controls.Add(files); host.Controls.Add(empty); Action lay = () => { if (empty.Height != host.ClientSize.Height) empty.Height = host.ClientSize.Height; }; host.Resize += (s, e) => lay(); lay(); GridInit();
    foot = new Label { Dock = DockStyle.Bottom, Height = Ui.Px(32), TextAlign = ContentAlignment.MiddleLeft, Padding = new Padding(Ui.Px(16), 0, 0, 0), ForeColor = Mute, AutoEllipsis = true };

    // Tiến độ
    bottom = new Panel { Dock = DockStyle.Bottom, Height = Ui.Px(200) }; work = List(true); work.AccessibleName = "Đang gửi và tải"; work.Columns.Add("File", Ui.Px(300)); work.Columns.Add("Từ đâu tới đâu", Ui.Px(260)); work.Columns.Add("Tình trạng", Ui.Px(230));
    work.RetrieveVirtualItem += (s, e) => { var j = e.ItemIndex < shownJobs.Count ? shownJobs[e.ItemIndex] : new Job { Local = "", Key = "", Bucket = "" }; e.Item = new ListViewItem(new[] { j.Name, j.Up ? "Lên " + j.Bucket + "/" + j.Key.Substring(0, j.Key.LastIndexOf('/') + 1).TrimEnd('/') : "Về " + Path.GetDirectoryName(j.Local), State(j) }) { ForeColor = j.S == St.Fail ? Red : Ink, ToolTipText = j.Error ?? "" }; };
    work.Resize += (s, e) => Once(work, () => { WorkFit(); if (IsHandleCreated) BeginInvoke((Action)(() => Once(work, WorkFit))); }); work.ItemActivate += (s, e) => { foreach (int i in work.SelectedIndices) { if (i >= shownJobs.Count) break; var j = shownJobs[i]; if (j.Error != null) Ui.Error(j.Name + "\n\n" + j.Error); else if (!j.Up && j.S == St.Done && File.Exists(j.Local)) System.Diagnostics.Process.Start("explorer.exe", "/select,\"" + j.Local + "\""); break; } };
    var wm = new ContextMenuStrip { ShowImageMargin = false, Font = new Font("Segoe UI", 9.5f) }; wm.Items.Add("Dừng", null, (s, e) => Jobs.Halt(PickedJobs())); wm.Items.Add("Chạy lại", null, (s, e) => Jobs.Retry(PickedJobs())); wm.Items.Add("Tốc độ và số file cùng lúc...", null, (s, e) => SpeedBox()); wm.Items.Add("Huỷ và bỏ khỏi danh sách", null, (s, e) => { Jobs.Cancel(PickedJobs()); Draw(); }); work.ContextMenuStrip = wm;
    var wb = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, ColumnCount = 2, Padding = new Padding(Ui.Px(12), Ui.Px(6), Ui.Px(16), Ui.Px(4)), BackColor = Soft }; wb.ColumnStyles.Add(new ColumnStyle()); wb.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); sum = new Label { AutoSize = true, Anchor = AnchorStyles.Left }; total = new Meter { Anchor = AnchorStyles.Left | AnchorStyles.Right, Margin = new Padding(Ui.Px(12), 0, 0, 0), AccessibleName = "Tiến độ chung" };
    wb.Controls.Add(sum); wb.Controls.Add(total);

    var main = new Panel { Dock = DockStyle.Fill }; main.Controls.Add(host); main.Controls.Add(Peeker()); main.Resize += (s, e) => PeekFit(); main.Controls.Add(top); main.Controls.Add(foot); var split = new Splitter { Dock = DockStyle.Bottom, Height = Ui.Px(5), BackColor = Color.FromArgb(222, 230, 245), MinSize = Ui.Px(110), MinExtra = Ui.Px(200), Visible = false };
    right = new Panel { Dock = DockStyle.Fill }; right.Controls.Add(main); right.Controls.Add(split); right.Controls.Add(bottom); Controls.Add(right); Controls.Add(left); Menus(); TabsInit(work, wb, main, split); watch.Tick += (s, e) => Watch();
    // Chưa đăng nhập: chỉ hiện lời mời và nút đăng nhập, không bày các nút chưa dùng được
    door = new Panel { Dock = DockStyle.Fill, BackColor = Soft, Visible = false, Name = "door" }; var mid = new TableLayoutPanel { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, ColumnCount = 1 }; var enter = Dlg.Btn("Đăng nhập", () => Login(null), true); enter.Name = "enter"; enter.Font = new Font(Font.FontFamily, 12f, FontStyle.Bold); enter.Padding = new Padding(Ui.Px(28), Ui.Px(8), Ui.Px(28), Ui.Px(8)); enter.Anchor = AnchorStyles.None; enter.Margin = new Padding(0, Ui.Px(20), 0, Ui.Px(16));
    var web = new LinkLabel { Text = "Chưa có tài khoản? Mở trang web", AutoSize = true, Anchor = AnchorStyles.None, LinkColor = Ui.Brand }; web.LinkClicked += (s, e) => Ui.Open(Config.Now.Server);
    mid.Controls.Add(new Logo(64) { Margin = new Padding(0, 0, 0, Ui.Px(14)) }); mid.Controls.Add(new Label { Text = "FixNhanh Kho", AutoSize = true, Anchor = AnchorStyles.None, Font = new Font(Font.FontFamily, 20f, FontStyle.Bold), ForeColor = Ui.Brand }); mid.Controls.Add(new Label { Text = "Đăng nhập để xem, tải lên và tải về file trong kho của bạn.", AutoSize = true, MaximumSize = new Size(Ui.Px(380), 0), TextAlign = ContentAlignment.MiddleCenter, Anchor = AnchorStyles.None, ForeColor = Mute, Margin = new Padding(0, Ui.Px(8), 0, 0) }); var byS3 = new LinkLabel { Text = "Dùng khoá S3 (Access key)", Name = "bys3", AutoSize = true, Anchor = AnchorStyles.None, LinkColor = Ui.Brand, Margin = new Padding(0, 0, 0, Ui.Px(10)) }; byS3.LinkClicked += (s, e) => Login(null, true); mid.Controls.Add(enter); mid.Controls.Add(byS3); mid.Controls.Add(web);
    door.Controls.Add(mid); Action centre = () => mid.Location = new Point(Math.Max(0, (door.ClientSize.Width - mid.Width) / 2), Math.Max(0, (door.ClientSize.Height - mid.Height) * 2 / 5)); door.Resize += (s, e) => centre(); mid.SizeChanged += (s, e) => centre(); Controls.Add(door); NewInit();
    int lastTall = 0; Resize += (s, e) => { if (WindowState != FormWindowState.Minimized && ClientSize.Height != lastTall) { lastTall = ClientSize.Height; BottomFit(); } };
    Jobs.Finished = j => { if (j.Up && j.S == St.Done) dirty = true; JobSeen(j); }; tick.Tick += (s, e) => Draw(); tick.Start(); Crumbs(); Buttons(); Me(null);
    Shown += (s, e) => { if (In) Begin(); else Login(null); };
  }
  [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, string l);
  static void SendCue(TextBox t, string s) { SendMessage(t.Handle, 0x1501, (IntPtr)1, s); }
  ListView List(bool many) {
    var l = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, HideSelection = false, BorderStyle = BorderStyle.None, ShowItemToolTips = true, SmallImageList = icons, VirtualMode = many, ForeColor = Ink };
    typeof(Control).GetProperty("DoubleBuffered", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(l, true, null); l.HandleCreated += (s, e) => Native.SetWindowTheme(l.Handle, "explorer", null); return l;
  }
  static Bitmap StoreIcon() { int n = Ui.Px(16); var b = new Bitmap(n, n); using (var g = Graphics.FromImage(b)) using (var p = new Pen(Ui.Brand, Math.Max(1.4f, n / 11f))) { g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias; float x = n * .16f, w = n * .68f, h = n * .24f, y1 = n * .14f, y2 = n * .62f; g.DrawEllipse(p, x, y1, w, h); g.DrawLine(p, x, y1 + h / 2, x, y2 + h / 2); g.DrawLine(p, x + w, y1 + h / 2, x + w, y2 + h / 2); g.DrawArc(p, x, y2, w, h, 0, 180); g.DrawArc(p, x, (y1 + y2) / 2, w, h, 0, 180); } return b; }
  int storeHot = -1;
  static readonly Bitmap storeIcon = StoreIcon();
  void StoreRow(object s, DrawListViewSubItemEventArgs e) {
    var g = e.Graphics; var r = e.Bounds; r.Width = stores.ClientSize.Width; using (var k = new SolidBrush(Soft)) g.FillRectangle(k, r); r = Rectangle.FromLTRB(Ui.Px(8), r.Top + 1, r.Right - Ui.Px(8), r.Bottom - 1); var b = e.Item.Tag as Bucket; bool on = b != null && cur != null && b.Name == cur.Name, drop = glow == stores && hot == e.ItemIndex;
    if (on || drop || storeHot == e.ItemIndex) Skin.Fill(g, r, 6, on || drop ? Skin.Pick : Color.FromArgb(232, 238, 250)); if (drop || (e.Item.Focused && stores.Focused)) Skin.Edge(g, r, 6, Ui.Brand);
    g.DrawImage(storeIcon, r.X + Ui.Px(10), r.Y + (r.Height - storeIcon.Height) / 2, storeIcon.Width, storeIcon.Height); int x = r.X + Ui.Px(34);
    TextRenderer.DrawText(g, e.Item.Text, on ? bold : Font, new Rectangle(x, r.Y, r.Right - x - Ui.Px(8), r.Height), on ? Ui.Brand : Ink, TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
  }
  readonly Font bold = new Font("Segoe UI Semibold", 9.75f);
  KeyValuePair<int, string> Kind(Entry e) {
    if (e.Folder) return new KeyValuePair<int, string>(0, "Thư mục"); var x = Path.GetExtension(Store.Safe(Store.Last(e.Key))).ToLowerInvariant(); KeyValuePair<int, string> k; if (kinds.TryGetValue(x, out k)) return k;
    string t; icons.Images.Add(Skin.Tall(Native.FileIcon("a" + x, false, out t), icons.ImageSize)); return kinds[x] = new KeyValuePair<int, string>(icons.Images.Count - 1, t);
  }
  static string Big(double n) { var u = new[] { "B", "KB", "MB", "GB", "TB" }; int i = 0; n = Math.Max(0, n); while (n >= 1024 && i < 4) { n /= 1024; i++; } return n.ToString(i == 0 ? "0" : "0.#") + " " + u[i]; }

  /* ---- Tài khoản ---- */
  static bool In { get { return Config.Now.Session != ""; } }
  string Here() { return Config.Now.Server + (cur == null ? "" : "/b/" + cur.Name + "?p=" + Uri.EscapeDataString(prefix)); }
  public string Lay1 { get { return left.Visible && right.Visible && menu.Visible && !door.Visible && menu.Left == 0 && menu.Width == ClientSize.Width && left.Top == menu.Bottom && right.Top == menu.Bottom && right.Left == left.Right && right.Right == ClientSize.Width ? "dung" : "menu " + menu.Bounds + " trai " + left.Bounds + " phai " + right.Bounds + " thu tu " + string.Join(",", Controls.Cast<Control>().Select(x => x == menu ? "menu" : x == left ? "trai" : x == right ? "phai" : x == door ? "cua" : "?")); } }
  void Door() { if (door.Visible == !In && right.Visible == In) return; SuspendLayout(); door.Visible = !In; right.Visible = left.Visible = menu.Visible = In;
    var order = new Control[] { right, left, door, menu }; for (int i = 0; i < order.Length; i++) Controls.SetChildIndex(order[i], i); // khung hiện lần đầu bị Windows đưa lên trên cùng, làm chúng đè lên nhau
    ResumeLayout(); PeekFit(); if (!In) door.Controls[0].Controls["enter"].Select(); }
  void Me(Dictionary<string, object> m) {
    Door();
    who.Text = !In ? "Chưa đăng nhập" : S3.On ? S3.Shown : Config.Now.Email; tip.SetToolTip(who, S3.On ? Config.Now.S3Url + "\nAccess key " + Config.Now.S3Key : Config.Now.Email); room.Visible = disk.Visible = m != null && !S3.On; if (m == null || S3.On) return;
    var u = (Dictionary<string, object>)m["usage"]; double used = Convert.ToDouble(u["bytes"]), all = Convert.ToDouble(((Dictionary<string, object>)m["plan"])["quota_bytes"]); room.Text = Big(used) + " trong " + Big(all); disk.Value = all <= 0 ? 0 : (int)Math.Max(0, Math.Min(1000, used * 1000 / all));
  }
  async void Login(string why, bool byKey = false) {
    if (asking) return; asking = true; bool add = In;
    try { using (var f = new KhoLoginForm(why ?? (add ? "Mở kho khác bằng khoá S3." : "Mở kho file của bạn trên máy này."), byKey, add ? (Func<Task<bool>>)Leave : null)) if (f.ShowDialog(this) != DialogResult.OK) { Hint(); return; } } finally { asking = false; }
    if (last != S3.Who) { if (last != null) { Jobs.Close(); await DriveStop(true); } Blank(); } Jobs.Unlock(); Begin();
  }
  string last;
  void Blank() { trail.Clear(); trailAt = -1; Steps(); ShowPins(new List<PinAt>()); round++; cur = null; prefix = ""; search = null; Diary.Clear(); buckets.Clear(); stores.Items.Clear(); Arrange(new List<Entry>()); Crumbs(); Me(null); Hint(); }
  internal async void Account() { if (!In) { Login(null); return; } if (await Leave()) { Config.Now.SetSession(null); Config.Now.Save(); Blank(); } }
  /** Dừng mọi việc của tài khoản đang dùng. Trả về false khi người dùng chọn ở lại. */
  async Task<bool> Leave() {
    if (Jobs.Busy && !Ui.Ask("Đang gửi hoặc tải file. Rời tài khoản này sẽ dừng tất cả. Vẫn tiếp tục?")) return false; if (Mounted && !await DriveStop(false)) return false;
    if (planQuit != null) planQuit(); Jobs.Halt(Jobs.Snapshot()); for (int i = 0; i < 40 && Jobs.Snapshot().Any(j => j.S == St.Run); i++) await Task.Delay(100); // để lượt gửi dở kịp trả chỗ
    try { await Task.Run(() => Api.Call("POST", "/logout")); } catch { } Jobs.Close(); return true;
  }
  async void Switch(Seat s) {
    if (asking || S3.Is(s)) return; var sk = Config.Unseal(s.Secret); if (sk == null) { Ui.Error("Windows không đọc lại được khoá này. Hãy thêm lại khoá."); Config.Now.S3Saved.Remove(s); Config.Now.Save(); return; }
    asking = true; UseWaitCursor = true; tools.Enabled = false; KeyValuePair<string, string> bad; try { bad = await S3.Enter(s.Url, s.Key, sk, s.Bucket, s.Region, true, In ? (Func<Task<bool>>)Leave : null); } finally { asking = false; UseWaitCursor = false; tools.Enabled = true; }
    if (bad.Key != null) { if (bad.Key != "") Ui.Error(bad.Key); return; } Blank(); Jobs.Unlock(); Begin();
  }
  /** Danh sách khoá đã lưu trong menu bánh răng. */
  void Seats(ContextMenuStrip m) {
    foreach (var i in m.Items.Cast<ToolStripItem>().Where(i => "khoa".Equals(i.Tag)).ToList()) { m.Items.Remove(i); i.Dispose(); } int at = 0; Action<ToolStripItem> put = i => { i.Tag = "khoa"; m.Items.Insert(at++, i); };
    foreach (var x in Config.Now.S3Saved) { var s = x; var i = new ToolStripMenuItem((S3.Is(s) ? "Đang mở " : "Chuyển sang ") + S3.Call(s).Replace("&", "&&")) { Enabled = !S3.Is(s) }; i.Click += (a, e) => Switch(s); put(i); }
    var add = new ToolStripMenuItem("Thêm khoá S3..."); add.Click += (a, e) => Login(null, true); put(add); put(new ToolStripSeparator());
  }
  public ContextMenuStrip Gear; public void Seats1() { Seats(Gear); }
  async void Begin() {
    last = S3.Who; Me(null); if (In && Jobs.Recall(last) > 0) { ShowTab("viec", false); Draw(); } await Guard(() => Task.Run(() => { Jobs.Leftover(); })); await Stores(); if (cur == null && buckets.Count > 0) { stores.Items[0].Selected = true; stores.Items[0].Focused = true; files.Focus(); } DriveBack();
  }
  async Task Stores() {
    await Guard(async () => {
      var who = last; var l = await Task.Run(() => Store.Buckets()); var m = await Task.Run(() => Api.Call("GET", "/me")); if (IsDisposed || who != last || !In) return; Me(m);
      bool same = l.Select(b => b.Name).SequenceEqual(buckets.Select(b => b.Name)); buckets = l; if (cur != null) { var n = l.FirstOrDefault(b => b.Name == cur.Name); if (n == null) { cur = null; prefix = ""; Arrange(new List<Entry>()); Crumbs(); } else cur = n; }
      if (!same) { stores.BeginUpdate(); stores.Items.Clear(); foreach (var b in l) stores.Items.Add(new ListViewItem(b.Name, 1) { Tag = b }); stores.EndUpdate(); } for (int i = 0; i < l.Count; i++) { var it = stores.Items[i]; it.Tag = l[i]; it.Text = l[i].Name + (l[i].Frozen ? " (khoá)" : "") + (l[i].Owner != null ? " (dùng chung)" : ""); it.ToolTipText = l[i].Name + (S3.On ? "" : "\n" + Big(l[i].Bytes)) + (l[i].Public ? ", công khai" : "") + (l[i].Frozen ? ", đang khoá" : "") + (l[i].Owner == null ? "" : "\nCủa " + l[i].Owner + (l[i].CanWrite ? "" : ", chỉ xem")) + (l[i].Tags.Length == 0 ? "" : "\nNhãn: " + string.Join(", ", l[i].Tags)); if (cur != null && cur.Name == l[i].Name && !it.Selected) it.Selected = true; } Hint(); Steps(); FactsSoon(); await LoadPins();
    });
  }
  /** Chạy một việc với máy chủ: báo lỗi dễ hiểu, hết phiên thì mời đăng nhập lại. */
  async Task<bool> Guard(Func<Task> work) {
    try { await work(); return true; } catch (Stopped) { return false; }
    catch (Exception e) { if (IsDisposed) return false; var a = e as ApiError; if (a != null && a.Status == 401) { if (In) { Config.Now.SetSession(null); Config.Now.Save(); BeginInvoke((Action)(() => Login("Phiên đăng nhập đã hết. Đăng nhập lại để tiếp tục."))); } } else Ui.Error(e.Message); return false; }
  }

  /* ---- Duyệt ---- */
  public void Go(Bucket b, string p) { Trail(b.Name, p); cur = b; prefix = p; search = null; if (find.Text != "") find.Text = ""; if (stores.SelectedItems.Count == 0 || stores.SelectedItems[0].Tag != b) foreach (ListViewItem i in stores.Items) if (((Bucket)i.Tag).Name == b.Name) i.Selected = true; Crumbs(); Fill(false); }
  public void GoTo(string bucket, string p) { Go(buckets.First(b => b.Name == bucket), p); }
  void Reload() { if (!In) { Login(null); return; } if (cur != null) Fill(true); var t = Stores(); }
  void Find(string s) { s = s.Trim(); if (cur == null) return; var was = search; search = s == "" ? null : s; if (search != null || was != null) Fill(false); }
  /** keep: giữ nguyên danh sách, chỗ đang xem và mục đang chọn cho tới khi có bản mới. */
  async void Fill(bool keep) {
    int mine = ++round; var b = cur.Name; var p = prefix; var q = search; loading = true; fresh = DateTime.UtcNow; dirty = false; var got = new List<Entry>(); bool part = false; var chosen = keep ? new HashSet<string>(Picked().Select(x => x.Key)) : null; if (!keep) { Arrange(got); foot.Text = q == null ? "Đang mở..." : "Đang tìm..."; empty.Visible = false; }
    bool ok = await Guard(() => Task.Run(() => { int shown = 0; part = Store.Level(b, p, q, () => mine != round, l => { lock (got) got.AddRange(l); if (!keep && got.Count - shown >= 500) { shown = got.Count; List<Entry> now; lock (got) now = got.ToList(); BeginInvoke((Action)(() => { if (mine == round) { Arrange(now); foot.Text = "Đang mở, đã có " + now.Count.ToString("N0") + " mục"; } })); } }); }));
    if (mine != round || IsDisposed) return; loading = false; if (!ok) { foot.Text = "Chưa đọc được thư mục này. Bấm Làm mới để thử lại."; return; }
    int top = keep && files.VirtualListSize > 0 && !Grid && files.TopItem != null ? files.TopItem.Index : 0; Arrange(got, chosen); if (keep && top > 0 && rows.Count > 0) try { files.TopItem = files.Items[Math.Min(top, rows.Count - 1)]; } catch { }
    note = part ? ". Có quá nhiều kết quả, hãy gõ cụ thể hơn" : ""; Buttons(); Hint(); Reached();
  }
  string note = "";
  void Arrange(List<Entry> l, HashSet<string> chosen = null) {
    if (chosen == null) chosen = new HashSet<string>(Picked().Select(x => x.Key)); int d = desc ? -1 : 1; var r = l.ToList();
    r.Sort((a, b) => { if (a.Folder != b.Folder) return a.Folder ? -1 : 1; int c = sort == 1 ? a.Size.CompareTo(b.Size) : sort == 2 ? a.At.CompareTo(b.At) : sort == 3 ? string.Compare(Kind(a).Value, Kind(b).Value, StringComparison.CurrentCulture) : 0; if (c == 0) c = Native.StrCmpLogicalW(a.Name, b.Name); if (c == 0) c = string.CompareOrdinal(a.Key, b.Key); return c * d; });
    Native.RowState(files, -1, 2, false); rows = r; files.VirtualListSize = rows.Count; if (chosen.Count > 0) for (int i = 0; i < rows.Count; i++) if (chosen.Contains(rows[i].Key)) Native.RowState(files, i, 2, true); files.Invalidate();
    for (int i = 0; i < 4; i++) files.Columns[i].Text = new[] { "Tên", "Kích thước", "Sửa lúc", "Loại" }[i] + (i == sort ? desc ? " ▼" : " ▲" : ""); Buttons();
  }
  void Crumbs() {
    crumbs.SuspendLayout(); foreach (Control c in crumbs.Controls.Cast<Control>().ToList()) c.Dispose(); crumbs.Controls.Clear();
    Action<string, string, bool> add = (t, p, end) => { var l = end ? new Label() : new LinkLabel { LinkBehavior = LinkBehavior.HoverUnderline, LinkColor = Ui.Brand, ActiveLinkColor = Ui.Brand } as Label; l.Text = t.Length > 40 ? t.Substring(0, 38) + "..." : t; l.AutoSize = true; l.UseMnemonic = false; l.Font = new Font(Font.FontFamily, 11f, end ? FontStyle.Bold : FontStyle.Regular); l.Margin = new Padding(0, Ui.Px(4), 0, Ui.Px(4)); l.Tag = p; if (!end) { l.Click += (s, e) => BeginInvoke((Action)(() => Go(cur, p))); l.AllowDrop = true; l.DragEnter += Over; l.DragOver += Over; l.DragLeave += (s, e) => Glow(null, -1); l.DragDrop += Drop; } crumbs.Controls.Add(l); };
    if (cur == null) add("Chưa chọn kho", "", true); else { var parts = prefix.TrimEnd('/').Split('/').Where(x => prefix != "").ToArray(); add(cur.Name, "", parts.Length == 0); for (int i = 0; i < parts.Length; i++) { crumbs.Controls.Add(new Label { Text = "/", AutoSize = true, ForeColor = Mute, Font = new Font(Font.FontFamily, 11f), Margin = new Padding(Ui.Px(2), Ui.Px(4), Ui.Px(2), 0) }); add(parts[i], string.Join("/", parts.Take(i + 1)) + "/", i == parts.Length - 1); } }
    stores.Invalidate(); pins.Invalidate(); crumbs.ResumeLayout(); Text = (cur == null ? "" : (prefix == "" ? cur.Name : Store.Last(prefix)) + " - ") + App.Name;
  }
  void Hint() {
    Door(); empty.Note = ""; empty.Icon = Skin.Box; bool zone = false; string t = null;
    if (!In) { } else if (buckets.Count == 0) { t = "Bạn chưa có kho nào"; empty.Note = "Bấm Tạo kho ở góc trên bên trái để bắt đầu."; empty.Icon = Skin.Plus; } else if (cur == null) { t = "Chọn một kho ở bên trái"; }
    else if (loading || rows.Count > 0) { } else if (search != null) { t = "Không tìm thấy file nào"; empty.Note = "Thử gõ ít chữ hơn, hoặc xoá ô tìm để xem lại thư mục."; empty.Icon = Skin.Search; }
    else { t = prefix == "" ? "Kho này đang trống" : "Thư mục trống"; empty.Note = CanPut ? "Kéo file hoặc thư mục từ máy vào đây để tải lên." : "Bạn chỉ xem được kho này."; empty.Icon = CanPut ? Skin.Up : Skin.Box; zone = CanPut; }
    empty.Text = t ?? ""; empty.Zone = zone; empty.Visible = t != null; if (cur == null) foot.Text = "";
  }
  void Buttons() {
    Look(); FactsSoon();
    int n = files.SelectedIndices.Count; bool on = cur != null; up.Enabled = folder.Enabled = on && search == null; down.Enabled = del.Enabled = on && n > 0; link.Enabled = on && n == 1; name.Enabled = on && (n == 1 || (n > 1 && search == null)); if (loading || !on) return;
    long s = 0; bool f = false; int k = 0; foreach (int i in files.SelectedIndices) { if (i >= rows.Count) continue; k++; s += rows[i].Size; f |= rows[i].Folder; } foot.Text = k > 0 ? "Đã chọn " + k.ToString("N0") + " mục" + (f ? "" : ", " + Big(s)) : rows.Count.ToString("N0") + " mục" + note;
  }
  List<Entry> Picked() { var l = new List<Entry>(); foreach (int i in files.SelectedIndices) if (i < rows.Count) l.Add(rows[i]); return l; }
  public void Pick(params string[] keys) { Native.RowState(files, -1, 2, false); for (int i = 0; i < rows.Count; i++) if (keys.Contains(rows[i].Key)) Native.RowState(files, i, 2, true); }
  List<Job> PickedJobs() { var l = new List<Job>(); foreach (int i in work.SelectedIndices) if (i < shownJobs.Count) l.Add(shownJobs[i]); return l; }
  void Up1() { if (cur != null && prefix != "") Go(cur, prefix.Substring(0, prefix.TrimEnd('/').LastIndexOf('/') + 1)); }
  async void Open() {
    var l = Picked(); if (l.Count != 1) return; if (l[0].Folder) { Go(cur, l[0].Key); return; } var b = cur.Name;
    await Guard(async () => { var u = (string)(await Task.Run(() => Api.Call("GET", "/buckets/" + b + "/url?inline=1&key=" + Store.Esc(l[0].Key))))["url"]; if (u.StartsWith("http://") || u.StartsWith("https://")) Ui.Open(u); });
  }
  protected override bool ProcessCmdKey(ref Message m, Keys k) {
    if (k == Keys.F5) { Reload(); return true; } if (k == (Keys.Alt | Keys.Enter)) { if (OneFile) Facts(); return true; } if (k == (Keys.Control | Keys.F)) { find.Focus(); find.SelectAll(); return true; } if (k == (Keys.Alt | Keys.Up)) { Up1(); return true; } if (k == (Keys.Alt | Keys.Left)) { Walk(-1); return true; } if (k == (Keys.Alt | Keys.Right)) { Walk(1); return true; }
    if (files.Focused) { if (k == Keys.Back) { Up1(); return true; } if (k == Keys.F2) { if (name.Enabled) Rename(); return true; } if (k == Keys.Delete) { if (del.Enabled) Delete(); return true; } if (k == (Keys.Control | Keys.A)) { Native.RowState(files, -1, 2, true); Buttons(); return true; } if (k == (Keys.Control | Keys.V)) { Paste(); return true; } if (k == (Keys.Control | Keys.C)) { Hold(false); return true; } if (k == (Keys.Control | Keys.X)) { Hold(true); return true; } }
    if (work.Focused && k == Keys.Delete) { Jobs.Halt(PickedJobs()); return true; } return base.ProcessCmdKey(ref m, k);
  }

  /* ---- Kéo thả ---- */
  void DragStart() {
    var l = Picked(); if (l.Count == 0 || cur == null) return; dragged = l; drag = new DragOut(cur.Name, l);
    try { var e = files.DoDragDrop(drag, DragDropEffects.Copy | DragDropEffects.Move); drag.Over(e != DragDropEffects.None && !inside); if (drag.Problem != null) Ui.Error(drag.Problem); } finally { drag = null; dragged = null; inside = false; Glow(null, -1); }
  }
  bool inside;
  /** Nơi sẽ nhận: kho, thư mục trên đường dẫn, thư mục dưới con trỏ hoặc thư mục đang mở. */
  KeyValuePair<string, string>? Target(object c, Point screen, out int row) {
    row = -1; if (c == empty) return cur == null || search != null ? (KeyValuePair<string, string>?)null : new KeyValuePair<string, string>(cur.Name, prefix); if (c is Label) return cur == null ? (KeyValuePair<string, string>?)null : new KeyValuePair<string, string>(cur.Name, (string)((Label)c).Tag);
    var l = (ListView)c; var h = l.HitTest(l.PointToClient(screen)).Item; if (l == stores) { if (h == null) return null; row = h.Index; return new KeyValuePair<string, string>(((Bucket)h.Tag).Name, ""); } if (l == pins) { if (h == null || !((PinAt)h.Tag).Key.EndsWith("/")) return null; row = h.Index; return new KeyValuePair<string, string>(((PinAt)h.Tag).Bucket, ((PinAt)h.Tag).Key); }
    if (cur == null) return null; if (h != null && h.Index < rows.Count && rows[h.Index].Folder && !(dragged != null && dragged.Any(x => x.Key == rows[h.Index].Key))) { row = h.Index; return new KeyValuePair<string, string>(cur.Name, rows[h.Index].Key); } return search != null ? (KeyValuePair<string, string>?)null : new KeyValuePair<string, string>(cur.Name, prefix);
  }
  void Over(object s, DragEventArgs e) {
    int row; var t = Target(s, new Point(e.X, e.Y), out row); bool own = drag != null; e.Effect = DragDropEffects.None;
    if (t != null && In && (own ? !(t.Value.Key == cur.Name && (t.Value.Value == prefix && search == null)) : e.Data.GetDataPresent(DataFormats.FileDrop))) e.Effect = own ? DragDropEffects.Move : e.AllowedEffect & DragDropEffects.Copy;
    bool yes = e.Effect != DragDropEffects.None; Glow(s as ListView, yes ? row : -1); empty.Hot = yes && s == empty; if (yes) foot.Text = (own ? "Thả để chuyển vào " : "Thả để tải lên ") + Where(t.Value.Key, t.Value.Value);
  }
  static string Where(string b, string p) { return b + (p == "" ? "" : "/" + p.TrimEnd('/')); }
  ListView glow;
  void Glow(ListView l, int row) { if (l == null) empty.Hot = false; if (glow == l && hot == row) return; if (glow != null && hot >= 0) Native.RowState(glow, hot, 8, false); glow = l; hot = row; if (l != null && row >= 0) Native.RowState(l, row, 8, true); stores.Invalidate(); pins.Invalidate(); if (Grid) files.Invalidate(); if (l == null) Buttons(); }
  void Drop(object s, DragEventArgs e) {
    int row; var t = Target(s, new Point(e.X, e.Y), out row); Glow(null, -1); if (t == null) return; var to = t.Value;
    if (drag != null) { inside = true; e.Effect = DragDropEffects.None; var l = dragged; BeginInvoke((Action)(() => MoveTo(l, to.Key, to.Value))); return; }
    var p = e.Data.GetData(DataFormats.FileDrop) as string[]; if (p != null) BeginInvoke((Action)(() => Upload(p, to.Key, to.Value))); // trả lời Explorer ngay, hỏi han sau
  }
  public async void MoveTo(List<Entry> l, string bucket, string to) {
    var from = cur.Name; if (!Ui.Ask("Chuyển " + Many(l) + " vào " + Where(bucket, to) + "?")) return;
    await Work("Đang chuyển...", () => Shift(l, from, bucket, to, "move"));
  }
  static IEnumerable<List<Entry>> Chunks(List<Entry> l) { for (int i = 0; i < l.Count; i += 500) yield return l.Skip(i).Take(500).ToList(); }
  static string Many(List<Entry> l) { return l.Count == 1 ? (l[0].Folder ? "thư mục " : "") + Store.Last(l[0].Key) : l.Count.ToString("N0") + " mục"; }
  async Task Work(string t, Action a) { UseWaitCursor = true; tools.Enabled = false; foot.Text = t; try { await Guard(() => Task.Run(a)); } finally { if (!IsDisposed) { UseWaitCursor = false; tools.Enabled = true; if (cur != null) Fill(true); var s = Stores(); } } }

  /* ---- Gửi và tải ---- */
  void Paste() { if (!Here1) return; if (OwnClip) { PasteOwn(); return; } if (!Clipboard.ContainsFileDropList()) return; Upload(Clipboard.GetFileDropList().Cast<string>().ToArray(), cur.Name, prefix); }
  void PickFiles() { using (var d = new OpenFileDialog { Multiselect = true, Title = "Chọn file để tải lên", DereferenceLinks = true }) if (d.ShowDialog(this) == DialogResult.OK) Upload(d.FileNames, cur.Name, prefix); }
  void PickFolder() { using (var d = new FolderBrowserDialog { Description = "Chọn thư mục để tải lên", ShowNewFolderButton = false }) if (d.ShowDialog(this) == DialogResult.OK) Upload(new[] { d.SelectedPath }, cur.Name, prefix); }
  bool PickHome() { using (var d = new FolderBrowserDialog { Description = "Chọn nơi lưu file tải về", SelectedPath = Config.Now.Folder }) { if (d.ShowDialog(this) != DialogResult.OK) return false; Config.Now.Folder = d.SelectedPath; Config.Now.Save(); return true; } }
  void DownloadTo() { using (var d = new FolderBrowserDialog { Description = "Chọn nơi lưu", SelectedPath = Config.Now.Folder }) if (d.ShowDialog(this) == DialogResult.OK) Download(Picked(), d.SelectedPath); }
  public async void Upload(string[] paths, string bucket, string to) {
    await Prepare(quit => Store.Up(paths, bucket, to, quit), async p => {
      var m = await Task.Run(() => Api.Call("GET", "/me")); var u = (Dictionary<string, object>)m["usage"]; double free = Convert.ToDouble(((Dictionary<string, object>)m["plan"])["quota_bytes"]) - Convert.ToDouble(u["bytes"]) - Convert.ToDouble(u["pending"]) - Jobs.Snapshot().Where(j => j.Up && j.S == St.Wait).Sum(j => (double)j.Size), need = p.Jobs.Sum(j => (double)j.Size);
      if (need > free && !Ui.Ask("Cần " + Big(need) + " nhưng kho chỉ còn trống " + Big(free) + ". File nào không vừa sẽ báo lỗi. Vẫn gửi?")) return false;
      if (p.Folders.Count > 0) await Task.Run(() => { foreach (var f in p.Folders) Api.Call("POST", "/buckets/" + bucket + "/folders", new { path = f }); }); if (p.Folders.Count > 0) dirty = true; return true;
    }, true);
  }
  public async void Download(List<Entry> l, string dir) {
    if (l.Count == 0 || cur == null) return; var b = cur.Name;
    await Prepare(quit => Store.Down(b, l, dir, quit), async p => { await Task.Run(() => { Directory.CreateDirectory(Files.Long(dir)); foreach (var f in p.Folders) Directory.CreateDirectory(Files.Long(f)); }); return true; }, false);
  }
  /** Xem trước có gì trùng tên rồi mới xếp vào hàng đợi. */
  async Task Prepare(Func<Func<bool>, Store.Plan> make, Func<Store.Plan, Task<bool>> ready, bool isUp) {
    if (planQuit != null) { Ui.Error("Đang xem thư mục của lượt trước. Hãy đợi một chút."); return; }
    bool quit = false; planQuit = () => quit = true; Draw();
    try {
      await Guard(async () => {
        var p = await Task.Run(() => make(() => quit)); if (quit) return; int how = p.Clash.Count == 0 ? 0 : Clash(p.Clash.Count, isUp); if (how < 0) return; await Task.Run(() => Store.Settle(p, how)); if (!await ready(p) || quit) return; Jobs.Add(p.Jobs);
        if (p.Skipped > 0) Ui.Error("Bỏ qua " + p.Skipped + " mục không đọc được hoặc là lối tắt sang chỗ khác.");
      });
    } finally { planQuit = null; if (!IsDisposed) Draw(); }
  }
  string State(Job j) { int p = j.Size <= 0 ? 0 : (int)Math.Min(100, j.Done * 100 / j.Size); return j.S == St.Wait ? "Đang chờ" : j.S == St.Run ? (p == 100 ? "Đang hoàn tất" : p + "% của " + Big(j.Size)) : j.S == St.Done ? "Xong, " + Big(j.Size) : j.S == St.Stop ? "Đã dừng" : j.Error; }
  void Draw() {
    if (seen != Jobs.Version) { seen = Jobs.Version; jobs = Jobs.Snapshot(); } Sift();
    int done = 0, bad = 0, live = 0, first = -1; double size = 0, got = 0; for (int i = 0; i < jobs.Count; i++) { var j = jobs[i]; if (j.S == St.Stop) continue; if (j.S == St.Fail) { bad++; continue; } size += j.Size; got += Math.Min(j.Done, j.Size); if (j.S == St.Done) done++; else { live++; if (first < 0 && j.S == St.Run) first = 1; } } if (first >= 0) first = shownJobs.FindIndex(j => j.S == St.Run); { }
    var now = DateTime.UtcNow; var dt = (now - clock).TotalSeconds; if (dt > 0.25) { long m = Jobs.Moved; speed = speed * 0.7 + (m - moved) / dt * 0.3; moved = m; clock = now; }
    if ((now - kept).TotalSeconds > 5) { kept = now; Task.Run((Action)Jobs.Keep); } TabJobs(live); if (jobs.Count == 0 && planQuit == null) { if (sum.Text != "Không có việc nào đang chạy") { sum.Text = "Không có việc nào đang chạy"; total.Value = 0; } } else {
      if (live > 0 || work.VirtualListSize != shownJobs.Count || bottom.Tag as string != done + "/" + bad) { work.Invalidate(); if (first >= 0 && !work.Focused && first != shown) { shown = first; try { work.EnsureVisible(first); } catch { } } } bottom.Tag = done + "/" + bad;
      var t = planQuit != null && live == 0 ? "Đang xem thư mục..." : Jobs.Locked ? "Đang chờ đăng nhập lại" : live > 0 ? "Xong " + done.ToString("N0") + " trong " + (done + live).ToString("N0") + " file, " + Big(speed) + "/giây" : "Đã xong " + done.ToString("N0") + " file"; if (bad > 0) t += ", " + bad.ToString("N0") + " file lỗi"; int off = jobs.Count - done - live - bad; if (off > 0 && done + live + bad == 0) t = off.ToString("N0") + " việc chưa xong, bấm Chạy hết để làm tiếp"; else if (off > 0) t += ", " + off.ToString("N0") + " đã dừng"; if (live > 0 && Config.Now.Speed > 0) t += ", tối đa " + Big(Config.Now.Speed * 1024.0) + "/giây"; if (sum.Text != t) sum.Text = t;
      total.Value = size <= 0 ? (live == 0 && done > 0 ? 1000 : 0) : (int)Math.Min(1000, got * 1000 / size);
    }
    if (Jobs.Locked && !asking && In) { Config.Now.SetSession(null); Config.Now.Save(); BeginInvoke((Action)(() => Login("Phiên đăng nhập đã hết. Đăng nhập lại để gửi và tải tiếp."))); }
    if (dirty && !loading && In && drag == null && (live == 0 || (now - fresh).TotalSeconds > 4)) { if (cur != null && search == null) Fill(true); else dirty = false; var s = Stores(); }
  }
  int shown = -1; DateTime kept;
  void SpeedBox() { using (var f = new SpeedForm()) { if (f.ShowDialog(this) != DialogResult.OK) return; Config.Now.Speed = f.Speed; Config.Now.Lanes = f.Lanes; Config.Now.Save(); Jobs.Tune(); Draw(); } }
  /// <summary>Đổi bề rộng cột có thể làm thanh cuộn hiện rồi ẩn, danh sách lại báo đổi cỡ. Đang chỉnh thì bỏ qua, nếu không app chỉnh mãi và treo.</summary>
  static readonly HashSet<Control> fitting = new HashSet<Control>();
  internal static void Once(Control c, Action a) { if (!fitting.Add(c)) return; try { a(); } finally { fitting.Remove(c); } }
  void WorkFit() { int w = work.ClientSize.Width; if (work.Columns.Count < 3 || w < 50) return; int a = w * 36 / 100, b = w * 30 / 100, c = w - a - b - 2; if (work.Columns[0].Width == a && work.Columns[2].Width == c) return; work.Columns[0].Width = a; work.Columns[1].Width = b; work.Columns[2].Width = c; if (work.IsHandleCreated) Native.ShowScrollBar(work.Handle, 0, false); }
  protected override void OnFormClosing(FormClosingEventArgs e) {
    if (e.CloseReason == CloseReason.UserClosing && Mounted && !leaving) { e.Cancel = true; Hide(); if (!told) { told = true; Tell("Ổ " + Mount.Letter + " vẫn dùng được. Muốn thoát hẳn: bấm chuột phải biểu tượng này, chọn Thoát."); } base.OnFormClosing(e); return; }
    if (e.CloseReason == CloseReason.UserClosing && Mounted && Vault.Waiting().Count > 0 && !Ui.Ask("Còn " + Vault.Waiting().Count + " file trên ổ " + Mount.Letter + " chưa gửi xong. Thoát bây giờ thì lần sau mở app sẽ gửi tiếp. Vẫn thoát?")) { e.Cancel = true; base.OnFormClosing(e); return; }
    if (Mounted && !Mount.Off(e.CloseReason != CloseReason.UserClosing)) { if (!Ui.Ask("Còn file đang mở trên ổ " + Mount.Letter + ". File chưa lưu sẽ mất. Vẫn thoát?")) { e.Cancel = true; base.OnFormClosing(e); return; } Mount.Off(true); }
    if (e.CloseReason == CloseReason.UserClosing && Jobs.Busy && !Ui.Ask("Đang gửi hoặc tải file. Đóng app sẽ dừng tất cả, lần sau mở app bạn có thể chạy tiếp. Vẫn đóng?")) { e.Cancel = true; base.OnFormClosing(e); return; }
    if (e.CloseReason == CloseReason.UserClosing && !Jobs.Busy && drafts.Count > 0 && !Ui.Ask("Bạn đã mở " + drafts.Count + " file để sửa. Đóng app thì các lần lưu sau không tự lên kho nữa. Vẫn đóng?")) { e.Cancel = true; base.OnFormClosing(e); return; }
    if (planQuit != null) planQuit(); round++; Jobs.Halt(Jobs.Snapshot()); Hide(); for (int i = 0; i < 50 && Jobs.Snapshot().Any(j => j.S == St.Run); i++) System.Threading.Thread.Sleep(100); Jobs.Keep(); tick.Stop(); watch.Stop(); look.Stop(); factTimer.Stop(); Dav.Stop(); if (tray != null) tray.Dispose(); DropDrafts(); base.OnFormClosing(e);
  }
  protected override void WndProc(ref Message m) {
    if (m.Msg == Program.Wake) { Front(); return; } if (m.Msg == Program.Quit) { if (!Jobs.Busy && drafts.Count == 0 && Vault.Waiting().Count == 0) { foreach (var f in Application.OpenForms.Cast<Form>().Where(x => x != this && x.Modal).ToList()) f.DialogResult = DialogResult.Cancel; BeginInvoke((Action)Exit); } return; } base.WndProc(ref m);
  }

  /* ---- Việc khác ---- */
  async void NewStore() { if (!In) { Login(null); return; } using (var f = new StoreAdd()) if (f.ShowDialog(this) == DialogResult.OK) { await Stores(); var b = buckets.FirstOrDefault(x => x.Name == f.Made); if (b != null) Go(b, ""); } }
  async void NewFolder() { if (cur == null || search != null) return; var b = cur.Name; var p = prefix; using (var f = new NameForm("Thư mục mới", "Tên thư mục", "", "Tạo")) { if (f.ShowDialog(this) != DialogResult.OK) return; var n = f.Value; if (rows.Any(r => r.Folder && r.Name == n)) { Ui.Error("Đã có thư mục tên này."); return; } await Work("Đang tạo...", () => Api.Call("POST", "/buckets/" + b + "/folders", new { path = p + n })); } }
  async void Rename() { var l = Picked(); if (l.Count > 1) { RenameMany(); return; } if (l.Count != 1) return; var b = cur.Name; var e = l[0]; using (var f = new NameForm("Đổi tên", "Tên mới", Store.Last(e.Key), "Đổi tên")) { if (f.ShowDialog(this) != DialogResult.OK || f.Value == Store.Last(e.Key)) return; var n = f.Value; await Work("Đang đổi tên...", () => Api.Call("POST", "/buckets/" + b + "/transfer", new { mode = "rename", keys = new[] { e.Key }, name = n })); } }
  public async void Delete() {
    var l = Picked(); if (l.Count == 0) return; var b = cur.Name; if (!Ui.Ask("Xoá " + Many(l) + (l.Any(x => x.Folder) ? " và mọi file bên trong" : "") + " khỏi kho?\n\n" + (cur.Keeps ? "Có thể lấy lại ở menu Kho, mục Thùng rác." : "Kho này không giữ bản cũ nên không lấy lại được."))) return;
    await Work("Đang xoá...", () => { foreach (var c in Chunks(l)) Api.Call("POST", "/buckets/" + b + "/delete", new { keys = c.Select(x => x.Key).ToArray() }); });
  }
  void Share() { var l = Picked(); if (S3.On && l.Count == 1) { if (l[0].Folder) Ui.Error("Khi đăng nhập bằng khoá S3, app chỉ tạo được link cho từng file."); else using (var f = new UrlForm(cur.Name, l)) f.ShowDialog(this); return; } if (l.Count == 1) using (var f = new ShareForm(cur.Name, l[0])) f.ShowDialog(this); }
}
class ClashForm : Dlg {
  public int How = -1;
  public ClashForm(int n, bool isUp) : base("Trùng tên") {
    Title(n == 1 ? "Có 1 file trùng tên" : "Có " + n.ToString("N0") + " file trùng tên"); Note(isUp ? "File cùng tên đã có trong kho." : "File cùng tên đã có trong thư mục trên máy."); Func<string, int, bool, Button> b = (t, h, m) => Btn(t, () => { How = h; Close(); }, m);
    var ok = b("Giữ cả hai", 1, true); Foot.Controls.Add(ok); Foot.Controls.Add(b("Thay file cũ", 0, false)); Foot.Controls.Add(b("Bỏ qua file trùng", 2, false)); Foot.Controls.Add(b("Huỷ", -1, false)); AcceptButton = ok;
  }
}
class NameForm : Dlg {
  readonly TextBox box; public string Value { get { return box.Text.Trim(); } }
  public NameForm(string title, string label, string old, string go) : base(title) {
    box = Row(label, new TextBox { Text = old, MaxLength = 250 }); var ok = Btn(go, () => { var v = Value; if (v == "" || v == "." || v == ".." || v.IndexOfAny(new[] { '/', '\\' }) >= 0) { Ui.Error("Tên không được để trống hoặc chứa dấu / và \\."); return; } DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
    Shown += (s, e) => { box.Focus(); int dot = old.LastIndexOf('.'); box.Select(0, dot > 0 ? dot : old.Length); };
  }
}
class StoreAdd : Dlg {
  public string Made;
  public StoreAdd() : base("Tạo kho") {
    var box = Row("Tên kho", new TextBox { MaxLength = 63 }); Note("Từ 3 ký tự, chỉ gồm chữ thường không dấu, số và dấu gạch ngang. Ví dụ: anh-gia-dinh"); var keep = Row(null, new CheckBox { Text = "Giữ bản cũ khi file bị sửa hoặc xoá", Checked = true, AutoSize = true }); Note("Bản cũ cũng tính vào dung lượng."); var err = Note(""); err.ForeColor = Color.FromArgb(178, 34, 52); Button ok = null;
    ok = Btn("Tạo kho", async () => { var n = box.Text.Trim(); bool k = keep.Checked; ok.Enabled = false; err.Text = ""; try { await Task.Run(() => Api.Call("POST", "/buckets", new { name = n, versioning = k })); Made = n; DialogResult = DialogResult.OK; } catch (Exception e) { err.Text = e.Message; } finally { if (!IsDisposed) ok.Enabled = true; } }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
  }
}
class ShareForm : Dlg {
  static readonly int[] Hrs = { 24, 168, 720, 0 };
  public ShareForm(string bucket, Entry e) : base("Lấy link") {
    Title(Store.Last(e.Key)); var time = Row("Hết hạn sau", Combo(new[] { "1 ngày", "7 ngày", "30 ngày", "Không hết hạn" }, 1)); var pass = Row("Mật khẩu", new TextBox { MaxLength = 100 }); Note("Để trống nếu ai có link cũng xem được. Mật khẩu từ 4 ký tự."); var res = Row("Link", new TextBox { ReadOnly = true, BackColor = Color.White }); var err = Note(""); Button ok = null;
    ok = Btn("Tạo và chép link", async () => {
      ok.Enabled = false; err.Text = ""; int h = Hrs[time.SelectedIndex]; var p = pass.Text == "" ? null : pass.Text;
      try { var d = await Task.Run(() => Api.Call("POST", "/shares", new { bucket = bucket, key = e.Key, hours = h, password = p })); res.Text = (string)d["url"]; err.ForeColor = Color.FromArgb(82, 96, 126); try { if (Ui.Test == null) Clipboard.SetText(res.Text); err.Text = "Đã chép link. Xem và gỡ link ở menu Công cụ, mục Link đã tạo."; } catch { err.Text = "Đã tạo link. Hãy chọn và chép ở ô trên."; } time.Enabled = pass.Enabled = false; ok.Visible = false; }
      catch (Exception x) { err.ForeColor = Color.FromArgb(178, 34, 52); err.Text = x.Message; } finally { if (!IsDisposed) ok.Enabled = true; }
    }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Đóng", Close)); AcceptButton = ok;
  }
}
}
