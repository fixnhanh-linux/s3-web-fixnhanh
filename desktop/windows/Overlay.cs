using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Linq;
using System.Windows.Forms;

namespace FixNhanh {
enum Pick { Region, Color }
enum Act { None, Copy, Save, Link, Pin, Edit }
/** Lớp phủ toàn màn hình: kéo để chọn vùng, bấm để lấy cả cửa sổ dưới chuột, hoặc lấy mã màu. */
class Overlay : Form {
  readonly Bitmap shot, dark; readonly Rectangle desk; readonly List<Native.Target> targets; readonly Pick mode; readonly string hint;
  Point start, at; bool drag, moving; Rectangle sel, dirty; Font font;
  public Rectangle Result; public Color Picked; public Act Done; public bool InPlace; public Rectangle Preset; public Canvas Pad; InPlaceBar bar; int edge; Rectangle from;

  public Overlay(Bitmap shot, Rectangle desk, List<Native.Target> targets, Pick mode, string hint) {
    this.shot = shot; this.desk = desk; this.targets = targets; this.mode = mode; this.hint = hint;
    dark = new Bitmap(shot.Width, shot.Height, PixelFormat.Format32bppPArgb);
    using (var g = Graphics.FromImage(dark)) { g.DrawImageUnscaled(shot, 0, 0); if (mode == Pick.Region) using (var b = new SolidBrush(Color.FromArgb(110, 10, 18, 36))) g.FillRectangle(b, 0, 0, dark.Width, dark.Height); }
    FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual; Bounds = desk; TopMost = true; ShowInTaskbar = false; KeyPreview = true;
    Text = "FixNhanh Chụp"; Cursor = Cursors.Cross; AutoScaleMode = AutoScaleMode.None; font = new Font("Segoe UI", 12 * Ui.Scale, FontStyle.Regular, GraphicsUnit.Pixel);
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.Opaque, true);
  }
  protected override void OnShown(EventArgs e) { base.OnShown(e); Bounds = desk; Activate(); Native.SetForegroundWindow(Handle); MoveTo(PointToClient(Cursor.Position)); if (!Preset.IsEmpty) { sel = Preset; StartEdit(); } Invalidate(); }
  protected override void Dispose(bool d) { if (d) { dark.Dispose(); font.Dispose(); } base.Dispose(d); }

