using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Thẻ Ổ đĩa: sức khoẻ ổ, RAID và chỗ đang chứa kho S3. */
class DiskPage : Panel {
  readonly Label where, foot; readonly ListView disks, raids; readonly Pill move, make; readonly Func<string> distro; readonly Action<string> moveTo; readonly Action<string> alarm; public Action<DiskMap, string, Vol, long> Seen; bool loading, busy; DiskMap map; string told = ""; DateTime checkedAt = DateTime.MinValue;
  public string Foot { get { return foot.Text; } } public string Where { get { return where.Text; } } public bool Busy { get { return busy; } } public DiskMap Map { get { return map; } }
  public static Func<Form, DiskMap, RaidForm> Ask = (o, m) => { var f = new RaidForm(m); if (f.ShowDialog(o) == DialogResult.OK) return f; f.Dispose(); return null; }; public static Func<Form, List<Vol>, string, string> Pick = (o, l, note) => { using (var f = new MoveForm(l, note)) return f.ShowDialog(o) == DialogResult.OK ? f.Letter : null; };
  public DiskPage(int w, int h, Func<string> distro, Action<string> moveTo, Action<string> alarm) {
    this.distro = distro; this.moveTo = moveTo; this.alarm = alarm; Size = new Size(w, h); BackColor = Color.White; Func<int, int> px = Ui.Px; int y = 0;
    Action<string> title = t => { Controls.Add(new Label { Text = t, AutoSize = true, Font = new Font("Segoe UI Semibold", 9.75f), Location = new Point(-px(2), y) }); y += px(26); };
    Func<string, string, Action, bool, Pill> button = (t, icon, a, main) => { var b = (Pill)Dlg.Btn(t, a, main); b.Icon = icon; b.AutoSize = false; b.Margin = Padding.Empty; Controls.Add(b); return b; };
    title("Kho S3 đang nằm ở"); where = new Label { AutoSize = false, AutoEllipsis = true, UseMnemonic = false, ForeColor = Skin.Mute, Bounds = new Rectangle(0, y, w - px(190), px(40)) }; Controls.Add(where); move = button("Chuyển sang ổ khác", "\uE8DE", Move1, false); move.SetBounds(w - px(180), y - px(14), px(180), px(38)); y += px(50);
    Func<int, string, string[], int[], ListView> list = (tall, name, cols, part) => { var l = new ListView { View = View.Details, FullRowSelect = true, HideSelection = false, MultiSelect = false, HeaderStyle = ColumnHeaderStyle.Nonclickable, BorderStyle = BorderStyle.FixedSingle, Bounds = new Rectangle(0, y, w, tall), AccessibleName = name, ShowItemToolTips = true }; int room = w - px(24); for (int i = 0; i < cols.Length; i++) l.Columns.Add(cols[i], room * part[i] / 100); Controls.Add(l); y += tall + px(12); return l; };
    title("Ổ trong máy"); disks = list(px(148), "Ổ trong máy", new[] { "Ổ", "Loại", "Dung lượng", "Ký tự", "Tình trạng", "Đang dùng cho" }, new[] { 31, 12, 13, 9, 13, 22 }); title("RAID của Windows"); raids = list(px(84), "RAID của Windows", new[] { "Tên", "Kiểu", "Dùng được", "Ký tự", "Tình trạng" }, new[] { 26, 26, 14, 10, 24 });
    int gap = px(10), bw = (w - gap * 3) / 4; make = button("Tạo RAID", Skin.Plus, MakeIt, true); var win = button("Thay ổ, sửa RAID", "\uE90F", () => Ui.OpenDrive("ms-settings:storagespaces"), false); var man = button("Quản lý đĩa", "\uEDA2", () => Ui.OpenDrive("diskmgmt.msc"), false); var again = button("Xem lại", Skin.Again, () => Load1(), false); var row = new[] { make, win, man, again }; for (int i = 0; i < 4; i++) row[i].SetBounds(i * (bw + gap), y, bw, px(38)); y += px(44);
    foot = new Label { AutoSize = false, AutoEllipsis = true, UseMnemonic = false, ForeColor = Skin.Mute, Bounds = new Rectangle(0, y, w, px(22)) }; Controls.Add(foot); VisibleChanged += (s, e) => { if (Visible) Load1(); }; move.Enabled = make.Enabled = false;
  }
  void Say(string t, bool bad = false) { foot.ForeColor = bad ? Board.Of(Mood.Bad) : Skin.Mute; foot.Text = t; }
  public static string State(string h) { return h == "Healthy" ? "Tốt" : h == "Warning" ? "Cảnh báo" : h == "Unhealthy" ? "Sắp hỏng" : h == "" ? "?" : "Không rõ"; }
  public static string Use(PDisk d) { return d.Raid != "" ? "RAID " + d.Raid : d.Free ? "Trống, tạo RAID được" : d.Bus == "RAID" ? "RAID phần cứng" : d.Letters.Contains(Environment.SystemDirectory.Substring(0, 1)) ? "Windows" : d.Letters.Count > 0 ? "Có dữ liệu" : "Đã chia phân vùng"; }
  /** Xem lại danh sách. Chạy ngầm mỗi 30 phút để báo khi ổ yếu hoặc RAID mất ổ. */
  public void Watch() { if (!loading && !busy && (DateTime.Now - checkedAt).TotalMinutes >= 30) Load1(); }
  public async void Load1() {
    if (loading) return; loading = true; checkedAt = DateTime.Now; if (Visible) Say("Đang xem các ổ..."); try {
      var m = await Task.Run(() => Disks.Look()); if (IsDisposed) return; map = m; disks.BeginUpdate(); raids.BeginUpdate(); disks.Items.Clear(); raids.Items.Clear();
      foreach (var d in m.Disks) disks.Items.Add(new ListViewItem(new[] { d.Name, d.Media == "Unspecified" || d.Media == "" ? d.Bus : d.Media + " " + d.Bus, Disks.Size(d.Size), string.Join(" ", d.Letters.Select(x => x + ":")), State(d.Health), Use(d) }) { ForeColor = d.Bad ? Board.Of(Mood.Bad) : Skin.Ink, ToolTipText = d.Name });
      foreach (var r in m.Raids) raids.Items.Add(new ListViewItem(new[] { r.Name, Disks.LevelName(r.Level), Disks.Size(r.Size), string.Join(" ", r.Letters.Select(x => x + ":")), !r.Bad ? "Tốt, " + r.Uids.Count + " ổ" : r.Op.Contains("InService") || r.Op.Contains("In Service") ? "Đang dựng lại" : "Thiếu hoặc hỏng ổ" }) { ForeColor = r.Bad ? Board.Of(Mood.Bad) : Skin.Ink }); if (m.Raids.Count == 0) raids.Items.Add(new ListViewItem("Chưa có") { ForeColor = Skin.Pale }); disks.EndUpdate(); raids.EndUpdate();
      var id = distro(); var home = string.IsNullOrEmpty(id) ? null : Disks.Home(id); var v = home == null ? null : m.Vols.FirstOrDefault(x => home.StartsWith(x.Letter + ":", StringComparison.OrdinalIgnoreCase)); long size = home == null ? 0 : Disks.HomeSize(home); where.Text = home == null ? "Chưa thấy trang S3 trên máy này." : "Ổ " + home.Substring(0, 2) + (v == null ? "" : (v.Label == "" ? "" : " (" + v.Label + ")") + ", còn trống " + Disks.Size(v.Left)) + ". Kho đang chiếm " + Disks.Size(size) + ".\n" + home;
      move.Enabled = home != null && !busy; make.Enabled = !busy; int blank = m.Disks.Count(d => d.Free); Say(m.Error ?? (blank < 2 ? "Muốn tạo RAID cần từ 2 ổ trống. Máy này có " + blank + " ổ trống." : "Có " + blank + " ổ trống, tạo RAID được."), m.Error != null);
      var bad = m.Disks.Where(d => d.Bad).Select(d => "Ổ " + d.Name + ": " + State(d.Health).ToLowerInvariant() + ".").Concat(m.Raids.Where(r => r.Bad).Select(r => "RAID " + r.Name + " thiếu hoặc hỏng ổ.")).ToList(); if (v != null && v.Size > 0 && v.Left < v.Size / 20) bad.Add("Ổ " + v.Letter + ": chứa kho S3 sắp đầy."); var now = string.Join(" ", bad); if (now != "" && now != told) alarm(now + " Hãy sao lưu ngay và mở thẻ Ổ đĩa."); told = now; if (Seen != null && m.Error == null) Seen(m, home, v, size);
    } finally { loading = false; }
  }
  public async void MakeIt() {
    if (map == null || busy) return; if (map.Disks.Count(d => d.Free) < 2) { Ui.Error("Cần ít nhất 2 ổ trống.\n\nỔ đang có phân vùng thì app không đụng tới, để không xoá nhầm dữ liệu. Nếu muốn dùng ổ đó: chép dữ liệu ra nơi khác, bấm Quản lý đĩa và tự xoá phân vùng của đúng ổ đó, rồi bấm Xem lại.\n\nỔ ghi RAID phần cứng thì đã là RAID rồi, chỉ cần bấm Chuyển sang ổ khác để dùng."); return; }
    string level, name; string[] uids; using (var f = Ask(FindForm(), map)) { if (f == null) return; level = f.Level; name = f.RaidName; uids = f.Uids; }
    var l = map.Disks.Where(d => uids.Contains(d.Uid)).ToList(); if (!Ui.Ask("Tạo " + Disks.LevelName(level) + " tên " + name + " từ " + l.Count + " ổ này?\n\n" + string.Join("\n", l.Select(d => "- " + d.Name + ", " + Disks.Size(d.Size) + " " + d.Bus)) + "\n\nCác ổ đang trống. Sau khi tạo, không rút lẻ từng ổ ra dùng riêng được." + (level == "Simple" ? "\n\nRAID 0: hỏng một ổ là mất hết dữ liệu." : ""))) return;
    busy = true; make.Enabled = move.Enabled = false; Say("Đang tạo RAID, thường mất một đến vài phút..."); int c = await Task.Run(() => Tune.Raid(level, name, uids)); if (IsDisposed) return; busy = false; while (loading) await Task.Delay(50); Load1(); while (loading) await Task.Delay(50); Say(c == 0 ? "Đã tạo RAID " + name + ". Bấm Chuyển sang ổ khác để đưa kho S3 vào đó." : Disks.Why(c), c != 0);
  }
  void Move1() { MoveIt(); }
  public void MoveIt() {
    var id = distro(); var home = string.IsNullOrEmpty(id) ? null : Disks.Home(id); if (home == null || map == null || busy) return; long size = Disks.HomeSize(home), need = size + size / 20 + 2000000000L; Func<Vol, bool> other = v => !home.StartsWith(v.Letter + ":", StringComparison.OrdinalIgnoreCase);
    var l = map.Vols.Where(v => v.Fixed && v.Fs == "NTFS" && other(v) && v.Left > need).ToList(); if (l.Count == 0) { Ui.Error("Không có ổ nào khác đủ chỗ. Cần ổ gắn trong, định dạng NTFS, còn trống ít nhất " + Disks.Size(need) + "."); return; }
    var to = Pick(FindForm(), l, "Kho đang chiếm " + Disks.Size(size) + ". Toàn bộ Ubuntu, trang và file của khách được chuyển sang ổ mới."); if (to == null) return; var disk = map.Disks.FirstOrDefault(d => d.Letters.Contains(to)); bool usb = disk != null && disk.Bus == "USB", weak = disk != null && disk.Bad;
    if (!Ui.Ask("Chuyển kho S3 sang ổ " + to + ":?\n\nTrang dừng tới khi chép xong, kho lớn có thể mất hàng giờ. Đừng tắt máy giữa chừng. Nên bấm Sao lưu trước." + (usb ? "\n\nỔ này cắm USB: lỏng dây hoặc rút ra là trang chết và có thể hỏng dữ liệu." : "") + (weak ? "\n\nỔ này đang bị Windows cảnh báo, không nên dùng." : ""))) return;
    moveTo(to + @":\FixNhanh-WSL\" + id);
  }
}
class RaidForm : Dlg {
  public string Level, RaidName; public string[] Uids;
  public RaidForm(DiskMap m) : base("Tạo RAID") {
    Note("Chỉ hiện những ổ trống. Nên chọn các ổ cùng dung lượng và cùng loại."); var free = m.Disks.Where(d => d.Free).ToList(); var pick = new CheckedListBox { CheckOnClick = true, BorderStyle = BorderStyle.FixedSingle, IntegralHeight = false, Height = Ui.Px(110) }; foreach (var d in free) pick.Items.Add(d.Name + ", " + Disks.Size(d.Size) + " " + d.Bus + (d.Bad ? " (đang cảnh báo)" : d.Bus == "USB" ? " (USB, dễ rớt)" : ""), !d.Bad && d.Bus != "USB"); Row("Ổ", pick, 380);
    var level = Row("Kiểu", Combo(Disks.Levels.Select(x => x[2]).ToArray(), 0), 380); var name = Row("Tên", new TextBox { Text = "KHO-S3", MaxLength = 24 }, 380); var note = Note(""); note.MinimumSize = new Size(Ui.Px(500), Ui.Px(64)); var ok = Btn("Tiếp tục", null, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close));
    Action draw = () => { var l = Disks.Levels[level.SelectedIndex]; var s = pick.CheckedIndices.Cast<int>().Select(i => free[i]).ToList(); bool enough = s.Count >= int.Parse(l[1]); note.Text = l[3] + "\n" + (enough ? "Dùng được khoảng " + Disks.Size(Disks.Usable(l[0], s.Select(d => d.Size).ToList())) + "." : "Chọn ít nhất " + l[1] + " ổ."); Level = l[0]; RaidName = name.Text.Trim(); Uids = s.Select(d => d.Uid).ToArray(); ok.Enabled = Disks.Valid(Level, RaidName, Uids); };
    pick.ItemCheck += (s, e) => { if (IsHandleCreated) BeginInvoke(draw); }; level.SelectedIndexChanged += (s, e) => draw(); name.TextChanged += (s, e) => draw(); ok.Click += (s, e) => { draw(); if (ok.Enabled) DialogResult = DialogResult.OK; }; draw();
  }
}
class MoveForm : Dlg {
  public string Letter;
  public MoveForm(List<Vol> l, string note) : base("Chuyển kho S3 sang ổ khác") { Note(note); var c = Row("Ổ mới", Combo(l.Select(v => v.Letter + ":" + (v.Label == "" ? "" : " " + v.Label) + ", còn trống " + Disks.Size(v.Left)).ToArray(), 0), 330); var ok = Btn("Tiếp tục", () => { Letter = l[c.SelectedIndex].Letter; DialogResult = DialogResult.OK; }, true); Foot.Controls.Add(ok); Foot.Controls.Add(Btn("Huỷ", Close)); AcceptButton = ok; }
}
}
