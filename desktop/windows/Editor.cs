using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace FixNhanh {
enum Tool { Select, Pen, Marker, Line, Arrow, Rect, Ellipse, Text, Step, Blur, Cover, Crop }
class Shape {
  public Tool Kind; public List<PointF> P = new List<PointF>(); public Color C; public float W; public string Text; public int N;
  public Shape Clone() { var s = (Shape)MemberwiseClone(); s.P = new List<PointF>(P); return s; }
  public void Move(float x, float y) { for (int i = 0; i < P.Count; i++) P[i] = new PointF(P[i].X + x, P[i].Y + y); }
  public RectangleF Box { get { PointF a = P[0], b = P[P.Count - 1]; return RectangleF.FromLTRB(Math.Min(a.X, b.X), Math.Min(a.Y, b.Y), Math.Max(a.X, b.X), Math.Max(a.Y, b.Y)); } }
  float FontPx { get { return 12 + W * 4; } } float R { get { return 11 + W * 2.5f; } }
  public RectangleF Bounds {
    get {
      if (Kind == Tool.Text) using (var b = new Bitmap(1, 1)) using (var g = Graphics.FromImage(b)) using (var f = new Font("Segoe UI", FontPx, FontStyle.Bold, GraphicsUnit.Pixel)) return new RectangleF(P[0], g.MeasureString(Text, f));
      if (Kind == Tool.Step) return new RectangleF(P[0].X - R, P[0].Y - R, 2 * R, 2 * R);
      float x1 = P.Min(p => p.X), y1 = P.Min(p => p.Y), x2 = P.Max(p => p.X), y2 = P.Max(p => p.Y);
      return RectangleF.Inflate(RectangleF.FromLTRB(x1, y1, x2, y2), W + 4, W + 4);
    }
  }
  public bool Hit(PointF p) {
    if (!RectangleF.Inflate(Bounds, 4, 4).Contains(p)) return false;
    if (Kind == Tool.Text || Kind == Tool.Step || Kind == Tool.Blur || Kind == Tool.Cover) return true;
    using (var path = Path()) using (var pen = new Pen(Color.Black, Math.Max(12, W + 8))) return path.IsOutlineVisible(p, pen);
  }
  GraphicsPath Path() {
    var g = new GraphicsPath(); var b = Box;
    if (Kind == Tool.Rect || Kind == Tool.Blur || Kind == Tool.Cover) g.AddRectangle(b.Width < 1 || b.Height < 1 ? new RectangleF(b.Location, new SizeF(Math.Max(1, b.Width), Math.Max(1, b.Height))) : b);
    else if (Kind == Tool.Ellipse) g.AddEllipse(b);
    else if (P.Count == 1) g.AddLine(P[0], new PointF(P[0].X + 0.1f, P[0].Y)); else g.AddLines(P.ToArray());
    return g;
  }
  public void Draw(Graphics g, Bitmap img) {
    g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias;
    if (Kind == Tool.Blur) { Pixelate(g, img); return; }
    if (Kind == Tool.Cover) { using (var b = new SolidBrush(C)) g.FillRectangle(b, Box); return; }
    if (Kind == Tool.Text) { using (var f = new Font("Segoe UI", FontPx, FontStyle.Bold, GraphicsUnit.Pixel)) using (var b = new SolidBrush(C)) g.DrawString(Text, f, b, P[0]); return; }
    if (Kind == Tool.Step) {
      using (var b = new SolidBrush(C)) g.FillEllipse(b, Bounds);
      using (var f = new Font("Segoe UI", R * 1.1f, FontStyle.Bold, GraphicsUnit.Pixel)) using (var b = new SolidBrush(C.GetBrightness() > 0.7 ? Color.Black : Color.White)) using (var s = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center }) g.DrawString(N.ToString(), f, b, Bounds, s);
      return;
    }
    if (Kind == Tool.Arrow) { DrawArrow(g); return; }
    using (var path = Path()) using (var pen = new Pen(Kind == Tool.Marker ? Color.FromArgb(95, C) : C, Kind == Tool.Marker ? W * 4 + 8 : W) { LineJoin = LineJoin.Round, StartCap = LineCap.Round, EndCap = LineCap.Round }) g.DrawPath(pen, path);
  }
  void DrawArrow(Graphics g) {
    PointF a = P[0], b = P[P.Count - 1]; double len = Math.Sqrt((b.X - a.X) * (b.X - a.X) + (b.Y - a.Y) * (b.Y - a.Y)); if (len < 2) return;
    float ux = (float)((b.X - a.X) / len), uy = (float)((b.Y - a.Y) / len), h = Math.Min((float)len, 10 + W * 3.2f), s = h * 0.55f;
    var neck = new PointF(b.X - ux * h * 0.8f, b.Y - uy * h * 0.8f);
    using (var pen = new Pen(C, W) { StartCap = LineCap.Round }) g.DrawLine(pen, a, neck);
    using (var br = new SolidBrush(C)) g.FillPolygon(br, new[] { b, new PointF(b.X - ux * h - uy * s, b.Y - uy * h + ux * s), new PointF(b.X - ux * h + uy * s, b.Y - uy * h - ux * s) });
  }
  void Pixelate(Graphics g, Bitmap img) {
    var r = Rectangle.Intersect(Rectangle.Round(Box), new Rectangle(Point.Empty, img.Size)); if (r.Width < 2 || r.Height < 2) return;
    int c = Math.Max(12, (int)W * 4), nx = Math.Max(1, (r.Width + c - 1) / c), ny = Math.Max(1, (r.Height + c - 1) / c);
    // Lấy trung bình thật của từng ô để không còn dấu vết chữ gốc.
    using (var src = Shot.Crop(img, r)) using (var small = new Bitmap(nx, ny, PixelFormat.Format32bppArgb)) {
      var d = src.LockBits(new Rectangle(0, 0, r.Width, r.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb); var buf = new byte[d.Stride * r.Height];
      System.Runtime.InteropServices.Marshal.Copy(d.Scan0, buf, 0, buf.Length); src.UnlockBits(d);
      for (int y = 0; y < ny; y++) for (int x = 0; x < nx; x++) {
        long rr = 0, gg = 0, bb = 0, n = 0;
        for (int j = y * c; j < Math.Min(r.Height, (y + 1) * c); j++) for (int i = x * c; i < Math.Min(r.Width, (x + 1) * c); i++) { int o = j * d.Stride + i * 4; bb += buf[o]; gg += buf[o + 1]; rr += buf[o + 2]; n++; }
        small.SetPixel(x, y, Color.FromArgb((int)(rr / n), (int)(gg / n), (int)(bb / n)));
      }
      var st = g.Save(); g.SetClip(r, CombineMode.Intersect); g.InterpolationMode = InterpolationMode.NearestNeighbor; g.PixelOffsetMode = PixelOffsetMode.Half; g.SmoothingMode = SmoothingMode.None;
      g.DrawImage(small, new Rectangle(r.X, r.Y, nx * c, ny * c)); g.Restore(st);
    }
  }
}
/** Vùng vẽ: giữ ảnh gốc và danh sách nét vẽ, hoàn tác bằng cách lưu lại từng trạng thái. */
class Canvas : Control {
  class State { public Bitmap Img; public List<Shape> S; }
  public Bitmap Img; public List<Shape> Shapes = new List<Shape>(); readonly Stack<State> undo = new Stack<State>(), redo = new Stack<State>();
  public Tool Tool = Tool.Arrow; public Color Color { get; set; } public float Pen = 4; float zoom = 1; public event Action Changed;
  Shape cur, chosen; PointF last; bool moved, down; TextBox box;
  /** Khác rỗng: chỉ hiện phần này của ảnh, ảnh do nơi khác giữ. Nét vẽ vẫn theo toạ độ ảnh lớn. */
  public Rectangle View; public Action<Point, bool> EmptyDrag; public Action EmptyDouble; Point grab; bool pulling;
  public void Look(Rectangle v) { View = v; Fit(); }
  public Canvas(Bitmap b) { Img = b; SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.Selectable, true); Fit(); }
  protected override void Dispose(bool d) { if (d && View.IsEmpty) foreach (var b in undo.Concat(redo).Select(s => s.Img).Concat(new[] { Img }).Distinct().ToList()) b.Dispose(); base.Dispose(d); }
  public float Zoom { get { return zoom; } set { EndText(true); zoom = Math.Max(0.1f, Math.Min(8, value)); Fit(); Fire(); } }
  public bool CanUndo { get { return undo.Count > 0; } } public bool CanRedo { get { return redo.Count > 0; } }
  void Fit() { if (!View.IsEmpty) { Size = View.Size; Invalidate(); return; } Size = new Size(Math.Max(1, (int)(Img.Width * zoom)), Math.Max(1, (int)(Img.Height * zoom))); Invalidate(); }
  void Fire() { if (Changed != null) Changed(); }
  State Snap() { return new State { Img = Img, S = Shapes.Select(s => s.Clone()).ToList() }; }
  public void Push() { undo.Push(Snap()); redo.Clear(); }
  void Set(State s) { Img = s.Img; Shapes = s.S; chosen = null; Fit(); Fire(); }
  public void Undo() { EndText(true); if (undo.Count > 0) { redo.Push(Snap()); Set(undo.Pop()); } }
  public void Redo() { EndText(true); if (redo.Count > 0) { undo.Push(Snap()); Set(redo.Pop()); } }
  public void DeleteChosen() { if (chosen == null) return; Push(); Shapes.Remove(chosen); chosen = null; Invalidate(); Fire(); }
  public void Restyle() { if (chosen == null) return; Push(); chosen.C = Color; chosen.W = Pen; Invalidate(); Fire(); }
  public void SetTool(Tool t) { EndText(true); Tool = t; if (t != Tool.Select) chosen = null; Cursor = t == Tool.Select ? Cursors.Default : t == Tool.Text ? Cursors.IBeam : Cursors.Cross; Invalidate(); }
  public Bitmap Render() {
    EndText(true); var v = View.IsEmpty ? new Rectangle(Point.Empty, Img.Size) : View; var b = new Bitmap(v.Width, v.Height, PixelFormat.Format32bppPArgb);
    using (var g = Graphics.FromImage(b)) { g.TranslateTransform(-v.X, -v.Y); g.DrawImage(Img, 0, 0, Img.Width, Img.Height); foreach (var s in Shapes) s.Draw(g, Img); }
    return b;
  }
  public void DoCrop(Rectangle r) {
    r.Intersect(new Rectangle(Point.Empty, Img.Size)); if (r.Width < 3 || r.Height < 3) return;
    Push(); Img = Shot.Crop(Img, r); foreach (var s in Shapes) s.Move(-r.X, -r.Y); Fit(); Fire();
  }
  public void Shrink(double k) {
    var b = new Bitmap(Math.Max(1, (int)Math.Round(Img.Width * k)), Math.Max(1, (int)Math.Round(Img.Height * k)), PixelFormat.Format32bppPArgb);
    using (var all = Render()) using (var g = Graphics.FromImage(b)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.Half; g.DrawImage(all, 0, 0, b.Width, b.Height); }
    Push(); Img = b; Shapes = new List<Shape>(); Fit(); Fire();
  }
  PointF At(MouseEventArgs e) { return new PointF(e.X / zoom + View.X, e.Y / zoom + View.Y); }
  protected override void OnMouseDown(MouseEventArgs e) {
    bool typing = box != null; Focus(); EndText(true); if (e.Button != MouseButtons.Left) return; var p = last = At(e); moved = false; down = true;
    if (Tool == Tool.Select) { chosen = Enumerable.Reverse(Shapes).FirstOrDefault(s => s.Hit(p)); if (chosen != null) Color = chosen.C; pulling = chosen == null && EmptyDrag != null; if (pulling) { grab = PointToScreen(e.Location); EmptyDrag(Point.Empty, true); } Invalidate(); return; }
    if (Tool == Tool.Text) { if (!typing) StartText(p); return; }
    if (Tool == Tool.Step) { Push(); Shapes.Add(new Shape { Kind = Tool.Step, C = Color, W = Pen, P = { p }, N = Shapes.Where(s => s.Kind == Tool.Step).Select(s => s.N).DefaultIfEmpty(0).Max() + 1 }); Invalidate(); Fire(); return; }
    cur = new Shape { Kind = Tool, C = Color, W = Pen, P = { p } };
  }
  protected override void OnMouseMove(MouseEventArgs e) {
    if (!down) return; var p = At(e);
    if (pulling) { var q = PointToScreen(e.Location); EmptyDrag(new Point(q.X - grab.X, q.Y - grab.Y), false); return; }
    if (Tool == Tool.Select && chosen != null) { if (!moved) { Push(); moved = true; } chosen.Move(p.X - last.X, p.Y - last.Y); last = p; Invalidate(); return; }
    if (cur == null) return;
    if (Tool == Tool.Pen || Tool == Tool.Marker) cur.P.Add(p);
    else {
      var a = cur.P[0];
      if ((ModifierKeys & Keys.Shift) != 0) { // Giữ Shift: hình vuông, tròn đều, đường thẳng ngang dọc chéo.
        float dx = p.X - a.X, dy = p.Y - a.Y;
        if (Tool == Tool.Line || Tool == Tool.Arrow) { double an = Math.Round(Math.Atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), l = Math.Sqrt(dx * dx + dy * dy); p = new PointF(a.X + (float)(Math.Cos(an) * l), a.Y + (float)(Math.Sin(an) * l)); }
        else { float m = Math.Max(Math.Abs(dx), Math.Abs(dy)); p = new PointF(a.X + (dx < 0 ? -m : m), a.Y + (dy < 0 ? -m : m)); }
      }
      if (cur.P.Count == 1) cur.P.Add(p); else cur.P[1] = p;
    }
    Invalidate();
  }
  protected override void OnMouseUp(MouseEventArgs e) {
    if (!down || e.Button != MouseButtons.Left) return; down = pulling = false;
    if (cur == null) { if (moved) Fire(); return; } var s = cur; cur = null;
    if (Tool == Tool.Crop) { if (s.P.Count > 1) DoCrop(Rectangle.Round(s.Box)); Invalidate(); return; }
    if (s.P.Count > 1 || Tool == Tool.Pen) { Push(); Shapes.Add(s); Fire(); } Invalidate();
  }
  protected override void OnMouseDoubleClick(MouseEventArgs e) {
    if (Tool == Tool.Select && chosen == null && EmptyDouble != null) { EmptyDouble(); return; }
    if (Tool != Tool.Select || chosen == null || chosen.Kind != Tool.Text) return;
    var t = chosen; Push(); Shapes.Remove(t); chosen = null; Color = t.C; Pen = t.W; StartText(t.P[0]); box.Text = t.Text; box.SelectAll();
  }
  void StartText(PointF p) {
    box = new TextBox { Multiline = true, BorderStyle = BorderStyle.FixedSingle, Location = new Point((int)((p.X - View.X) * zoom), (int)((p.Y - View.Y) * zoom)), Font = new Font("Segoe UI", Math.Max(9, (12 + Pen * 4) * zoom), FontStyle.Bold, GraphicsUnit.Pixel), ForeColor = Color, AcceptsReturn = true, Tag = p };
    if (Color.GetBrightness() > 0.8) box.BackColor = Color.FromArgb(60, 60, 60);
    Action grow = () => { var z = TextRenderer.MeasureText(box.Text + "WW\n", box.Font); box.Size = new Size(Math.Max(Ui.Px(120), z.Width), z.Height); };
    box.TextChanged += (s, e) => grow(); grow(); Controls.Add(box); box.Focus();
    box.KeyDown += (s, e) => { if (e.KeyCode == Keys.Escape) { EndText(false); e.Handled = e.SuppressKeyPress = true; } else if (e.KeyCode == Keys.Enter && e.Control) { EndText(true); e.Handled = e.SuppressKeyPress = true; } };
  }
  public void EndText(bool keep) {
    if (box == null) return; var b = box; box = null; var t = b.Text.TrimEnd();
    if (keep && t != "") { Push(); Shapes.Add(new Shape { Kind = Tool.Text, C = b.ForeColor, W = Pen, Text = t, P = { (PointF)b.Tag } }); }
    Controls.Remove(b); b.Dispose(); Invalidate(); Fire();
  }
  public bool Typing { get { return box != null; } }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; g.Clear(Color.White); g.ScaleTransform(zoom, zoom); g.TranslateTransform(-View.X, -View.Y);
    g.InterpolationMode = zoom < 1 ? InterpolationMode.HighQualityBilinear : InterpolationMode.NearestNeighbor; g.PixelOffsetMode = PixelOffsetMode.Half;
    if (View.IsEmpty) g.DrawImage(Img, 0, 0, Img.Width, Img.Height); else g.DrawImage(Img, View, View, GraphicsUnit.Pixel); g.PixelOffsetMode = PixelOffsetMode.Default;
    foreach (var s in Shapes) s.Draw(g, Img);
    if (cur != null && Tool != Tool.Crop && (cur.P.Count > 1 || Tool == Tool.Pen)) cur.Draw(g, Img);
    if (cur != null && Tool == Tool.Crop && cur.P.Count > 1) using (var r = new Region(new RectangleF(0, 0, Img.Width, Img.Height))) using (var b = new SolidBrush(Color.FromArgb(130, 10, 18, 36))) using (var p = new Pen(Ui.Brand, 2 / zoom)) { r.Exclude(cur.Box); g.FillRegion(b, r); g.DrawRectangle(p, cur.Box.X, cur.Box.Y, cur.Box.Width, cur.Box.Height); }
    if (chosen != null) using (var p = new Pen(Ui.Brand, 1.5f / zoom) { DashStyle = DashStyle.Dash }) { var b = chosen.Bounds; g.DrawRectangle(p, b.X, b.Y, b.Width, b.Height); }
  }
}
class Editor : Form {
  public readonly Canvas Pad; readonly Panel view; readonly ToolStrip side, top; readonly StatusStrip foot; readonly ToolStripStatusLabel info, state; readonly List<ToolStripButton> tools = new List<ToolStripButton>();
  ToolStripButton undo, redo, link; ToolStripDropDownButton width; bool dirty; readonly string saved;
  public static readonly Color[] Palette = { Color.FromArgb(230, 57, 70), Color.FromArgb(255, 183, 3), Color.FromArgb(42, 157, 90), Color.FromArgb(37, 99, 196), Color.FromArgb(123, 63, 178), Color.Black, Color.White };

