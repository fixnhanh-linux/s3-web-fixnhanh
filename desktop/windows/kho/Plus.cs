using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
partial class KhoForm {
  /* ---- Lùi, tới ---- */
  readonly List<KeyValuePair<string, string>> trail = new List<KeyValuePair<string, string>>(); int trailAt = -1; bool walking; Button prev, next1; string pickNext;
  void Trail(string b, string p) {
    var x = new KeyValuePair<string, string>(b, p); if (walking || (trailAt >= 0 && trail[trailAt].Equals(x))) return;
    trail.RemoveRange(trailAt + 1, trail.Count - trailAt - 1); trail.Add(x); if (trail.Count > 100) trail.RemoveAt(0); trailAt = trail.Count - 1; Steps();
  }
  int Step(int d) { for (int i = trailAt + d; i >= 0 && i < trail.Count; i += d) if (buckets.Any(b => b.Name == trail[i].Key)) return i; return -1; } // kho đã xoá thì bỏ qua
  void Walk(int d) { int i = Step(d); if (i < 0 || !Idle) return; trailAt = i; walking = true; try { GoTo(trail[i].Key, trail[i].Value); } finally { walking = false; } Steps(); }
  void Steps() { prev.Enabled = Step(-1) >= 0; next1.Enabled = Step(1) >= 0; }
  Control Nav() {
    var p = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0, Ui.Px(2), Ui.Px(6), 0), Anchor = AnchorStyles.Left }; prev = Icon1(Dlg.Btn("<", () => Walk(-1)), Skin.Back); next1 = Icon1(Dlg.Btn(">", () => Walk(1)), Skin.Fore);
    foreach (var b in new[] { prev, next1 }) { b.AutoSize = false; b.Padding = Padding.Empty; b.Size = new Size(Ui.Px(30), Ui.Px(30)); b.Margin = new Padding(0, 0, Ui.Px(4), 0); if (Skin.Icons) ((Pill)b).Small = true; b.Enabled = false; p.Controls.Add(b); }
    prev.AccessibleName = "Lùi"; next1.AccessibleName = "Tới"; tip.SetToolTip(prev, "Lùi lại (Alt + mũi tên trái)"); tip.SetToolTip(next1, "Đi tới (Alt + mũi tên phải)"); return p;
  }
  /** Mở thư mục chứa file rồi chọn sẵn file đó. */
  void Reach(string bucket, string key) { var b = buckets.FirstOrDefault(x => x.Name == bucket); if (b == null) return; if (key.EndsWith("/")) { Go(b, key); return; } pickNext = key; Go(b, key.Substring(0, key.LastIndexOf('/') + 1)); }
  void Reached() { var k = pickNext; pickNext = null; if (k == null) return; int i = rows.FindIndex(x => x.Key == k); if (i < 0) { foot.Text = Store.Last(k) + " không còn ở đây."; return; } Pick(k); try { files.EnsureVisible(i); } catch (ArgumentException) { } files.Focus(); }

  /* ---- Ghim ---- */
  class PinAt { public string Bucket, Key; } Panel pinBox; ListView pins; int pinHot = -1; List<PinAt> pinned = new List<PinAt>();
  Control Pins() {
    pinBox = new Panel { Dock = DockStyle.Bottom, BackColor = Soft, Visible = false }; pins = List(false); pins.BackColor = Soft; pins.HeaderStyle = ColumnHeaderStyle.None; pins.MultiSelect = false; pins.Columns.Add("", Ui.Px(200)); pins.AccessibleName = "Đã ghim"; pins.Name = "pins"; pins.SmallImageList = new ImageList { ImageSize = new Size(1, Ui.Px(32)) }; pins.HandleCreated += (s, e) => Native.SetWindowTheme(pins.Handle, null, null);
    pins.OwnerDraw = true; pins.DrawItem += (s, e) => { }; pins.DrawSubItem += PinRow; pins.Resize += (s, e) => Once(pins, () => pins.Columns[0].Width = Math.Max(40, pins.ClientSize.Width - 2)); pins.MouseMove += (s, e) => { var h = pins.GetItemAt(e.X, e.Y); int i = h == null ? -1 : h.Index; if (i != pinHot) { pinHot = i; pins.Invalidate(); } }; pins.MouseLeave += (s, e) => { pinHot = -1; pins.Invalidate(); };
    Action open = () => { if (pins.SelectedItems.Count > 0 && Idle) { var p = (PinAt)pins.SelectedItems[0].Tag; Reach(p.Bucket, p.Key); } }; pins.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) open(); }; pins.KeyDown += (s, e) => { if (e.KeyCode == Keys.Enter) { e.Handled = true; open(); } };
    var m = new ContextMenuStrip { ShowImageMargin = false, Font = new Font("Segoe UI", 9.5f) }; m.Items.Add("Mở", null, (s, e) => open()); m.Items.Add("Bỏ ghim", null, (s, e) => { if (pins.SelectedItems.Count > 0) { var p = (PinAt)pins.SelectedItems[0].Tag; SetPin(p.Bucket, p.Key, false); } }); m.Opening += (s, e) => e.Cancel = pins.SelectedItems.Count == 0; pins.ContextMenuStrip = m;
    pinBox.Controls.Add(pins); pinBox.Controls.Add(new Label { Text = "Đã ghim", Dock = DockStyle.Top, Height = Ui.Px(30), Padding = new Padding(Ui.Px(16), Ui.Px(6), 0, 0), ForeColor = Mute, Font = new Font("Segoe UI Semibold", 9f) }); return pinBox;
  }
  void PinRow(object s, DrawListViewSubItemEventArgs e) {
    var g = e.Graphics; var r = e.Bounds; r.Width = pins.ClientSize.Width; using (var k = new SolidBrush(Soft)) g.FillRectangle(k, r); r = Rectangle.FromLTRB(Ui.Px(8), r.Top + 1, r.Right - Ui.Px(8), r.Bottom - 1); var p = (PinAt)e.Item.Tag; bool on = cur != null && cur.Name == p.Bucket && prefix == p.Key && search == null, drop = glow == pins && hot == e.ItemIndex;
    if (on || drop || pinHot == e.ItemIndex) Skin.Fill(g, r, 6, on || drop ? Skin.Pick : Color.FromArgb(232, 238, 250)); if (drop || (e.Item.Focused && pins.Focused)) Skin.Edge(g, r, 6, Ui.Brand); Skin.Glyph(g, p.Key.EndsWith("/") ? Skin.Box : Skin.Paper, new Rectangle(r.X + Ui.Px(8), r.Y, Ui.Px(20), r.Height), 14, Ui.Brand);
    int x = r.X + Ui.Px(34); TextRenderer.DrawText(g, e.Item.Text, on ? bold : Font, new Rectangle(x, r.Y, r.Right - x - Ui.Px(8), r.Height), on ? Ui.Brand : Ink, TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
  }
  async Task LoadPins() {
    var who1 = last; var l = await Task.Run(() => Api.List("/favorites").Cast<Dictionary<string, object>>().Select(d => new PinAt { Bucket = (string)d["bucket"], Key = (string)d["key"] }).ToList()); if (IsDisposed || who1 != last || !In) return;
    ShowPins(l.Where(p => buckets.Any(b => b.Name == p.Bucket)).ToList());
  }
  void ShowPins(List<PinAt> l) {
    bool same = l.Select(p => p.Bucket + "/" + p.Key).SequenceEqual(pinned.Select(p => p.Bucket + "/" + p.Key)); pinned = l; if (same) return; pins.BeginUpdate(); pins.Items.Clear();
    foreach (var p in l) pins.Items.Add(new ListViewItem(Store.Last(p.Key)) { Tag = p, ToolTipText = p.Bucket + "/" + p.Key.TrimEnd('/') }); pins.EndUpdate(); pinBox.Height = Ui.Px(30 + 8) + Math.Min(6, l.Count) * Ui.Px(33); pinBox.Visible = l.Count > 0;
  }
  bool IsPin(string b, string k) { return pinned.Any(p => p.Bucket == b && p.Key == k); }
  string PinKey { get { return cur == null ? null : Count == 1 ? Picked().Select(x => x.Key).FirstOrDefault() : Count == 0 && search == null && prefix != "" ? prefix : null; } }
  async void SetPin(string b, string k, bool on) { await Guard(async () => { await Task.Run(() => Api.Call("POST", "/favorites", new Dictionary<string, object> { { "bucket", b }, { "key", k }, { "on", on } })); await LoadPins(); foot.Text = (on ? "Đã ghim " : "Đã bỏ ghim ") + Store.Last(k) + "."; }); }
  void TogglePin() { var k = PinKey; if (k != null) SetPin(cur.Name, k, !IsPin(cur.Name, k)); }

  /* ---- Xem dạng lưới ---- */
  Action fitCols; Button gridBtn; readonly Dictionary<string, Bitmap> thumbs = new Dictionary<string, Bitmap>(); readonly LinkedList<string> thumbAge = new LinkedList<string>(); readonly List<KeyValuePair<string, string>> thumbWait = new List<KeyValuePair<string, string>>(); readonly HashSet<string> thumbBusy = new HashSet<string>(); int thumbRun; readonly Dictionary<int, Bitmap> bigIcons = new Dictionary<int, Bitmap>(); int gridHot = -1;
  bool Grid { get { return files.View == View.LargeIcon; } }
  void GridInit() {
    files.LargeImageList = new ImageList { ImageSize = new Size(Ui.Px(112), Ui.Px(112)) }; files.DrawItem += Cell; files.DrawSubItem += (s, e) => e.DrawDefault = true; files.DrawColumnHeader += (s, e) => e.DrawDefault = true; files.SelectedIndexChanged += (s, e) => { if (Grid) files.Invalidate(); }; files.VirtualItemsSelectionRangeChanged += (s, e) => { if (Grid) files.Invalidate(); };
    files.MouseMove += (s, e) => { if (!Grid) return; var h = files.HitTest(e.Location).Item; int i = h == null ? -1 : h.Index; if (i != gridHot) { gridHot = i; files.Invalidate(); } }; files.MouseLeave += (s, e) => { if (gridHot >= 0) { gridHot = -1; files.Invalidate(); } };
    MouseEventHandler side = (s, e) => { if (e.Button == MouseButtons.XButton1) Walk(-1); else if (e.Button == MouseButtons.XButton2) Walk(1); }; files.MouseUp += side; empty.MouseUp += side; files.HandleCreated += (s, e) => { if (Grid) Spacing(); }; SetGrid(Config.Now.Grid);
  }
  void Spacing() { Native.IconSpacing(files, Ui.Px(140), Ui.Px(172)); }
  void SetGrid(bool on) {
    files.BeginUpdate(); files.OwnerDraw = on; files.View = on ? View.LargeIcon : View.Details; if (on) Spacing(); files.EndUpdate(); if (!on && fitCols != null) fitCols(); files.Invalidate();
    ((Pill)gridBtn).Icon = on ? Skin.Lines : Skin.Tiles; gridBtn.AccessibleName = on ? "Xem dạng danh sách" : "Xem dạng lưới"; tip.SetToolTip(gridBtn, gridBtn.AccessibleName + " (F4)"); gridBtn.Invalidate();
  }
  void ToggleGrid() { Config.Now.Grid = !Grid; Config.Now.Save(); int i = files.SelectedIndices.Count > 0 ? files.SelectedIndices[0] : -1; SetGrid(Config.Now.Grid); if (i >= 0) try { files.EnsureVisible(i); } catch (ArgumentException) { } files.Focus(); }
  void Cell(object s, DrawListViewItemEventArgs e) {
    if (!Grid) { e.DrawDefault = true; return; } if (e.ItemIndex >= rows.Count) return; var g = e.Graphics; var r = rows[e.ItemIndex]; var ic = files.GetItemRect(e.ItemIndex, ItemBoundsPortion.Icon); int n = Ui.Px(112), w = Ui.Px(132); var box = new Rectangle(ic.X + (ic.Width - w) / 2, ic.Y, w, Ui.Px(164)); if (!box.IntersectsWith(files.ClientRectangle)) return;
    bool on = files.SelectedIndices.Contains(e.ItemIndex), drop = glow == files && hot == e.ItemIndex; using (var b = new SolidBrush(files.BackColor)) g.FillRectangle(b, box); if (on || drop || gridHot == e.ItemIndex) Skin.Fill(g, box, 8, on || drop ? Skin.Pick : Color.FromArgb(240, 244, 252)); if (drop || (on && files.Focused)) Skin.Edge(g, box, 8, Ui.Brand);
    var pic = new Rectangle(box.X + (box.Width - n) / 2, box.Y + Ui.Px(8), n, Ui.Px(104)); var t = Thumb(r);
    if (t != null) { double k = Math.Min(1, Math.Min((double)pic.Width / t.Width, (double)pic.Height / t.Height)); int a = Math.Max(1, (int)(t.Width * k)), c = Math.Max(1, (int)(t.Height * k)); g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(t, pic.X + (pic.Width - a) / 2, pic.Y + (pic.Height - c) / 2, a, c); }
    else { int m = Ui.Px(48); g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(BigIcon(r), pic.X + (pic.Width - m) / 2, pic.Y + (pic.Height - m) / 2, m, m); }
    var tx = new Rectangle(box.X + Ui.Px(6), pic.Bottom + Ui.Px(4), box.Width - Ui.Px(12), box.Bottom - pic.Bottom - Ui.Px(8)); TextRenderer.DrawText(g, r.Name, Font, tx, Ink, TextFormatFlags.HorizontalCenter | TextFormatFlags.WordBreak | TextFormatFlags.TextBoxControl | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
  }
  Bitmap BigIcon(Entry e) { int k = Kind(e).Key; Bitmap b; if (bigIcons.TryGetValue(k, out b)) return b; string t; return bigIcons[k] = Native.FileIcon(e.Folder ? "thu-muc" : "a" + Path.GetExtension(Store.Safe(Store.Last(e.Key))).ToLowerInvariant(), e.Folder, out t, true); }
  /** Ảnh nhỏ được tải dần theo chỗ đang nhìn, giữ 400 cái gần nhất trong bộ nhớ. */
  Bitmap Thumb(Entry e) {
    if (e.Folder || e.Thumb == null || cur == null || !Pics.Contains(Path.GetExtension(e.Key).ToLowerInvariant())) return null; var k = cur.Name + "/" + e.Key + "|" + e.Tag; Bitmap b; if (thumbs.TryGetValue(k, out b)) return b; if (thumbBusy.Contains(k)) return null;
    thumbBusy.Add(k); thumbWait.Add(new KeyValuePair<string, string>(k, e.Thumb)); if (thumbWait.Count > 200) { thumbBusy.Remove(thumbWait[0].Key); thumbWait.RemoveAt(0); } while (thumbRun < 4 && thumbWait.Count > 0) FetchThumb(); return null;
  }
  async void FetchThumb() {
    thumbRun++; try {
      while (thumbWait.Count > 0 && !IsDisposed) {
        var w = thumbWait[thumbWait.Count - 1]; thumbWait.RemoveAt(thumbWait.Count - 1); Bitmap b = null; bool keep = true;
        try { b = await Task.Run(() => { using (var r = Api.Make("GET", w.Value).GetResponse()) using (var i = r.GetResponseStream()) using (var o = new MemoryStream()) { var u = new byte[65536]; int n; while ((n = i.Read(u, 0, u.Length)) > 0) { o.Write(u, 0, n); if (o.Length > 6 << 20) throw new Exception("Ảnh quá lớn."); } using (var f = Shrink(o.ToArray())) { double k = Math.Min(1, Ui.Px(112) / (double)Math.Max(f.Width, f.Height)); var z = new Bitmap(Math.Max(1, (int)(f.Width * k)), Math.Max(1, (int)(f.Height * k))); using (var g = Graphics.FromImage(z)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(f, 0, 0, z.Width, z.Height); } return z; } } }); }
        catch (System.Net.WebException) { keep = false; } catch (Exception) { } // ảnh hỏng thì nhớ để khỏi tải lại; rớt mạng thì lần mở sau thử lại
        if (IsDisposed) { if (b != null) b.Dispose(); return; } if (!keep) continue; thumbBusy.Remove(w.Key); thumbs[w.Key] = b; thumbAge.AddLast(w.Key);
        while (thumbAge.Count > 400) { var old = thumbAge.First.Value; thumbAge.RemoveFirst(); var x = thumbs[old]; thumbs.Remove(old); if (x != null) x.Dispose(); } if (Grid) files.Invalidate();
      }
    } finally { thumbRun--; }
  }
  /** Phím mũi tên trong dạng lưới: danh sách ảo hỏi app ô kế bên là ô nào. */
  int Near(SearchDirectionHint d) {
    int i = files.FocusedItem == null ? 0 : files.FocusedItem.Index, n = rows.Count; if (n == 0) return -1; int cols = 1, top = files.GetItemRect(0).Top; while (cols < n && files.GetItemRect(cols).Top == top) cols++;
    int j = d == SearchDirectionHint.Left ? i - 1 : d == SearchDirectionHint.Right ? i + 1 : d == SearchDirectionHint.Up ? i - cols : i + cols; return j < 0 || j >= n ? i : j;
  }
  public string GridState { get { return files.View + "|" + thumbs.Values.Count(x => x != null) + "|" + Skin.Icons; } } public string PinState { get { return string.Join("\n", pinned.Select(p => p.Bucket + "/" + p.Key)); } } public string Where1 { get { return (cur == null ? "" : cur.Name) + "/" + prefix; } }

  /* ---- Đổi tên hàng loạt ---- */
  async void RenameMany() {
    var l = Picked(); if (l.Count < 2 || search != null || !CanPut) return; var b = cur.Name; var all = rows.Select(r => r.Name).ToList(); string[] to; using (var f = new BatchForm(l.Select(x => x.Name).ToArray(), l.Select(x => x.Folder).ToArray(), all)) { if (f.ShowDialog(this) != DialogResult.OK) return; to = f.Names; }
    var todo = l.Select((x, i) => new KeyValuePair<Entry, string>(x, to[i])).Where(x => x.Key.Name != x.Value).ToList(); if (todo.Count == 0) return; int done = 0, sum1 = todo.Count;
    await Work("Đang đổi tên...", () => {
      var used = new HashSet<string>(all); Func<Entry, string, Entry> go = (e, n) => { Api.Call("POST", "/buckets/" + b + "/transfer", new { mode = "rename", keys = new[] { e.Key }, name = n }); used.Remove(e.Name); used.Add(n); var k = e.Key.TrimEnd('/'); return new Entry { Key = k.Substring(0, k.LastIndexOf('/') + 1) + n + (e.Folder ? "/" : ""), Name = n, Folder = e.Folder }; };
      try {
        while (todo.Count > 0) {
          int i = todo.FindIndex(x => !used.Contains(x.Value)); // tên đích đang trống thì đổi ngay
          if (i < 0) { todo[0] = new KeyValuePair<Entry, string>(go(todo[0].Key, "doi-ten-" + Guid.NewGuid().ToString("N").Substring(0, 8)), todo[0].Value); continue; } // vòng tròn a thành b, b thành a: đi qua một tên tạm
          go(todo[i].Key, todo[i].Value); todo.RemoveAt(i); done++; if (done % 5 == 0) { int d = done; BeginInvoke((Action)(() => foot.Text = "Đã đổi tên " + d + " trong " + sum1)); }
        }
      } catch (Exception e) { if (e is ApiError && ((ApiError)e).Status == 401) throw; throw new Exception("Đã đổi tên " + done + " trong " + sum1 + " mục rồi dừng. " + e.Message); }
    });
  }
}
class BatchForm : Dlg {
  static readonly string[] Ways = { "Đặt tên mới kèm số", "Tìm và thay chữ", "Thêm vào đầu tên", "Thêm vào cuối tên" };
  readonly string[] was; readonly bool[] dirs; readonly HashSet<string> others; readonly ComboBox way; readonly TextBox a, b; readonly NumericUpDown from; readonly ListView view; readonly Label err; readonly Button ok; readonly Control[] rowA, rowB, rowN; public string[] Names;
  public BatchForm(string[] names, bool[] folders, List<string> all) : base("Đổi tên " + names.Length + " mục") {
    was = names; dirs = folders; others = new HashSet<string>(all.Except(names)); way = Row("Cách đổi", Combo(Ways, 0)); a = Row("Tên mới", new TextBox { MaxLength = 200 }); rowA = Two(); b = Row("Thay bằng", new TextBox { MaxLength = 200 }); rowB = Two(); from = Row("Bắt đầu từ", new NumericUpDown { Minimum = 0, Maximum = 999999, Value = 1 }, 100); rowN = Two();
    Note("Phần đuôi như .jpg được giữ nguyên. Thứ tự đánh số theo thứ tự đang hiện trong danh sách."); view = new ListView { View = View.Details, FullRowSelect = true, HeaderStyle = ColumnHeaderStyle.Nonclickable, BorderStyle = BorderStyle.FixedSingle, Size = new Size(Ui.Px(500), Ui.Px(220)), AccessibleName = "Xem trước" }; view.Columns.Add("Tên cũ", Ui.Px(236)); view.Columns.Add("Tên mới", Ui.Px(236)); view.HandleCreated += (s, e) => Native.SetWindowTheme(view.Handle, "explorer", null); Grid.Controls.Add(view); Grid.SetColumnSpan(view, 2);
    err = Note(""); err.ForeColor = Color.FromArgb(178, 34, 52); ok = Btn("Đổi tên", () => { if (Names != null) DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok; way.SelectedIndexChanged += (s, e) => Calc(); a.TextChanged += (s, e) => Calc(); b.TextChanged += (s, e) => Calc(); from.ValueChanged += (s, e) => Calc(); Calc(); Shown += (s, e) => a.Focus();
  }
  Control[] Two() { int n = Grid.Controls.Count; return new[] { Grid.Controls[n - 2], Grid.Controls[n - 1] }; }
  /** Tính tên mới; trả về câu báo lỗi hoặc null. */
  public static string Plan(string[] was, bool[] dirs, HashSet<string> others, int way, string a, string b, int from, out string[] to) {
    int wide = Math.Max(2, (from + was.Length - 1).ToString().Length); to = was.Select((n, i) => { int dot = dirs[i] ? -1 : n.LastIndexOf('.'); if (dot <= 0) dot = n.Length; var s = n.Substring(0, dot); var x = n.Substring(dot); return (way == 0 ? a.Trim() + " " + (from + i).ToString("D" + wide) : way == 1 ? (a == "" ? s : s.Replace(a, b)) : way == 2 ? a + s : s + a).Trim() + x; }).ToArray();
    if (a.Trim() == "" && way != 1 || a == "") return way == 0 ? "Gõ tên mới." : way == 1 ? "Gõ chữ cần tìm." : "Gõ chữ cần thêm."; if (to.Any(n => n.IndexOfAny(new[] { '/', '\\' }) >= 0)) return "Tên không được chứa dấu / và \\.";
    for (int i = 0; i < to.Length; i++) { var s = to[i]; if (s == "" || s == "." || s == ".." || (s[0] == '.' && was[i][0] != '.')) return "Có mục không còn tên."; if (s.Length > 250) return "Tên quá dài."; } var twice = to.GroupBy(n => n).FirstOrDefault(g => g.Count() > 1); if (twice != null) return "Nhiều mục cùng thành " + twice.Key + "."; var hit = to.FirstOrDefault(others.Contains); if (hit != null) return "Thư mục này đã có " + hit + "."; return to.SequenceEqual(was) ? "Chưa có tên nào thay đổi." : null;
  }
  void Calc() {
    int w = way.SelectedIndex; rowA[0].Text = w == 0 ? "Tên mới" : w == 1 ? "Tìm chữ" : "Chữ thêm"; foreach (var c in rowB) c.Visible = w == 1; foreach (var c in rowN) c.Visible = w == 0; string[] to; var bad = Plan(was, dirs, others, w, a.Text, b.Text, (int)from.Value, out to); Names = bad == null ? to : null; ok.Enabled = bad == null; err.Text = bad ?? "";
    view.BeginUpdate(); view.Items.Clear(); for (int i = 0; i < was.Length && i < 200; i++) view.Items.Add(new ListViewItem(new[] { was[i], to[i] })); if (was.Length > 200) view.Items.Add("và " + (was.Length - 200) + " mục nữa"); view.EndUpdate();
  }
}
/** Kho đang tốn chỗ vì đâu: theo loại, file lớn nhất, file trùng nhau, theo thư mục. */
class StatsForm : Board {
  class Line { public string Key, Set; public long Size; } static readonly string[] Kinds = { "image", "video", "audio", "doc", "zip", "other" }, Labels = { "Ảnh", "Video", "Nhạc", "Tài liệu", "File nén", "Khác" };
  static readonly Color[] Tones = { Color.FromArgb(37, 99, 196), Color.FromArgb(27, 158, 138), Color.FromArgb(124, 77, 189), Color.FromArgb(217, 142, 4), Color.FromArgb(196, 72, 90), Color.FromArgb(138, 150, 173) };
  readonly string b; readonly bool keeps; readonly Action<string> open; int mode; bool fresh = true; Dictionary<string, object> data; readonly double[] sizes = new double[6]; readonly long[] counts = new long[6]; string head = ""; readonly Panel chart; readonly Button[] tabs; readonly Button extra, drop;
  public StatsForm(Bucket s, bool edit, Action<string> reach) : base("Dung lượng kho " + s.Name, "Bấm đúp vào một dòng để mở nơi chứa.", new[] { "File", "Kích thước", "Ghi chú" }, new[] { 60, 16, 24 }) {
    b = s.Name; keeps = s.Keeps; open = reach; var a = Screen.PrimaryScreen.WorkingArea; Size = new Size(Math.Min(a.Width, Ui.Px(860)), Math.Min(a.Height, Ui.Px(620)));
    var row = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(0, Ui.Px(4), 0, Ui.Px(8)) }; tabs = new[] { "File lớn nhất", "File trùng nhau", "Theo thư mục" }.Select((t, i) => { var x = Dlg.Btn(t, () => Turn(i)); x.Margin = new Padding(0, 0, Ui.Px(6), 0); row.Controls.Add(x); return x; }).ToArray();
    chart = new Panel { Dock = DockStyle.Top, Height = Ui.Px(104) }; chart.Paint += Draw; chart.Resize += (o, e) => chart.Invalidate(); Controls.Add(row); Controls.Add(chart); Rows.ItemActivate += (o, e) => { var l = Chosen<Line>(); if (l.Count == 1) { Close(); open(l[0].Key); } };
    Add("Đóng", Close, false); drop = Add("Xoá file đã chọn", Drop, true); extra = Add("Chọn các bản thừa", Extra, false); Add("Tính lại", () => { fresh = true; Turn(mode); }, false); drop.Visible = edit; Look();
  }
  void Look() { for (int i = 0; i < tabs.Length; i++) { bool on = i == mode; tabs[i].BackColor = on ? Ui.Brand : Color.FromArgb(228, 236, 250); tabs[i].ForeColor = on ? Color.White : Skin.Ink; tabs[i].Invalidate(); } extra.Visible = drop.Visible && mode == 1; }
  async void Turn(int m) { mode = m; Look(); await Do("Đang tính...", () => { }); chart.Invalidate(); Look(); }
  static IEnumerable<Dictionary<string, object>> Maps(object o) { return ((IList)o).Cast<Dictionary<string, object>>(); }
  protected override List<ListViewItem> Load1() {
    if (fresh || data == null) { data = Api.Call("GET", "/buckets/" + b + "/stats"); fresh = false; var k = (Dictionary<string, object>)data["kinds"]; for (int i = 0; i < 6; i++) { var x = (Dictionary<string, object>)k[Kinds[i]]; sizes[i] = Convert.ToDouble(x["size"]); counts[i] = Convert.ToInt64(x["count"]); }
      head = Convert.ToInt64(data["count"]).ToString("N0") + " file, " + Dlg1.Big(Convert.ToDouble(data["size"])) + (Convert.ToDouble(data["wasted"]) > 0 ? ". File trùng nhau chiếm thừa " + Dlg1.Big(Convert.ToDouble(data["wasted"])) : "") + ((bool)data["partial"] ? ". Kho quá nhiều file nên mới tính được một phần" : ""); BeginInvoke((Action)chart.Invalidate); }
    if (mode == 0) return Maps(data["biggest"]).Select(f => Item(new Line { Key = (string)f["key"], Size = Convert.ToInt64(f["size"]) }, (string)f["key"], Dlg1.Big(Convert.ToDouble(f["size"])), Say.At(f["modified"]))).ToList();
    if (mode == 2) return Maps(data["folders"]).Select(f => Item(new Line { Key = (string)f["key"] }, (string)f["key"] == "" ? "Ngoài thư mục" : (string)f["key"], Dlg1.Big(Convert.ToDouble(f["size"])), Convert.ToInt64(f["count"]).ToString("N0") + " file")).ToList();
    var l = new List<ListViewItem>(); int n = 0; foreach (var g in Maps(data["dups"])) { n++; bool first = true; foreach (var f in Maps(g["files"])) { l.Add(Item(new Line { Key = (string)f["key"], Set = (string)g["id"], Size = Convert.ToInt64(g["size"]) }, (string)f["key"], Dlg1.Big(Convert.ToDouble(g["size"])), "Nhóm " + n + (first ? ", bản đầu tiên" : ", bản thừa"))); if (n % 2 == 0) l[l.Count - 1].BackColor = Color.FromArgb(244, 247, 253); first = false; } } return l;
  }
  protected override string None { get { return mode == 1 ? "Không có file nào trùng nhau." : "Kho này chưa có file nào."; } }
  void Extra() { string set = null; Rows.BeginUpdate(); foreach (ListViewItem i in Rows.Items) { var x = (Line)i.Tag; i.Selected = x.Set == set; set = x.Set; } Rows.EndUpdate(); Rows.Focus(); if (Rows.SelectedItems.Count > 0) Msg.Text = "Đã chọn " + Rows.SelectedItems.Count.ToString("N0") + " bản thừa. Mỗi nhóm còn lại bản đầu tiên."; }
  async void Drop() {
    var l = Chosen<Line>(); if (mode == 2 || l.Count == 0) { Bad("Chọn file ở mục File lớn nhất hoặc File trùng nhau."); return; } bool dup = mode == 1; if (dup) { var whole = Rows.Items.Cast<ListViewItem>().Select(i => (Line)i.Tag).GroupBy(x => x.Set).FirstOrDefault(g => g.All(l.Contains)); if (whole != null) { Bad("Bạn đang chọn hết các bản của " + Store.Last(whole.First().Key) + ". Hãy để lại ít nhất một bản."); return; } }
    if (!Ui.Ask("Xoá " + l.Count.ToString("N0") + " file, tổng " + Dlg1.Big(l.Sum(x => (double)x.Size)) + "?\n\nLink chia sẻ của các file này cũng ngừng chạy." + (keeps ? " Kho này giữ bản cũ nên dung lượng chỉ giảm sau khi bạn dọn Thùng rác." : " Không lấy lại được.") + (dup ? " App kiểm tra lại từng nhóm trước khi xoá." : ""))) return;
    await Do("Đang xoá...", () => {
      var keys = l.Select(x => x.Key).ToList();
      if (dup) { // có thể ai đó vừa sửa hoặc xoá: chỉ xoá khi nhóm vẫn trùng và còn bản để lại
        var now = Maps(Api.Call("GET", "/buckets/" + b + "/stats")["dups"]).ToDictionary(g => (string)g["id"], g => Maps(g["files"]).Select(f => (string)f["key"]).ToList()); keys = l.GroupBy(x => x.Set).Where(g => now.ContainsKey(g.Key)).SelectMany(g => { var have = now[g.Key]; var go = g.Select(x => x.Key).Where(have.Contains).ToList(); return go.Count < have.Count ? go : new List<string>(); }).ToList();
      }
      fresh = true; for (int i = 0; i < keys.Count; i += 500) Api.Call("POST", "/buckets/" + b + "/delete", new { keys = keys.Skip(i).Take(500).ToArray() }); if (keys.Count < l.Count) throw new Exception("Có " + (l.Count - keys.Count) + " file vừa thay đổi nên được giữ lại.");
    });
  }
  void Draw(object s, PaintEventArgs e) {
    var g = e.Graphics; int w = chart.ClientSize.Width; TextRenderer.DrawText(g, head, new Font("Segoe UI Semibold", 11f), new Rectangle(0, 0, w, Ui.Px(28)), Skin.Ink, TextFormatFlags.EndEllipsis | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding); double all = sizes.Sum(); var bar = new Rectangle(0, Ui.Px(36), w, Ui.Px(16));
    if (all <= 0) { Skin.Fill(g, bar, 5, Skin.Line); return; } g.SmoothingMode = SmoothingMode.AntiAlias; using (var clip = Skin.Round(new RectangleF(bar.X, bar.Y, bar.Width - 1, bar.Height), Ui.Px(10))) { g.SetClip(clip); float x = 0; for (int i = 0; i < 6; i++) { float n = (float)(sizes[i] / all * w); if (n <= 0) continue; using (var p = new SolidBrush(Tones[i])) g.FillRectangle(p, x, bar.Y, Math.Max(1, n - Ui.Px(2)), bar.Height); x += n; } g.ResetClip(); }
    int at = 0, y = bar.Bottom + Ui.Px(12); for (int i = 0; i < 6; i++) { if (counts[i] == 0) continue; var t = Labels[i] + " " + Dlg1.Big(sizes[i]); int n = TextRenderer.MeasureText(g, t, Font, Size.Empty, TextFormatFlags.NoPadding).Width + Ui.Px(34); if (at + n > w && at > 0) { at = 0; y += Ui.Px(20); } Skin.Fill(g, new Rectangle(at, y + Ui.Px(4), Ui.Px(10), Ui.Px(10)), 3, Tones[i]); TextRenderer.DrawText(g, t, Font, new Point(at + Ui.Px(15), y), Skin.Mute, TextFormatFlags.NoPadding); at += n; }
  }
}
}
