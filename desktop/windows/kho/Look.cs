using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Màu, biểu tượng và các ô tự vẽ của app Kho. */
static class Skin {
  public static readonly Color Line = Color.FromArgb(222, 230, 245), Tint = Color.FromArgb(232, 239, 252), Hover = Color.FromArgb(218, 229, 250), Pick = Color.FromArgb(214, 227, 251), Ink = Color.FromArgb(28, 42, 72), Mute = Color.FromArgb(82, 96, 126), Pale = Color.FromArgb(150, 162, 186);
  /** Phông biểu tượng có sẵn của Windows 11 hoặc 10; máy không có thì nút chỉ hiện chữ. */
  static readonly string face = new[] { "Segoe Fluent Icons", "Segoe MDL2 Assets" }.FirstOrDefault(n => { using (var f = new Font(n, 10)) return f.Name == n; });
  public const string Up = "\uE898", Down = "\uE896", Folder = "\uE8F4", Link = "\uE71B", Name = "\uE8AC", Bin = "\uE74D", Again = "\uE72C", Plus = "\uE710", Gear = "\uE713", Search = "\uE721", Open = "\uE838", Box = "\uE8B7", Eye = "\uE8A1", Back = "\uE72B", Fore = "\uE72A", Tiles = "\uECA5", Lines = "\uEA37", Paper = "\uE7C3";
  public static bool Icons { get { return face != null; } }
  public static void Glyph(Graphics g, string s, Rectangle r, int px, Color c) {
    if (face == null || s == null) return; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
    using (var f = new Font(face, Ui.Px(px), GraphicsUnit.Pixel)) using (var b = new SolidBrush(c)) using (var m = new StringFormat(StringFormat.GenericTypographic) { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center }) g.DrawString(s, f, b, r, m);
  }
  /** Ô chọn cao bằng ô chữ, dòng đang chọn xanh nhạt. */
  public static void Dress(ComboBox c) {
    c.DrawMode = DrawMode.OwnerDrawFixed; c.ItemHeight = Ui.Px(27); c.DrawItem += (s, e) => { bool on = (e.State & DrawItemState.Selected) != 0 && (e.State & DrawItemState.ComboBoxEdit) == 0; using (var b = new SolidBrush(on ? Tint : Color.White)) e.Graphics.FillRectangle(b, e.Bounds); if (e.Index < 0) return;
      var r = e.Bounds; r.X += Ui.Px(6); r.Width -= Ui.Px(6); TextRenderer.DrawText(e.Graphics, c.GetItemText(c.Items[e.Index]), c.Font, r, c.Enabled ? Ink : Pale, TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding); if ((e.State & DrawItemState.ComboBoxEdit) != 0 && c.Focused) ControlPaint.DrawFocusRectangle(e.Graphics, e.Bounds); };
  }
  public static GraphicsPath Round(RectangleF r, float d) { var p = new GraphicsPath(); d = Math.Max(1, Math.Min(d, Math.Min(r.Width, r.Height))); p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90); p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90); p.CloseFigure(); return p; }
  public static void Fill(Graphics g, Rectangle r, int radius, Color c) { if (r.Width < 1 || r.Height < 1) return; g.SmoothingMode = SmoothingMode.AntiAlias; using (var p = Round(new RectangleF(r.X, r.Y, r.Width - 1, r.Height - 1), Ui.Px(radius) * 2)) using (var b = new SolidBrush(c)) g.FillPath(b, p); }
  public static void Edge(Graphics g, Rectangle r, int radius, Color c, bool dash = false) { if (r.Width < 3 || r.Height < 3) return; g.SmoothingMode = SmoothingMode.AntiAlias; using (var p = Round(new RectangleF(r.X + .5f, r.Y + .5f, r.Width - 2, r.Height - 2), Ui.Px(radius) * 2)) using (var b = new Pen(c, dash ? Ui.Px(1) + .4f : Math.Max(1, Ui.Px(1)))) { if (dash) b.DashPattern = new[] { 4f, 3f }; g.DrawPath(b, p); } }
  /** Đặt biểu tượng nhỏ vào ô cao hơn, để dòng trong danh sách thoáng. */
  public static Bitmap Tall(Image i, Size s) { var b = new Bitmap(s.Width, s.Height); int n = Ui.Px(16); using (i) using (var g = Graphics.FromImage(b)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.HighQuality; g.DrawImage(i, new Rectangle(s.Width - n - Ui.Px(2), (s.Height - n) / 2, n, n)); } return b; }
}
/** Nút bo góc, có biểu tượng, đổi màu khi rê chuột và mờ hẳn khi chưa dùng được. */
class Pill : Button {
  /** Màu biểu tượng, bỏ trống thì theo màu chung. */ public Color Tone = Color.Empty;
  bool hot, held; string icon; public string Icon { get { return icon; } set { icon = Skin.Icons ? value : null; } }
  bool small; /** Chỉ hiện biểu tượng, khi cửa sổ hẹp. */ public bool Small { get { return small; } set { value &= icon != null; if (small == value) return; small = value; if (Parent != null) Parent.PerformLayout(this, "PreferredSize"); Invalidate(); } }
  public int WidthIf(bool s) { bool was = small; small = s; int w = GetPreferredSize(Size.Empty).Width; small = was; return w; }
  public Pill() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true); }
  int Room { get { return icon == null || Text == "" || small ? 0 : Ui.Px(22); } }
  public override Size GetPreferredSize(Size s) { var z = base.GetPreferredSize(s); z.Width += Room; if (small) z.Width = z.Height; return z; }
  protected override void OnMouseEnter(EventArgs e) { hot = true; Invalidate(); base.OnMouseEnter(e); } protected override void OnMouseLeave(EventArgs e) { hot = held = false; Invalidate(); base.OnMouseLeave(e); }
  protected override void OnMouseDown(MouseEventArgs e) { held = true; Invalidate(); base.OnMouseDown(e); } protected override void OnMouseUp(MouseEventArgs e) { held = false; Invalidate(); base.OnMouseUp(e); }
  protected override void OnEnabledChanged(EventArgs e) { hot = held = false; Cursor = Enabled ? Cursors.Hand : Cursors.Default; Invalidate(); base.OnEnabledChanged(e); }
  protected override void OnPaint(PaintEventArgs e) {
    if (SystemInformation.HighContrast) { base.OnPaint(e); return; } var g = e.Graphics; var back = Parent == null ? Color.White : Parent.BackColor; g.Clear(back); bool main = BackColor == Ui.Brand; var r = ClientRectangle;
    var c = !Enabled ? Color.FromArgb(246, 248, 252) : main ? held ? Color.FromArgb(24, 72, 152) : hot ? Color.FromArgb(30, 85, 174) : BackColor : held ? Skin.Pick : hot ? Skin.Hover : BackColor; Skin.Fill(g, r, 6, c); var ink = Enabled ? ForeColor : Skin.Pale;
    if (Focused && ShowFocusCues) Skin.Edge(g, main ? Rectangle.Inflate(r, -Ui.Px(2), -Ui.Px(2)) : r, main ? 4 : 6, main ? Color.White : Ui.Brand);
    if (small || Text == "") { Skin.Glyph(g, icon, r, 16, Enabled && !main ? Tone.IsEmpty ? Ui.Brand : Tone : ink); return; } var z = TextRenderer.MeasureText(g, Text, Font, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix); int x = Math.Max(Ui.Px(4), (r.Width - z.Width - Room) / 2);
    if (icon != null) Skin.Glyph(g, icon, new Rectangle(x, 0, Ui.Px(16), r.Height), 15, Enabled && !main ? Tone.IsEmpty ? Ui.Brand : Tone : ink);
    TextRenderer.DrawText(g, Text, Font, new Rectangle(x + Room, 0, r.Width - x - Room, r.Height), ink, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
  }
}
/** Thanh mảnh cho dung lượng và tiến độ. Gần đầy thì đổi sang đỏ nếu bật Warn. */
class Meter : Control {
  int v; public int Maximum = 1000; public bool Warn; public int Value { get { return v; } set { value = Math.Max(0, Math.Min(Maximum, value)); if (v == value) return; v = value; AccessibleDescription = v * 100 / Maximum + "%"; Invalidate(); } }
  public Meter() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true); SetStyle(ControlStyles.Selectable, false); AccessibleRole = AccessibleRole.ProgressBar; Height = Ui.Px(6); }
  protected override void OnPaint(PaintEventArgs e) { var r = ClientRectangle; Skin.Fill(e.Graphics, r, 3, Color.FromArgb(214, 224, 243)); if (v > 0) Skin.Fill(e.Graphics, new Rectangle(0, 0, Math.Max(r.Height, (int)((long)r.Width * v / Maximum)), r.Height), 3, Warn && v >= Maximum * 9 / 10 ? Color.FromArgb(178, 34, 52) : Ui.Brand); }
}
/** Khung bo góc quanh ô chữ, sáng viền khi đang gõ. Có thể kèm biểu tượng bên trái. */
class Field : Panel {
  readonly TextBox t; readonly string icon; public int Tail;
  public Field(TextBox box, string glyph = null) {
    t = box; icon = Skin.Icons ? glyph : null; SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true); Cursor = Cursors.IBeam; Margin = t.Margin; Size = new Size(t.Width, Ui.Px(34)); t.BorderStyle = BorderStyle.None; Controls.Add(t); Color(); Click += (s, e) => t.Focus();
    t.GotFocus += (s, e) => Invalidate(); t.LostFocus += (s, e) => Invalidate(); t.EnabledChanged += (s, e) => Color(); t.ReadOnlyChanged += (s, e) => Color();
  }
  void Color() { t.BackColor = BackColor = t.ReadOnly || !t.Enabled ? System.Drawing.Color.FromArgb(247, 249, 253) : System.Drawing.Color.White; }
  protected override void OnLayout(LayoutEventArgs e) { base.OnLayout(e); int x = Ui.Px(icon != null ? 32 : 10); t.SetBounds(x, (Height - t.Height) / 2, Math.Max(10, Width - x - Ui.Px(10) - Tail), t.Height); }
  protected override void OnPaint(PaintEventArgs e) { var g = e.Graphics; g.Clear(Parent.BackColor); Skin.Fill(g, ClientRectangle, 6, BackColor); Skin.Edge(g, ClientRectangle, 6, t.Focused ? Ui.Brand : System.Drawing.Color.FromArgb(190, 203, 228)); Skin.Glyph(g, icon, new Rectangle(Ui.Px(8), 0, Ui.Px(18), Height), 14, Skin.Mute); }
}
/** Dấu hiệu của app, vẽ thẳng nên nét ở mọi cỡ màn hình. */
class Logo : Control {
  public Logo(int n) { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.SupportsTransparentBackColor, true); SetStyle(ControlStyles.Selectable, false); Size = new Size(Ui.Px(n), Ui.Px(n)); Anchor = AnchorStyles.None; }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; g.Clear(Parent.BackColor); g.SmoothingMode = SmoothingMode.AntiAlias; float n = Width - 1; Action<float, float, float, float, float, Color> bar = (x, y, w, h, d, c) => { using (var p = Skin.Round(new RectangleF(x * n, y * n, w * n, h * n), d * n)) using (var b = new SolidBrush(c)) g.FillPath(b, p); };
    bar(0, 0, 1, 1, .44f, Ui.Brand); bar(.28f, .2f, .58f, .16f, .16f, Color.White); bar(.21f, .42f, .46f, .16f, .16f, Ui.Mark); bar(.14f, .64f, .28f, .16f, .16f, Color.White);
  }
}
/** Khung thay cho danh sách khi chưa có gì để hiện; cũng nhận file kéo vào. */
class EmptyView : Control {
  public string Icon, Note = ""; bool zone, hot; public bool Zone { get { return zone; } set { zone = value; Invalidate(); } } public bool Hot { get { return hot; } set { if (hot != value) { hot = value; Invalidate(); } } }
  public EmptyView() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true); SetStyle(ControlStyles.Selectable, false); BackColor = Color.White; }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; g.Clear(BackColor); var r = Rectangle.Inflate(ClientRectangle, -Ui.Px(12), -Ui.Px(8)); if (zone) { if (hot) Skin.Fill(g, r, 10, Skin.Tint); Skin.Edge(g, r, 10, hot ? Ui.Brand : Color.FromArgb(200, 212, 235), true); }
    var f = TextFormatFlags.HorizontalCenter | TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix; int w = Math.Min(Ui.Px(420), r.Width - Ui.Px(24)); if (w < 20) return;
    using (var big = new Font(Font.FontFamily, 12.5f, FontStyle.Bold)) {
      int a = TextRenderer.MeasureText(g, Text, big, new Size(w, 0), f).Height, b = Note == "" ? 0 : TextRenderer.MeasureText(g, Note, Font, new Size(w, 0), f).Height, ic = Skin.Icons && r.Height > Ui.Px(170) ? Ui.Px(84) : 0, x = r.X + (r.Width - w) / 2, y = r.Y + Math.Max(0, (r.Height - ic - a - Ui.Px(6) - b) * 45 / 100);
      if (ic > 0) { int d = Ui.Px(68); var c = new Rectangle(r.X + (r.Width - d) / 2, y, d, d); g.SmoothingMode = SmoothingMode.AntiAlias; using (var p = new SolidBrush(hot ? Color.White : Skin.Tint)) g.FillEllipse(p, c); Skin.Glyph(g, Icon, c, 28, Ui.Brand); }
      TextRenderer.DrawText(g, Text, big, new Rectangle(x, y + ic, w, a), Skin.Ink, f); if (b > 0) TextRenderer.DrawText(g, Note, Font, new Rectangle(x, y + ic + a + Ui.Px(6), w, b), Skin.Mute, f);
    }
  }
}
/** Menu nền trắng, dòng đang chọn xanh nhạt, hợp với phần còn lại. */
class MenuLook : ToolStripProfessionalRenderer {
  class Colors : ProfessionalColorTable {
    public override Color MenuItemSelected { get { return Skin.Tint; } } public override Color MenuItemBorder { get { return Skin.Tint; } } public override Color MenuItemSelectedGradientBegin { get { return Skin.Tint; } } public override Color MenuItemSelectedGradientEnd { get { return Skin.Tint; } }
    public override Color MenuItemPressedGradientBegin { get { return Skin.Tint; } } public override Color MenuItemPressedGradientMiddle { get { return Skin.Tint; } } public override Color MenuItemPressedGradientEnd { get { return Skin.Tint; } } public override Color MenuBorder { get { return Color.FromArgb(200, 212, 235); } }
    public override Color ToolStripDropDownBackground { get { return Color.White; } } public override Color ImageMarginGradientBegin { get { return Color.White; } } public override Color ImageMarginGradientMiddle { get { return Color.White; } } public override Color ImageMarginGradientEnd { get { return Color.White; } }
    public override Color SeparatorDark { get { return Skin.Line; } } public override Color SeparatorLight { get { return Color.White; } } public override Color MenuStripGradientBegin { get { return Color.White; } } public override Color MenuStripGradientEnd { get { return Color.White; } } public override Color CheckBackground { get { return Skin.Pick; } } public override Color CheckSelectedBackground { get { return Skin.Pick; } } public override Color ButtonSelectedBorder { get { return Skin.Pick; } }
  }
  public MenuLook() : base(new Colors()) { RoundedEdges = false; }
  protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e) { e.TextColor = e.Item.Enabled ? Skin.Ink : Skin.Pale; base.OnRenderItemText(e); }
}
}
