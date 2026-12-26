using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Hai thanh: bộ nhớ máy và ổ C. */
class Gauges : Control {
  public long[] Mem = new long[2], Disk = new long[2];
  public Gauges() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true); SetStyle(ControlStyles.Selectable, false); BackColor = Color.White; }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; g.Clear(BackColor); int gap = Ui.Px(24), half = (Width - gap) / 2; var f = TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding;
    for (int i = 0; i < 2; i++) { var v = i == 0 ? Mem : Disk; int x = i * (half + gap); TextRenderer.DrawText(g, i == 0 ? "Bộ nhớ máy" : "Ổ Windows", Font, new Point(x, 0), Skin.Ink, f); TextRenderer.DrawText(g, v[1] > 0 ? Board.Gb(v[0]) + " / " + Board.Gb(v[1]) : "", Font, new Rectangle(x, 0, half, Ui.Px(22)), Skin.Mute, f | TextFormatFlags.Right); var r = new Rectangle(x, Ui.Px(26), half, Ui.Px(8)); Skin.Fill(g, r, 4, Color.FromArgb(214, 224, 243)); if (v[1] > 0) { r.Width = (int)(half * v[0] / v[1]); Skin.Fill(g, r, 4, v[0] * 10 >= v[1] * 9 ? Board.Of(Mood.Bad) : Ui.Brand); } }
  }
}
/** Thẻ Tối ưu Windows. */
class TunePage : Panel {
  readonly Gauges gauges = new Gauges(); readonly ListView hogs, boots; readonly Pill close, clean, bin, limit, quick; readonly CheckBox spare, plain; readonly Label foot; readonly Timer clock = new Timer { Interval = 5000 }; readonly Action<int> applyLimit; bool filling, busy, counting;
  public string Foot { get { return foot.Text; } } public bool Busy { get { return busy; } }
  public TunePage(int w, int h, Action<int> applyLimit) {
    this.applyLimit = applyLimit; Size = new Size(w, h); BackColor = Color.White; Func<int, int> px = Ui.Px; int gap = px(24), half = (w - gap) / 2, y = 0; gauges.SetBounds(0, y, w, px(38)); Controls.Add(gauges); y += px(50);
    Action<string, int> title = (t, x) => Controls.Add(new Label { Text = t, AutoSize = true, Font = new Font("Segoe UI Semibold", 9.75f), Location = new Point(x - px(2), y) }); title("App chiếm nhiều bộ nhớ", 0); title("Tự chạy cùng Windows", half + gap); y += px(26);
    Func<int, string, ListView> list = (x, name) => { var l = new ListView { View = View.Details, HeaderStyle = ColumnHeaderStyle.None, FullRowSelect = true, HideSelection = false, MultiSelect = false, BorderStyle = BorderStyle.FixedSingle, Bounds = new Rectangle(x, y, half, px(214)), AccessibleName = name, ShowItemToolTips = true }; Controls.Add(l); return l; };
    hogs = list(0, "App chiếm nhiều bộ nhớ"); foreach (var c in new[] { half * 46 / 100, half * 20 / 100, half * 27 / 100 }) hogs.Columns.Add("", c); hogs.Columns[1].TextAlign = HorizontalAlignment.Right; boots = list(half + gap, "Tự chạy cùng Windows"); boots.CheckBoxes = true; boots.Columns.Add("", half - px(26)); y += px(222);
    Func<string, string, Action, bool, Pill> make = (t, icon, a, main) => { var b = (Pill)Dlg.Btn(t, a, main); b.Icon = icon; b.AutoSize = false; b.Margin = Padding.Empty; Controls.Add(b); return b; };
    close = make("Đóng app đang chọn", "\uE711", CloseIt, false); close.SetBounds(0, y, half, px(34)); var more = make("App khác trong Cài đặt Windows", Skin.Gear, () => Ui.OpenDrive("ms-settings:startupapps"), false); more.SetBounds(half + gap, y, half, px(34)); y += px(48);
    Func<string, Action<bool>, CheckBox> tick = (t, a) => { var c = new CheckBox { Text = t, AutoSize = true, Location = new Point(0, y) }; c.CheckedChanged += (s, e) => { if (!filling) a(c.Checked); }; Controls.Add(c); y += px(26); return c; };
    spare = tick("Tắt dịch vụ ít dùng: thu thập dữ liệu, bản đồ, fax, Media Player, Xbox (cần quyền quản trị)", Spare); plain = tick("Tắt hiệu ứng trong suốt và chuyển động", v => Try(() => Tune.SetPlain(v), v ? "Đã tắt hiệu ứng." : "Đã bật lại hiệu ứng.")); y += px(8);
    int bg = px(10), bw = (w - bg * 3) / 4; quick = make("Tối ưu nhanh", "\uE945", Quick, true); clean = make("Dọn file tạm", "\uE74D", Clean, false); bin = make("Đổ thùng rác", "\uE74D", Bin, false); limit = make("Bộ nhớ WSL", "\uE950", Limit, false); var row = new[] { quick, clean, bin, limit }; for (int i = 0; i < 4; i++) row[i].SetBounds(i * (bw + bg), y, bw, px(38)); y += px(46);
    foot = new Label { AutoSize = false, AutoEllipsis = true, UseMnemonic = false, ForeColor = Skin.Mute, Bounds = new Rectangle(0, y, w, px(22)) }; Controls.Add(foot);
    hogs.SelectedIndexChanged += (s, e) => Buttons(); boots.ItemCheck += Flip; clock.Tick += (s, e) => { if (Visible && FindForm() != null && FindForm().Visible) Count(); }; VisibleChanged += (s, e) => { if (Visible) Fill(); else clock.Stop(); }; Disposed += (s, e) => clock.Dispose(); Buttons();
  }
  void Say(string t, bool bad = false) { foot.ForeColor = bad ? Board.Of(Mood.Bad) : Skin.Mute; foot.Text = t; }
  void Try(Action a, string done) { try { a(); Say(done); } catch (Exception e) { Say(e.Message, true); } States(); }
  void States() { filling = true; spare.Checked = Tune.SpareOff; plain.Checked = Tune.Plain; filling = false; limit.Text = "Bộ nhớ WSL: " + (Tune.WslLimit() == 0 ? "tự động" : Tune.WslLimit() + " GB"); limit.Invalidate(); }
  Hog Picked { get { return hogs.SelectedItems.Count == 0 ? null : (Hog)hogs.SelectedItems[0].Tag; } }
  void Buttons() { var h = Picked; close.Enabled = !busy && h != null && !h.Keep; foreach (var b in new Control[] { quick, clean, bin, limit, spare, plain, boots }) b.Enabled = !busy; }
  public void Fill() { States(); FillBoots(); Count(); clock.Start(); Sizes(); }
  void FillBoots() { filling = true; boots.BeginUpdate(); boots.Items.Clear(); foreach (var b in Tune.Boots()) boots.Items.Add(new ListViewItem(b.Label) { Tag = b, Checked = b.On, ToolTipText = b.Command }); boots.EndUpdate(); filling = false; }
  async void Count() {
    if (counting) return; counting = true; try { var l = await Task.Run(() => Tune.Hogs(25)); if (IsDisposed) return; gauges.Mem = Tune.Memory(); gauges.Disk = Tune.Disk(); gauges.Invalidate(); var was = Picked == null ? null : Picked.Name; int top = hogs.TopItem == null ? 0 : hogs.TopItem.Index;
      hogs.BeginUpdate(); for (int i = 0; i < l.Count; i++) { var h = l[i]; ListViewItem it; if (i < hogs.Items.Count) it = hogs.Items[i]; else { it = new ListViewItem(new[] { "", "", "" }) { UseItemStyleForSubItems = true }; hogs.Items.Add(it); } it.Tag = h; Func<int, string, bool> set = (c, t) => { if (it.SubItems[c].Text != t) it.SubItems[c].Text = t; return true; }; set(0, h.Name); set(1, h.Mb + " MB"); set(2, h.Why ?? ""); it.ForeColor = h.Keep ? Skin.Pale : Skin.Ink; if (was != null && h.Name == was) it.Selected = true; else if (it.Selected) it.Selected = false; } while (hogs.Items.Count > l.Count) hogs.Items.RemoveAt(l.Count); hogs.EndUpdate(); if (top > 0 && top < hogs.Items.Count) hogs.TopItem = hogs.Items[top]; Buttons();
    } finally { counting = false; }
  }
  async void Sizes() { int n = 0; var j = await Task.Run(() => Tune.Junk(false, out n)); var b = await Task.Run(() => Tune.Bin()); if (IsDisposed) return; clean.Text = "Dọn file tạm: " + Board.Gb(j >> 20); bin.Text = "Thùng rác: " + Board.Gb(b[0] >> 20); clean.Invalidate(); bin.Invalidate(); }
  void Flip(object o, ItemCheckEventArgs e) {
    if (filling) return; var b = (Boot)boots.Items[e.Index].Tag; bool on = e.NewValue == CheckState.Checked; if (on == b.On) return; var why = Tune.KeepWhy(b.Label) ?? Tune.KeepWhy(System.IO.Path.GetFileNameWithoutExtension(Exe(b.Command)));
    if (!on && why != null && !Ui.Ask("Tắt tự chạy cho " + b.Label + "?\n\nĐây là app cần giữ (" + why.ToLowerInvariant() + "). Sau khi khởi động lại máy, bạn có thể không điều khiển từ xa hoặc trang không tự lên.")) { e.NewValue = e.CurrentValue; return; }
    try { Tune.SetBoot(b, on); b.On = on; Say((on ? "Sẽ tự chạy khi mở máy: " : "Không tự chạy khi mở máy nữa: ") + b.Label); } catch (Exception x) { e.NewValue = e.CurrentValue; Say(x.Message, true); }
  }
  static string Exe(string c) { c = (c ?? "").Trim(); if (c.StartsWith("\"")) { int i = c.IndexOf('"', 1); return i > 0 ? c.Substring(1, i - 1) : ""; } int j = c.IndexOf(".exe", StringComparison.OrdinalIgnoreCase); c = j > 0 ? c.Substring(0, j + 4) : c; foreach (var x in System.IO.Path.GetInvalidPathChars()) c = c.Replace(x.ToString(), ""); return c; }
  public async void CloseIt() {
    var h = Picked; if (h == null || h.Keep || busy) return; busy = true; Buttons(); Say("Đang đóng " + h.Name + "..."); bool ok = await Task.Run(() => Tune.CloseApp(h.Name, false)); if (IsDisposed) return;
    if (!ok && Ui.Ask(h.Name + " chưa tắt. Có thể app đang hỏi lưu, hoặc đang chạy ngầm.\n\nBuộc tắt? Việc chưa lưu trong app đó sẽ mất.")) ok = await Task.Run(() => Tune.CloseApp(h.Name, true)); if (IsDisposed) return; busy = false; Say(ok ? "Đã đóng " + h.Name + ", lấy lại khoảng " + Board.Gb(h.Mb) + "." : h.Name + " vẫn đang chạy."); Buttons(); Count();
  }
  void Spare(bool off) { if (off && !Ui.Ask("Tắt các dịch vụ này?\n\n- Thu thập dữ liệu gửi Microsoft\n- Bản đồ tải sẵn, fax, chế độ trưng bày\n- Chia sẻ nhạc phim của Media Player\n- Xbox: đừng tắt nếu máy này chơi game Xbox hoặc Game Pass\n\nBỏ dấu chọn là bật lại như cũ.")) { States(); return; } Heavy(() => Tune.SetSpare(off), off ? "Đã tắt dịch vụ ít dùng." : "Đã bật lại dịch vụ như cũ."); }
  async void Heavy(Action a, string done) { if (busy) return; busy = true; Buttons(); Say("Đang làm..."); string bad = null; await Task.Run(() => { try { a(); } catch (Exception e) { bad = e.Message; } }); if (IsDisposed) return; busy = false; Say(bad ?? done, bad != null); States(); Buttons(); Count(); Sizes(); }
  public void Clean() { if (Ui.Ask("Xoá file tạm cũ hơn 3 ngày của tài khoản Windows này?\n\nFile đang có app dùng thì được bỏ qua. File đã xoá không lấy lại được.")) { long got = 0; int n = 0; string text = null; Heavy(() => { got = Tune.Junk(true, out n); text = "Đã xoá " + n + " file tạm, " + Board.Gb(got >> 20) + "."; }, null); Later(() => text); } }
  /** Câu báo có số liệu chỉ biết sau khi làm xong. */ async void Later(Func<string> t) { while (busy) await Task.Delay(50); if (!IsDisposed && t() != null) Say(t()); }
  void Bin() { var b = Tune.Bin(); if (b[1] == 0) { Say("Thùng rác đang trống."); return; } if (Ui.Ask("Xoá hẳn " + b[1] + " mục trong thùng rác (" + Board.Gb(b[0] >> 20) + ")?\n\nKhông lấy lại được.")) Heavy(() => { if (!Tune.EmptyBin()) throw new Exception("Chưa đổ được thùng rác."); }, "Đã đổ thùng rác."); }
  void Quick() {
    if (!Ui.Ask("Tối ưu nhanh sẽ làm 3 việc:\n\n1. Tắt dịch vụ ít dùng (gồm Xbox)\n2. Tắt hiệu ứng trong suốt và chuyển động\n3. Xoá file tạm cũ hơn 3 ngày\n\nKhông đóng app nào, không đổ thùng rác, không đụng tới UltraViewer, AnyDesk, diệt virus hay trang S3. Việc 1 và 2 bật lại được bằng hai ô chọn phía trên.")) return;
    string text = null; Heavy(() => { int n; Tune.SetPlain(true); long got = Tune.Junk(true, out n); text = "Đã tắt hiệu ứng, xoá " + Board.Gb(got >> 20) + " file tạm"; if (!Tune.SpareOff) try { Tune.SetSpare(true); } catch (Exception e) { text += ". Dịch vụ: " + e.Message; return; } text += " và tắt dịch vụ ít dùng."; }, null); Later(() => text);
  }
  void Limit() {
    using (var d = new LimitForm(Tune.WslLimit(), (int)Math.Round(Tune.Memory()[1] / 1024.0))) { if (d.ShowDialog(FindForm()) != DialogResult.OK || d.Gb == Tune.WslLimit()) return; Apply(d.Gb); }
  }
  public void Apply(int gb) { try { Tune.SetWslLimit(gb); } catch (Exception e) { Say(e.Message, true); return; } States(); Say("Đã ghi. Mức mới có tác dụng khi WSL khởi động lại."); if (Ui.Ask("Khởi động lại WSL ngay để áp dụng?\n\nTrang dừng khoảng 1 đến 2 phút. Docker Desktop và mọi cửa sổ Ubuntu đang mở cũng bị ngắt.")) applyLimit(gb); }
}
class LimitForm : Dlg {
  public int Gb;
  public LimitForm(int now, int all) : base("Bộ nhớ cho WSL") {
    Note("Máy có " + all + " GB. Trang S3 kèm quét virus cần từ 4 GB. Để tự động thì Windows cho WSL dùng tới một nửa bộ nhớ máy."); var l = new[] { 4, 5, 6, 8, 12, 16, 24, 32 }.Where(x => x < all).ToList(); if (now > 0 && !l.Contains(now)) { l.Add(now); l.Sort(); } l.Insert(0, 0);
    var c = Row("Nhiều nhất", Combo(l.Select(x => x == 0 ? "Tự động" : x + " GB").ToArray(), l.IndexOf(now)), 200); var ok = Btn("Lưu", () => { Gb = l[c.SelectedIndex]; DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok;
  }
}
/** Khôi phục thay hết dữ liệu nên phải gõ chữ xác nhận. */
class RestoreForm : Dlg {
  public RestoreForm(string file) : base("Khôi phục bản sao lưu") {
    Title("Thay toàn bộ dữ liệu hiện tại"); Note("Tài khoản, mật khẩu và file của khách trở về đúng lúc sao lưu. Những gì thêm sau lúc đó sẽ mất. Nếu bản lưu hỏng, app trả lại dữ liệu đang có."); Note(file); var t = Row("Gõ: khoi phuc", new TextBox(), 220); var ok = Btn("Khôi phục", () => { DialogResult = DialogResult.OK; }, true); ok.Enabled = false; t.TextChanged += (s, e) => ok.Enabled = t.Text.Trim().ToLowerInvariant() == "khoi phuc"; Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close));
  }
}
}