  Rectangle Hover(Point p) {
    var s = new Point(p.X + desk.X, p.Y + desk.Y);
    foreach (var t in targets) if (t.Win.Contains(s)) {
      var r = t.Win; if ((ModifierKeys & Keys.Control) != 0) foreach (var k in t.Kids) if (k.Contains(s)) { r = k; break; }
      r.Offset(-desk.X, -desk.Y); return Rectangle.Intersect(r, new Rectangle(Point.Empty, desk.Size));
    }
    return new Rectangle(Point.Empty, desk.Size);
  }
  static Rectangle Between(Point a, Point b) { return Rectangle.FromLTRB(Math.Min(a.X, b.X), Math.Min(a.Y, b.Y), Math.Max(a.X, b.X) + 1, Math.Max(a.Y, b.Y) + 1); }
  public void MoveTo(Point p) {
    p = new Point(Math.Max(0, Math.Min(desk.Width - 1, p.X)), Math.Max(0, Math.Min(desk.Height - 1, p.Y)));
    if (moving) { start.Offset(p.X - at.X, p.Y - at.Y); }
    at = p;
    if (mode == Pick.Region) sel = drag ? Rectangle.Intersect(Between(start, at), new Rectangle(Point.Empty, desk.Size)) : Hover(at);
    var need = Rectangle.Union(Rectangle.Inflate(sel, 4, Ui.Px(40)), Loupe()); need.Inflate(4, 4);
    Invalidate(dirty.IsEmpty ? need : dirty); Invalidate(need); dirty = need;
  }
  int Cells { get { return 15; } } int Cell { get { return Ui.Px(8); } }
  Rectangle Loupe() {
    int w = Cells * Cell, h = w + Ui.Px(44), o = Ui.Px(22);
    int x = at.X + o, y = at.Y + o; if (x + w > desk.Width) x = at.X - o - w; if (y + h > desk.Height) y = at.Y - o - h;
    return new Rectangle(x, y, w, h);
  }
  // ---- Thao tác ngay tại vùng chọn ----
  void StartEdit() {
    drag = moving = false; if (sel.Width < 2 || sel.Height < 2) return;
    Pad = new Canvas(shot) { Color = Color.FromArgb(Config.Now.Color), Pen = Config.Now.Width }; Pad.SetTool(Tool.Select);
    Pad.EmptyDrag = (d, first) => { if (first) from = sel; else SetSel(new Rectangle(Math.Max(0, Math.Min(desk.Width - from.Width, from.X + d.X)), Math.Max(0, Math.Min(desk.Height - from.Height, from.Y + d.Y)), from.Width, from.Height)); };
    Pad.EmptyDouble = () => Take(Act.Copy); Pad.MouseUp += (s, e) => { if (e.Button == MouseButtons.Right) Reselect(); };
    bar = new InPlaceBar(Pad, Take, () => Finish(DialogResult.Cancel)); Controls.Add(bar); Controls.Add(Pad); SetSel(sel); bar.BringToFront(); Pad.Focus(); Cursor = Cursors.Default; Invalidate();
  }
  void Reselect() { if (Pad == null) return; var p = Pad; var b = bar; Pad = null; bar = null; edge = 0; Controls.Remove(p); Controls.Remove(b); Cursor = Cursors.Cross; Focus(); BeginInvoke((Action)(() => { p.Dispose(); b.Dispose(); })); MoveTo(PointToClient(Cursor.Position)); Invalidate(); }
  public void SetSel(Rectangle r) {
    var was = sel; sel = r; Pad.Bounds = sel; Pad.Look(sel);
    var scr = Screen.FromRectangle(new Rectangle(sel.X + desk.X, sel.Y + desk.Y, sel.Width, sel.Height)).Bounds; scr.Offset(-desk.X, -desk.Y); int gap = Ui.Px(12);
    int x = Math.Max(scr.X + 4, Math.Min(scr.Right - bar.Width - 4, sel.Right - bar.Width)), y = sel.Bottom + gap;
    if (y + bar.Height > scr.Bottom) y = sel.Y - gap - bar.Height - Ui.Px(26); if (y < scr.Y) y = Math.Min(sel.Bottom, scr.Bottom) - bar.Height - gap; // hết chỗ thì nằm trong vùng chọn
    bar.Location = new Point(x, y);
    Invalidate(Rectangle.Inflate(was, Ui.Px(16), Ui.Px(44))); Invalidate(Rectangle.Inflate(sel, Ui.Px(16), Ui.Px(44))); Update();
  }
  /** Cạnh dưới chuột: 1 trái, 2 phải, 4 trên, 8 dưới. */
  int EdgeAt(Point p) {
    int m = Ui.Px(12); if (!Rectangle.Inflate(sel, m, m).Contains(p) || sel.Contains(p)) return 0; int c = Ui.Px(14);
    return (p.X < sel.X + c && (p.X < sel.X || p.Y < sel.Y || p.Y >= sel.Bottom) ? 1 : p.X >= sel.Right - c ? 2 : 0) | (p.Y < sel.Y + c && (p.Y < sel.Y || p.X < sel.X || p.X >= sel.Right) ? 4 : p.Y >= sel.Bottom - c ? 8 : 0);
  }
  static Cursor EdgeCursor(int e) { return e == 0 ? Cursors.Default : e == 5 || e == 10 ? Cursors.SizeNWSE : e == 6 || e == 9 ? Cursors.SizeNESW : e < 4 ? Cursors.SizeWE : Cursors.SizeNS; }
  void Pull(Point p) {
    int l = from.X, t = from.Y, r = from.Right, b = from.Bottom, min = 8;
    if ((edge & 1) != 0) l = Math.Max(0, Math.Min(r - min, p.X)); if ((edge & 2) != 0) r = Math.Min(desk.Width, Math.Max(l + min, p.X)); if ((edge & 4) != 0) t = Math.Max(0, Math.Min(b - min, p.Y)); if ((edge & 8) != 0) b = Math.Min(desk.Height, Math.Max(t + min, p.Y));
    SetSel(Rectangle.FromLTRB(l, t, r, b));
  }
  public void Take(Act a) { Pad.EndText(true); Done = a; Result = sel; Result.Offset(desk.Location); Finish(DialogResult.OK); }
  protected override bool ProcessCmdKey(ref Message m, Keys k) {
    if (Pad == null || Pad.Typing) return base.ProcessCmdKey(ref m, k);
    switch (k) {
      case Keys.Escape: Finish(DialogResult.Cancel); return true; case Keys.Enter: case Keys.Control | Keys.C: Take(Act.Copy); return true;
      case Keys.Control | Keys.S: Take(Act.Save); return true; case Keys.Control | Keys.L: Take(Act.Link); return true;
      case Keys.Control | Keys.Z: Pad.Undo(); return true; case Keys.Control | Keys.Y: Pad.Redo(); return true; case Keys.Delete: Pad.DeleteChosen(); return true;
      case Keys.Left: Nudge(-1, 0); return true; case Keys.Right: Nudge(1, 0); return true; case Keys.Up: Nudge(0, -1); return true; case Keys.Down: Nudge(0, 1); return true;
    }
    return bar.Key(k) || base.ProcessCmdKey(ref m, k);
  }
  void Nudge(int x, int y) { var r = sel; r.Offset(x, y); if (new Rectangle(Point.Empty, desk.Size).Contains(r)) SetSel(r); }
  protected override void OnMouseMove(MouseEventArgs e) { if (Pad == null) MoveTo(e.Location); else if (edge != 0) Pull(e.Location); else Cursor = EdgeCursor(EdgeAt(e.Location)); }
  protected override void OnMouseDown(MouseEventArgs e) {
    if (Pad != null) {
      if (e.Button == MouseButtons.Right) { Reselect(); return; } if (e.Button != MouseButtons.Left) return;
      Pad.EndText(true); edge = EdgeAt(e.Location); from = sel; if (edge != 0 || Pad.Shapes.Count > 0) return; // đã vẽ thì không bỏ vùng chọn vì bấm nhầm ra ngoài
      Reselect(); start = at = e.Location; drag = true; return;
    }
    if (e.Button == MouseButtons.Right) { if (drag) { drag = false; MoveTo(e.Location); } else Finish(DialogResult.Cancel); return; }
    if (e.Button != MouseButtons.Left) return;
    if (mode == Pick.Color) { Picked = shot.GetPixel(at.X, at.Y); Finish(DialogResult.OK); return; }
    MoveTo(e.Location); start = at; drag = true;
  }
  protected override void OnMouseUp(MouseEventArgs e) {
    if (Pad != null) { edge = 0; return; }
    if (e.Button != MouseButtons.Left || !drag) return;
    MoveTo(e.Location);
    // Chỉ bấm chứ không kéo: lấy cả cửa sổ.
    if (sel.Width < 6 && sel.Height < 6) sel = Hover(at);
    if (InPlace) { StartEdit(); return; }
    Result = sel; Result.Offset(desk.Location); Finish(DialogResult.OK);
  }
  void Finish(DialogResult r) { DialogResult = r; Close(); }
  protected override void OnKeyDown(KeyEventArgs e) {
    if (Pad != null) return;
    int n = e.Shift ? 10 : 1; var c = Cursor.Position;
    if (e.KeyCode == Keys.Escape) Finish(DialogResult.Cancel);
    else if (e.KeyCode == Keys.Enter && mode == Pick.Region && InPlace) { if (!drag) sel = new Rectangle(Point.Empty, desk.Size); StartEdit(); }
    else if (e.KeyCode == Keys.Enter && mode == Pick.Region) { Result = drag ? sel : new Rectangle(Point.Empty, desk.Size); Result.Offset(desk.Location); Finish(DialogResult.OK); }
    else if (e.KeyCode == Keys.Space) moving = drag;
    else if (e.KeyCode == Keys.Left) Cursor.Position = new Point(c.X - n, c.Y); else if (e.KeyCode == Keys.Right) Cursor.Position = new Point(c.X + n, c.Y);
    else if (e.KeyCode == Keys.Up) Cursor.Position = new Point(c.X, c.Y - n); else if (e.KeyCode == Keys.Down) Cursor.Position = new Point(c.X, c.Y + n);
    else if (e.KeyCode == Keys.ControlKey && !drag) MoveTo(at);
    e.Handled = true;
  }
  protected override void OnKeyUp(KeyEventArgs e) { if (Pad != null) return; if (e.KeyCode == Keys.Space) moving = false; if (e.KeyCode == Keys.ControlKey && !drag) MoveTo(at); }
  protected override bool IsInputKey(Keys k) { return true; }

  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; g.CompositingMode = CompositingMode.SourceCopy;
    g.DrawImage(dark, e.ClipRectangle, e.ClipRectangle, GraphicsUnit.Pixel);
    if (mode == Pick.Region && sel.Width > 0) {
      var v = Rectangle.Intersect(sel, e.ClipRectangle); if (v.Width > 0 && v.Height > 0) g.DrawImage(shot, v, v, GraphicsUnit.Pixel);
      g.CompositingMode = CompositingMode.SourceOver;
      using (var p = new Pen(Ui.Mark, Math.Max(2, Ui.Px(2)))) g.DrawRectangle(p, sel.X, sel.Y, sel.Width - 1, sel.Height - 1);
      var t = sel.Width + " × " + sel.Height; var z = TextRenderer.MeasureText(t, font);
      int ty = sel.Y - z.Height - Ui.Px(8); if (ty < 0) ty = sel.Y + Ui.Px(6);
      Badge(g, t, new Rectangle(sel.X, ty, z.Width + Ui.Px(12), z.Height + Ui.Px(4)));
    }
    g.CompositingMode = CompositingMode.SourceOver;
    if (Pad != null) { PaintGrips(g); return; }
    PaintLoupe(g);
    if (!drag && hint != null) { var z = TextRenderer.MeasureText(hint, font); var s = Screen.PrimaryScreen.Bounds; Badge(g, hint, new Rectangle(s.X - desk.X + (s.Width - z.Width) / 2, s.Y - desk.Y + Ui.Px(18), z.Width + Ui.Px(24), z.Height + Ui.Px(12))); }
  }
  void PaintGrips(Graphics g) {
    int s = Ui.Px(8); g.SmoothingMode = SmoothingMode.None; var o = Rectangle.Inflate(sel, 1, 1);
    using (var p = new Pen(Ui.Mark, 2)) g.DrawRectangle(p, o.X, o.Y, o.Width - 1, o.Height - 1);
    foreach (var c in new[] { new Point(o.X, o.Y), new Point(o.X + o.Width / 2, o.Y), new Point(o.Right, o.Y), new Point(o.X, o.Y + o.Height / 2), new Point(o.Right, o.Y + o.Height / 2), new Point(o.X, o.Bottom), new Point(o.X + o.Width / 2, o.Bottom), new Point(o.Right, o.Bottom) }) { g.FillRectangle(Brushes.White, c.X - s / 2, c.Y - s / 2, s, s); using (var p = new Pen(Ui.Brand, 1)) g.DrawRectangle(p, c.X - s / 2, c.Y - s / 2, s, s); }
  }
  void Badge(Graphics g, string t, Rectangle r) { using (var b = new SolidBrush(Color.FromArgb(235, 20, 40, 84))) g.FillRectangle(b, r); TextRenderer.DrawText(g, t, font, r, Color.White, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix); }
  void PaintLoupe(Graphics g) {
    var r = Loupe(); int half = Cells / 2;
    var old = g.InterpolationMode; g.InterpolationMode = InterpolationMode.NearestNeighbor; g.PixelOffsetMode = PixelOffsetMode.Half;
    var box = new Rectangle(r.X, r.Y, r.Width, r.Width);
    g.FillRectangle(Brushes.Black, box); g.DrawImage(shot, box, new Rectangle(at.X - half, at.Y - half, Cells, Cells), GraphicsUnit.Pixel);
    g.InterpolationMode = old; g.PixelOffsetMode = PixelOffsetMode.Default;
    using (var p = new Pen(Ui.Mark, 1)) { g.DrawRectangle(p, r.X + half * Cell, r.Y + half * Cell, Cell, Cell); g.DrawRectangle(p, box); }
    var c = shot.GetPixel(Math.Min(at.X, shot.Width - 1), Math.Min(at.Y, shot.Height - 1));
    Badge(g, Hex(c) + "\n" + (at.X + desk.X) + ", " + (at.Y + desk.Y), new Rectangle(r.X, r.Y + r.Width, r.Width + 1, r.Height - r.Width));
  }
  public static string Hex(Color c) { return "#" + c.R.ToString("X2") + c.G.ToString("X2") + c.B.ToString("X2"); }

  static bool busy;
  static bool Ask(Pick mode, string hint, out Rectangle r, out Bitmap shot, out Color color) {
    r = Rectangle.Empty; shot = null; color = Color.Empty; if (busy) return false; busy = true;
    try {
      var desk = SystemInformation.VirtualScreen; var t = Native.Targets(); shot = Shot.Screen(desk, Config.Now.Cursor && mode == Pick.Region);
      using (var o = new Overlay(shot, desk, t, mode, hint)) { var ok = o.ShowDialog() == DialogResult.OK; r = o.Result; color = o.Picked; if (!ok) { shot.Dispose(); shot = null; } return ok; }
    } finally { busy = false; }
  }
  public static Bitmap TakeRegion(out Rectangle r) {
    Bitmap s; Color c; if (!Ask(Pick.Region, "Kéo để chọn vùng. Bấm để lấy cửa sổ, giữ Ctrl để lấy khung nhỏ. Enter: toàn màn hình. Esc: huỷ", out r, out s, out c)) return null;
    var desk = SystemInformation.VirtualScreen; using (s) return Shot.Crop(s, new Rectangle(r.X - desk.X, r.Y - desk.Y, r.Width, r.Height));
  }
  /** Chụp rồi thao tác ngay trên màn hình. preset khác rỗng thì chọn sẵn vùng đó. Chọn Edit thì trả ảnh gốc kèm nét vẽ còn sửa được. */
  public static Act Quick(Rectangle preset, out Rectangle r, out Bitmap img, out List<Shape> shapes) {
    r = Rectangle.Empty; img = null; shapes = null; if (busy) return Act.None; busy = true;
    try {
      var desk = SystemInformation.VirtualScreen; var t = Native.Targets(); if (!preset.IsEmpty) preset.Offset(-desk.X, -desk.Y);
      using (var s = Shot.Screen(desk, Config.Now.Cursor)) using (var o = new Overlay(s, desk, t, Pick.Region, "Kéo để chọn vùng, thả ra để thao tác. Bấm để lấy cửa sổ. Enter: toàn màn hình. Esc: huỷ") { InPlace = true, Preset = preset }) {
        if (o.ShowDialog() != DialogResult.OK) return Act.None;
        r = o.Result; img = o.Output(out shapes); return o.Done;
      }
    } finally { busy = false; }
  }
  public Bitmap Output(out List<Shape> shapes) {
    shapes = null; if (Done != Act.Edit) return Pad.Render();
    shapes = Pad.Shapes.Select(x => x.Clone()).ToList(); foreach (var x in shapes) x.Move(-sel.X, -sel.Y); return Shot.Crop(shot, sel);
  }
  public static bool Area(string hint, out Rectangle r) { Bitmap s; Color c; var ok = Ask(Pick.Region, hint, out r, out s, out c); if (s != null) s.Dispose(); return ok; }
  public static bool PickColor(out Color c) { Bitmap s; Rectangle r; var ok = Ask(Pick.Color, "Bấm vào điểm cần lấy màu. Phím mũi tên để dịch từng điểm. Esc: huỷ", out r, out s, out c); if (s != null) s.Dispose(); return ok; }
}
/** Thanh nút cạnh vùng chọn. */
class InPlaceBar : ToolStrip {
  readonly Canvas pad; readonly List<ToolStripButton> tools = new List<ToolStripButton>(); readonly Dictionary<Keys, Tool> keys = new Dictionary<Keys, Tool>(); readonly ToolStripDropDownButton color, width; readonly ToolStripButton undo;
  public InPlaceBar(Canvas pad, Action<Act> take, Action cancel) {
    this.pad = pad; Dock = DockStyle.None; AutoSize = true; GripStyle = ToolStripGripStyle.Hidden; CanOverflow = false; BackColor = Color.White; RenderMode = ToolStripRenderMode.System; ImageScalingSize = new Size(Ui.Px(20), Ui.Px(20)); Padding = new Padding(Ui.Px(4)); Font = new Font("Segoe UI", 9f); Cursor = Cursors.Default; ShowItemToolTips = true;
    AddTool(Tool.Select, "\uE7C2", "Di chuyển vùng chọn hoặc nét vẽ", Keys.V); AddTool(Tool.Arrow, "\u2197", "Mũi tên", Keys.A); AddTool(Tool.Rect, "\u25AD", "Khung chữ nhật", Keys.R); AddTool(Tool.Ellipse, "\u25EF", "Khung tròn", Keys.O); AddTool(Tool.Line, "\u2571", "Đường thẳng", Keys.L); AddTool(Tool.Pen, "\uE70F", "Bút", Keys.P); AddTool(Tool.Marker, "\uE7E6", "Tô sáng", Keys.H); AddTool(Tool.Text, "\uE8D2", "Chữ", Keys.T); AddTool(Tool.Step, "\u2460", "Đánh số", Keys.N); AddTool(Tool.Blur, "\u2593", "Làm mờ", Keys.B); AddTool(Tool.Cover, "\u25A0", "Che kín", Keys.K);
    color = new ToolStripDropDownButton(Editor.Swatch(pad.Color)) { ToolTipText = "Màu", AccessibleName = "Màu", ImageScaling = ToolStripItemImageScaling.None }; foreach (var c in Editor.Palette) { var k = c; color.DropDownItems.Add(Overlay.Hex(k), Editor.Swatch(k), (s, e) => { pad.Color = k; Config.Now.Color = k.ToArgb(); color.Image = Editor.Swatch(k); pad.Restyle(); }); } Items.Add(color);
    width = new ToolStripDropDownButton("" + Config.Now.Width) { ToolTipText = "Độ dày nét và cỡ chữ", AccessibleName = "Độ dày nét" }; foreach (var n in new[] { 2, 4, 6, 9, 14, 20 }) { var v = n; width.DropDownItems.Add("Nét " + v, null, (s, e) => { pad.Pen = Config.Now.Width = v; width.Text = "" + v; pad.Restyle(); }); } Items.Add(width);
    undo = Btn("\uE7A7", null, "Hoàn tác (Ctrl+Z)", () => pad.Undo()); undo.Enabled = false; pad.Changed += () => undo.Enabled = pad.CanUndo; Items.Add(new ToolStripSeparator());
    Btn("\uE8C8", "Chép", "Sao chép ảnh (Enter hoặc Ctrl+C)", () => take(Act.Copy)); Btn("\uE74E", "Lưu", "Lưu vào thư mục ảnh (Ctrl+S)", () => take(Act.Save));
    var l = Btn("\uE71B", "Lấy link", "Gửi lên web và chép link (Ctrl+L)", () => take(Act.Link)); l.ForeColor = Color.White; l.BackColor = Ui.Brand; l.Image = Editor.Glyph("\uE71B", Color.White);
    Btn("\uE718", null, "Ghim nổi trên màn hình", () => take(Act.Pin)); Btn("\uE740", null, "Mở trong cửa sổ sửa ảnh", () => take(Act.Edit)); Btn("\uE711", null, "Huỷ (Esc)", cancel);
    Choose(Tool.Select); Size = PreferredSize;
  }
  void AddTool(Tool t, string glyph, string name, Keys k) { var b = new ToolStripButton(Editor.Glyph(glyph, Editor.Ink)) { ToolTipText = name + " (" + k + ")", AccessibleName = name, Tag = t, ImageScaling = ToolStripItemImageScaling.None }; b.Click += (s, e) => Choose(t); tools.Add(b); keys[k] = t; Items.Add(b); }
  ToolStripButton Btn(string glyph, string text, string tip, Action run) { var b = new ToolStripButton(text, Editor.Glyph(glyph, Editor.Ink)) { ToolTipText = tip, AccessibleName = tip, DisplayStyle = text == null ? ToolStripItemDisplayStyle.Image : ToolStripItemDisplayStyle.ImageAndText, ImageScaling = ToolStripItemImageScaling.None }; b.Click += (s, e) => run(); Items.Add(b); return b; }
  public void Choose(Tool t) { pad.SetTool(t); if (t == Tool.Select) pad.Cursor = Cursors.SizeAll; foreach (var b in tools) b.Checked = (Tool)b.Tag == t; pad.Focus(); }
  public bool Key(Keys k) { Tool t; if (!keys.TryGetValue(k, out t)) return false; Choose(t); return true; }
}
/** Ảnh ghim nổi trên mọi cửa sổ. */
class Pin : Form {
  readonly Bitmap img; Point grab; double zoom = 1;
  public Pin(Bitmap b) {
    img = b; FormBorderStyle = FormBorderStyle.None; TopMost = true; ShowInTaskbar = false; Text = "Ảnh ghim"; AutoScaleMode = AutoScaleMode.None; DoubleBuffered = true; StartPosition = FormStartPosition.Manual; KeyPreview = true;
    var a = Screen.FromPoint(Cursor.Position).WorkingArea; zoom = Math.Min(1, Math.Min(a.Width * 0.8 / b.Width, a.Height * 0.8 / b.Height)); Fit();
    Location = new Point(a.X + (a.Width - Width) / 2, a.Y + (a.Height - Height) / 2);
    var m = new ContextMenuStrip();
    m.Items.Add("Sao chép", null, (s, e) => Shot.Copy(img)); m.Items.Add("Sửa ảnh", null, (s, e) => { new Editor(Shot.Crop(img, new Rectangle(Point.Empty, img.Size))).Show(); });
    foreach (var o in new[] { 100, 75, 50, 30 }) { var v = o; m.Items.Add("Độ đậm " + v + "%", null, (s, e) => Opacity = v / 100.0); }
    m.Items.Add("Đóng", null, (s, e) => Close()); ContextMenuStrip = m;
  }
  void Fit() { ClientSize = new Size(Math.Max(40, (int)(img.Width * zoom)), Math.Max(30, (int)(img.Height * zoom))); Invalidate(); }
  protected override void OnPaint(PaintEventArgs e) { e.Graphics.InterpolationMode = zoom < 1 ? InterpolationMode.HighQualityBicubic : InterpolationMode.NearestNeighbor; e.Graphics.PixelOffsetMode = PixelOffsetMode.Half; e.Graphics.DrawImage(img, ClientRectangle); using (var p = new Pen(Ui.Brand)) e.Graphics.DrawRectangle(p, 0, 0, Width - 1, Height - 1); }
  protected override void OnMouseDown(MouseEventArgs e) { grab = e.Location; }
  protected override void OnMouseMove(MouseEventArgs e) { if (e.Button == MouseButtons.Left) Location = new Point(Left + e.X - grab.X, Top + e.Y - grab.Y); }
  protected override void OnMouseWheel(MouseEventArgs e) { zoom = Math.Max(0.1, Math.Min(5, zoom * (e.Delta > 0 ? 1.1 : 0.9))); Fit(); }
  protected override void OnMouseDoubleClick(MouseEventArgs e) { Close(); }
  protected override void OnKeyDown(KeyEventArgs e) { if (e.KeyCode == Keys.Escape) Close(); }
  protected override void Dispose(bool d) { if (d) img.Dispose(); base.Dispose(d); }
}
}