  public static Image Glyph(string s, Color c, int size = 20) {
    int n = Ui.Px(size); var b = new Bitmap(n, n);
    using (var g = Graphics.FromImage(b)) using (var f = new Font(s[0] >= 0xE000 ? "Segoe MDL2 Assets" : "Segoe UI Symbol", n * 0.8f, GraphicsUnit.Pixel)) using (var br = new SolidBrush(c)) using (var sf = new StringFormat(StringFormat.GenericTypographic) { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center }) {
      g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias; g.DrawString(s, f, br, new RectangleF(0, 0, n, n), sf); }
    return b;
  }
  public static Image Swatch(Color c) { int n = Ui.Px(18); var b = new Bitmap(n, n); using (var g = Graphics.FromImage(b)) using (var br = new SolidBrush(c)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.FillEllipse(br, 1, 1, n - 3, n - 3); g.DrawEllipse(Pens.Gray, 1, 1, n - 3, n - 3); } return b; }
  public static readonly Color Ink = Color.FromArgb(28, 42, 72);

  public Editor(Bitmap img, string savedPath = null, List<Shape> shapes = null) {
    saved = savedPath; Text = "FixNhanh Chụp"; Icon = Ui.AppIcon; Font = new Font("Segoe UI", 9f); KeyPreview = true; BackColor = Color.FromArgb(232, 238, 248); AutoScaleMode = AutoScaleMode.None;
    Pad = new Canvas(img) { Color = Color.FromArgb(Config.Now.Color), Pen = Config.Now.Width }; if (shapes != null) Pad.Shapes = shapes;
    view = new Panel { Dock = DockStyle.Fill, AutoScroll = true, BackColor = Color.FromArgb(214, 223, 238) }; view.Controls.Add(Pad); view.Resize += (s, e) => Center();
    side = Strip(DockStyle.Left); side.LayoutStyle = ToolStripLayoutStyle.VerticalStackWithOverflow;
    AddTool(Tool.Select, "\uE7C2", "Chọn, di chuyển", "V"); AddTool(Tool.Pen, "\uE70F", "Bút", "P"); AddTool(Tool.Marker, "\uE7E6", "Tô sáng", "H"); AddTool(Tool.Arrow, "\u2197", "Mũi tên", "A"); AddTool(Tool.Line, "\u2571", "Đường thẳng", "L");
    AddTool(Tool.Rect, "\u25AD", "Khung chữ nhật", "R"); AddTool(Tool.Ellipse, "\u25EF", "Khung tròn", "O"); AddTool(Tool.Text, "\uE8D2", "Chữ", "T"); AddTool(Tool.Step, "\u2460", "Đánh số", "N"); AddTool(Tool.Blur, "\u2593", "Làm mờ", "B"); AddTool(Tool.Cover, "\u25A0", "Che kín", "K"); AddTool(Tool.Crop, "\uE7A8", "Cắt ảnh", "C");
    top = Strip(DockStyle.Top);
    undo = Act("\uE7A7", null, "Hoàn tác (Ctrl+Z)", () => Pad.Undo()); redo = Act("\uE7A6", null, "Làm lại (Ctrl+Y)", () => Pad.Redo()); top.Items.Add(new ToolStripSeparator());
    foreach (var c in Palette) { var k = c; var b = new ToolStripButton(Swatch(k)) { ToolTipText = Overlay.Hex(k), AccessibleName = "Màu " + Overlay.Hex(k), Tag = k, ImageScaling = ToolStripItemImageScaling.None }; b.Click += (s, e) => SetColor(k); top.Items.Add(b); }
    Act("\uE790", null, "Màu khác", () => { using (var d = new ColorDialog { Color = Pad.Color, FullOpen = true }) if (d.ShowDialog(this) == DialogResult.OK) SetColor(d.Color); });
    width = new ToolStripDropDownButton("Nét " + Config.Now.Width) { ToolTipText = "Độ dày nét và cỡ chữ" }; foreach (var n in new[] { 2, 4, 6, 9, 14, 20 }) { var v = n; width.DropDownItems.Add(v + "", null, (s, e) => { Pad.Pen = Config.Now.Width = v; width.Text = "Nét " + v; Pad.Restyle(); }); } top.Items.Add(width);
    var more = new ToolStripDropDownButton("Ảnh"); foreach (var k in new[] { 75, 50, 25 }) { var v = k; more.DropDownItems.Add("Thu nhỏ còn " + v + "%", null, (s, e) => Pad.Shrink(v / 100.0)); }
    more.DropDownItems.Add("Xem 100%", null, (s, e) => Pad.Zoom = 1); more.DropDownItems.Add("Xem vừa cửa sổ", null, (s, e) => FitView()); top.Items.Add(more); top.Items.Add(new ToolStripSeparator());
    Act("\uE8C8", "Sao chép", "Sao chép ảnh (Ctrl+C)", CopyOut); Act("\uE74E", "Lưu", "Lưu thành file (Ctrl+S)", SaveAs); Act("\uE718", "Ghim", "Ghim nổi trên màn hình", () => { new Pin(Pad.Render()).Show(); });
    link = Act("\uE71B", "Gửi lấy link", "Gửi lên web và chép link (Ctrl+L)", SendOut); link.ForeColor = Color.White; link.BackColor = Ui.Brand; link.Image = Glyph("\uE71B", Color.White); link.Padding = new Padding(Ui.Px(6), 0, Ui.Px(6), 0);
    foot = new StatusStrip { SizingGrip = true, BackColor = Color.White, Font = Font }; info = new ToolStripStatusLabel(); state = new ToolStripStatusLabel { Spring = true, TextAlign = ContentAlignment.MiddleRight }; foot.Items.Add(info); foot.Items.Add(state);
    Controls.Add(view); Controls.Add(side); Controls.Add(top); Controls.Add(foot);
    Pad.Changed += () => { dirty = true; Sync(); };
    var a = Screen.FromPoint(Cursor.Position).WorkingArea; StartPosition = FormStartPosition.Manual; MinimumSize = new Size(Ui.Px(640), Ui.Px(480));
    Size = new Size(Math.Min(a.Width, Math.Max(Ui.Px(1000), img.Width + Ui.Px(230))), Math.Min(a.Height, Math.Max(Ui.Px(620), img.Height + Ui.Px(170)))); Location = new Point(a.X + (a.Width - Width) / 2, a.Y + (a.Height - Height) / 2);
    Choose(Tool.Arrow); Sync(); dirty = false; FitView(true);
    if (saved != null) state.Text = "Đã lưu: " + saved;
  }
  ToolStrip Strip(DockStyle d) { return new ToolStrip { Dock = d, GripStyle = ToolStripGripStyle.Hidden, BackColor = Color.White, RenderMode = ToolStripRenderMode.System, ImageScalingSize = new Size(Ui.Px(20), Ui.Px(20)), Padding = new Padding(Ui.Px(5)), Font = Font }; }
  void AddTool(Tool t, string glyph, string name, string key) {
    var b = new ToolStripButton(name, Glyph(glyph, Ink)) { ToolTipText = name + " (" + key + ")", Tag = t, TextAlign = ContentAlignment.MiddleLeft, ImageAlign = ContentAlignment.MiddleLeft, ImageScaling = ToolStripItemImageScaling.None, Padding = new Padding(Ui.Px(3)) };
    b.Click += (s, e) => Choose(t); tools.Add(b); side.Items.Add(b);
  }
  ToolStripButton Act(string glyph, string text, string tip, Action run) { var b = new ToolStripButton(text, Glyph(glyph, Ink)) { ToolTipText = tip, AccessibleName = tip, DisplayStyle = text == null ? ToolStripItemDisplayStyle.Image : ToolStripItemDisplayStyle.ImageAndText, ImageScaling = ToolStripItemImageScaling.None }; b.Click += (s, e) => Try(run); top.Items.Add(b); return b; }
  void Try(Action a) { try { a(); } catch (Exception e) { state.Text = e.Message; } }
  public void Choose(Tool t) { Pad.SetTool(t); foreach (var b in tools) b.Checked = (Tool)b.Tag == t; }
  void SetColor(Color c) { Pad.Color = c; Config.Now.Color = c.ToArgb(); Pad.Restyle(); Sync(); }
  void Sync() {
    undo.Enabled = Pad.CanUndo; redo.Enabled = Pad.CanRedo; info.Text = Pad.Img.Width + " × " + Pad.Img.Height + "   " + Math.Round(Pad.Zoom * 100) + "%";
    foreach (ToolStripItem i in top.Items) if (i.Tag is Color) ((ToolStripButton)i).Checked = ((Color)i.Tag).ToArgb() == Pad.Color.ToArgb();
    Center();
  }
  void Center() { var o = view.AutoScrollPosition; Pad.Location = new Point(o.X + Math.Max(0, (view.ClientSize.Width - Pad.Width) / 2), o.Y + Math.Max(0, (view.ClientSize.Height - Pad.Height) / 2)); }
  void FitView(bool first = false) { var z = Math.Min((float)view.ClientSize.Width / Pad.Img.Width, (float)view.ClientSize.Height / Pad.Img.Height); var was = dirty; Pad.Zoom = first && z < 0.35f ? Math.Min(1, (float)view.ClientSize.Width / Pad.Img.Width) : Math.Min(1, z); dirty = was; }
  void CopyOut() { using (var b = Pad.Render()) Shot.Copy(b); dirty = false; state.Text = "Đã sao chép. Dán bằng Ctrl+V ở nơi bạn cần."; }
  void SaveAs() {
    Pad.EndText(true); var c = Config.Now; Directory.CreateDirectory(c.Folder);
    using (var d = new SaveFileDialog { InitialDirectory = c.Folder, FileName = Shot.NewName(c.Format), Filter = "Ảnh PNG|*.png|Ảnh JPG|*.jpg", FilterIndex = c.Format == "jpg" ? 2 : 1 }) {
      if (d.ShowDialog(this) != DialogResult.OK) return; var jpg = d.FileName.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase) || d.FileName.EndsWith(".jpeg", StringComparison.OrdinalIgnoreCase);
      using (var b = Pad.Render()) File.WriteAllBytes(d.FileName, Shot.Encode(b, jpg ? "jpg" : "png", c.Quality)); dirty = false; state.Text = "Đã lưu: " + d.FileName;
    }
  }
  async void SendOut() {
    link.Enabled = false; state.Text = "Đang gửi...";
    try {
      byte[] data; var c = Config.Now; using (var b = Pad.Render()) data = Shot.Encode(b, c.Format, c.Quality);
      var k = await Api.UploadAsync(Shot.NewName(c.Format), data, c.Format == "jpg" ? "image/jpeg" : "image/png", null, p => { try { BeginInvoke((Action)(() => state.Text = "Đang gửi " + p + "%")); } catch (InvalidOperationException) { } });
      Tray.Sent(k); dirty = false; if (!IsDisposed) state.Text = "Đã chép link: " + k.Url;
    } catch (Exception e) { if (!IsDisposed) { state.Text = "Chưa gửi được"; Ui.Error(e.Message + (e is ApiError && ((ApiError)e).Status == 401 ? "\n\nMở Cài đặt từ biểu tượng cạnh đồng hồ để đăng nhập." : "")); } }
    finally { if (!IsDisposed) link.Enabled = true; }
  }
  protected override bool ProcessCmdKey(ref Message m, Keys k) {
    if (Pad.Typing) return base.ProcessCmdKey(ref m, k);
    switch (k) {
      case Keys.Control | Keys.Z: Pad.Undo(); return true; case Keys.Control | Keys.Y: case Keys.Control | Keys.Shift | Keys.Z: Pad.Redo(); return true;
      case Keys.Control | Keys.C: Try(CopyOut); return true; case Keys.Control | Keys.S: Try(SaveAs); return true; case Keys.Control | Keys.L: if (link.Enabled) SendOut(); return true;
      case Keys.Delete: Pad.DeleteChosen(); return true; case Keys.Control | Keys.D0: Pad.Zoom = 1; return true; case Keys.Escape: Close(); return true;
      case Keys.Control | Keys.Oemplus: Pad.Zoom *= 1.25f; return true; case Keys.Control | Keys.OemMinus: Pad.Zoom /= 1.25f; return true;
    }
    if ((k & Keys.Modifiers) == 0) foreach (var b in tools) if (b.ToolTipText.EndsWith("(" + k + ")")) { Choose((Tool)b.Tag); return true; }
    return base.ProcessCmdKey(ref m, k);
  }
  protected override void OnMouseWheel(MouseEventArgs e) { if ((ModifierKeys & Keys.Control) != 0) { var was = dirty; Pad.Zoom *= e.Delta > 0 ? 1.15f : 1 / 1.15f; dirty = was; } else base.OnMouseWheel(e); }
  protected override void OnFormClosing(FormClosingEventArgs e) {
    base.OnFormClosing(e); Pad.EndText(true);
    if (dirty && e.CloseReason == CloseReason.UserClosing && Pad.Shapes.Count > 0 && !Ui.Ask("Bạn chưa sao chép, lưu hay gửi phần đã sửa. Vẫn đóng?")) e.Cancel = true; else try { Config.Now.Save(); } catch { }
  }
}
}
