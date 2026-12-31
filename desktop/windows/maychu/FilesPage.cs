using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace FixNhanh {
/** Thẻ Chép file: đưa file gửi nhanh và file trong kho của khách ra một thư mục Windows thường. Một chiều, không xoá gì ở đó. */
class FilesPage : Page {
  readonly Label where; readonly CheckBox sent, store; readonly Pill now, open, pick; readonly ListView list; readonly Prefs p; bool filling, running, stopping; string failed; DateTime next = DateTime.MinValue; int fresh;
  public const string Sub = "FixNhanh-file"; public bool Running { get { return running; } }
  /** Hỏi chỗ để. Bài thử thay bằng thư mục có sẵn. */ public static Func<Form, string, string> AskDir = (o, was) => { using (var d = new FolderBrowserDialog { Description = "Để file ở ổ hoặc thư mục nào? App tạo thư mục " + Sub + " trong đó.", SelectedPath = was }) return d.ShowDialog(o) == DialogResult.OK ? d.SelectedPath : null; };
  public string Sum { get { return sent.Checked + "|" + store.Checked + "|" + where.Text + "|" + string.Join(";", list.Items.Cast<ListViewItem>().Select(i => i.SubItems.Count > 1 ? i.SubItems[1].Text : i.Text)); } }
  public FilesPage(MainForm m, int w, int h, Prefs prefs) : base(m, w, h) {
    p = prefs; Title("Tự chép file ra thư mục thường"); Line(Ui.Px(46)).Text = "File khách gửi nằm trong kho S3, Windows không mở thẳng được. Bật mục này thì app chép ra thư mục bạn chọn, vài phút một lần, để xem và mở như file bình thường.";
    sent = Tick("File gửi nhanh (khách gửi ở mục Gửi file, không cần tài khoản)", v => Set(true, v)); store = Tick("File trong kho của khách", v => Set(false, v)); Y += Ui.Px(10);
    Title("Thư mục"); where = Line(Ui.Px(46)); Y += Ui.Px(4); now = Make("Chép ngay", Skin.Down, () => { if (running) Halt(); else Go(true); }, true); open = Make("Mở thư mục", Skin.Open, OpenIt); pick = Make("Chọn thư mục", Skin.Open, () => Choose()); Row(now, open, pick); Y += Ui.Px(8);
    Title("File chép gần đây"); list = List(Ui.Px(148), "File chép gần đây", new[] { "Lúc", "File", "Dung lượng" }, new[] { 22, 62, 16 }); list.DoubleClick += (s, e) => { if (list.SelectedItems.Count == 1 && list.SelectedItems[0].Tag is string) Show2((string)list.SelectedItems[0].Tag); };
    Line(Ui.Px(44)).Text = "Xoá hay sửa ở thư mục này không ảnh hưởng tới kho. File đã hết hạn trên web vẫn còn ở đây cho tới khi bạn xoá. File bạn đã xoá ở đây không bị chép lại."; Fill(list, new ListViewItem[0], "Chưa có file nào"); VisibleChanged += (s, e) => { if (Visible) States(); }; States();
  }
  CheckBox Tick(string t, Action<bool> a) { var c = new CheckBox { Text = t, AutoSize = true, UseMnemonic = false, Location = new Point(0, Y) }; c.CheckedChanged += (s, e) => { if (!filling) a(c.Checked); }; Controls.Add(c); Y += Ui.Px(28); return c; }
  bool On { get { return (p.OutSent || p.OutStore) && p.OutTo != ""; } }
  bool Near { get { var h = Disks.Home(Main.Distro ?? ""); return !string.IsNullOrEmpty(h) && p.OutTo != "" && char.ToUpperInvariant(h[0]) == char.ToUpperInvariant(p.OutTo[0]); } }
  void States() {
    filling = true; sent.Checked = p.OutSent; store.Checked = p.OutStore; filling = false; now.Text = running ? "Dừng" : "Chép ngay"; now.Enabled = running ? !stopping : On; open.Enabled = p.OutTo != ""; string left = ""; try { if (p.OutTo != "") left = ", còn trống " + Disks.Size(new DriveInfo(p.OutTo.Substring(0, 1)).AvailableFreeSpace); } catch (Exception) { left = ", không thấy ổ này"; }
    where.Text = p.OutTo == "" ? "Chưa chọn. Bật một trong hai mục trên, app sẽ hỏi chỗ để." : p.OutTo + left + "." + (Near ? "\nCùng ổ với kho S3: tốn chỗ gấp đôi, và không thay cho bản sao lưu." : "");
  }
  /** Ổ trong máy còn trống nhiều nhất, không phải ổ Windows. */
  static string Roomy() { try { var win = Path.GetPathRoot(Environment.SystemDirectory); return DriveInfo.GetDrives().Where(d => d.DriveType == DriveType.Fixed && d.IsReady && d.Name != win).OrderByDescending(d => d.AvailableFreeSpace).Select(d => d.Name).FirstOrDefault() ?? App.Home; } catch (Exception) { return App.Home; } }
  bool Choose() {
    var d = AskDir(Main, p.OutTo != "" ? Path.GetDirectoryName(p.OutTo) ?? Roomy() : Roomy()); if (d == null) return false; if (Wsl.PathOf(d) == null) { Ui.Error("Hãy chọn thư mục trên ổ của máy này, không chọn ổ mạng."); return false; }
    if (!string.Equals(Path.GetFileName(d.TrimEnd('\\')), Sub, StringComparison.OrdinalIgnoreCase)) d = Path.Combine(d, Sub); try { Directory.CreateDirectory(d); } catch (Exception e) { Ui.Error("Không tạo được thư mục " + d + ". " + e.Message); return false; }
    bool other = p.OutTo != d; p.OutTo = d; p.Save(); if (other) Fill(list, new ListViewItem[0], "Chưa có file nào"); if (running && other) Redo(); next = DateTime.MinValue; States(); return true;
  }
  void Set(bool quick, bool on) {
    if (on && !quick && !Ui.Ask("Chép file trong kho của khách ra thư mục thường?\n\nAi dùng máy này cũng mở được file của khách. Nên ghi việc này trong Điều khoản sử dụng.")) { States(); return; } if (on && p.OutTo == "" && !Choose()) { States(); return; }
    if (quick) p.OutSent = on; else p.OutStore = on; p.Save(); failed = null; next = DateTime.MinValue; if (running) Redo(); if (!On) Off(); States(); if (On && !running) Go(true);
  }
  async void Halt() { if (stopping) return; stopping = true; Say("Đang dừng..."); States(); while (running && stopping && !IsDisposed) { await Wsl.Bash(Main.Distro, "fixnhanh files stop", 60); await System.Threading.Tasks.Task.Delay(1500); } }
  async void Off() { Say("Đã tắt. File đã chép vẫn còn trong thư mục."); if (!string.IsNullOrEmpty(Main.Distro)) await Wsl.Bash(Main.Distro, "fixnhanh files off", 90); }
  void OpenIt() { if (Directory.Exists(p.OutTo)) Ui.OpenDrive(p.OutTo); else Say("Không thấy thư mục " + p.OutTo + ".", true); }
  void Show2(string rel) { var f = Path.Combine(p.OutTo, rel.Replace('/', '\\')); var d = Path.GetDirectoryName(f); if (Directory.Exists(d)) Ui.OpenDrive(d); else Say("Thư mục này đã bị xoá.", true); }
  /** Gọi mỗi giây từ cửa sổ chính. */ public void Auto() { if (On && !running && DateTime.Now >= next && Main.Last != null && Main.Last.Local && !Main.Busy) Go(false); }
  void Line1(string root, string t) {
    if (t.StartsWith("moi ")) { fresh++; Mark(Path.Combine(root, t.Substring(4).Replace('/', '\\'))); }
    var m = Regex.Match(t, @"^dang (\d+) (\d+) (.+)$"); if (t.StartsWith("moi ") || m.Success) { int n = fresh; try { BeginInvoke((Action)(() => { if (running && !stopping) Say(m.Success ? "Đang chép " + m.Groups[3].Value.Split('/').Last() + ", " + Small(long.Parse(m.Groups[1].Value)) + " / " + Small(long.Parse(m.Groups[2].Value)) : "Đang chép, xong " + n + " file..."); })); } catch (InvalidOperationException) { } }
  }
  public async void Go(bool say) {
    if (running || !On || !Ready()) return; var root = p.OutTo; string bad = null; running = true; stopping = false; fresh = 0; var from = DateTime.Now; if (say) Say("Đang tìm file mới..."); States(); try {
      if (!Directory.Exists(Path.GetPathRoot(root))) bad = "Không thấy ổ " + root.Substring(0, 2) + "."; else {
        Directory.CreateDirectory(root); var kinds = string.Join(",", new[] { p.OutSent ? "gui" : null, p.OutStore ? "khach" : null }.Where(x => x != null)); var r = await Wsl.Bash(Main.Distro, "fixnhanh files " + Wsl.Quote(Wsl.PathOf(root).TrimEnd('/')) + " " + kinds, 7 * 24 * 3600, t => Line1(root, t)); if (IsDisposed) return;
        var l = r.Text.Split('\n').Select(x => x.Trim()).Where(x => x != "").ToList(); try { File.SetAttributes(Path.Combine(root, ".fixnhanh"), FileAttributes.Hidden); } catch (Exception) { }
        var gan = l.Select(x => Regex.Match(x, @"^gan (\d+) (\d+) (.+)$")).Where(x => x.Success).ToList(); if (gan.Count > 0 && root == p.OutTo) Fill(list, gan.Select(x => new ListViewItem(new[] { Unix(long.Parse(x.Groups[1].Value) / 1000).ToString("HH:mm dd/MM/yyyy"), x.Groups[3].Value.Replace('/', '\\'), Small(long.Parse(x.Groups[2].Value)) }) { Tag = x.Groups[3].Value, Name = x.Groups[3].Value, ToolTipText = x.Groups[3].Value }), "");
        var end = l.LastOrDefault(x => x.StartsWith("xong ")); var why = l.LastOrDefault(x => x.StartsWith("hong ")); bool wait = stopping || l.Contains("dung") || r.Text.Contains("Dang sao luu") || r.Text.Contains("Dang chep roi");
        if (wait) Say(stopping ? "Đã dừng." : "Tạm dừng, lát nữa chép tiếp."); else if (why != null) bad = why.Substring(5); else if (end == null) bad = r.Text.Contains("sudo fixnhanh status") ? "Trang đang ở bản cũ. Hãy bấm Cập nhật để dùng mục này." : TunnelPage.Why(r); else { var n = end.Split(' '); Say(n[1] != "0" ? "Đã chép " + n[1] + " file, " + Small(long.Parse(n[2])) + "." : "Không có file mới, xem lúc " + DateTime.Now.ToString("HH:mm") + "."); }
      }
    } catch (Exception e) { bad = e.Message; } finally { running = stopping = false; var took = (DateTime.Now - from).TotalMinutes; next = DateTime.Now.AddMinutes(Math.Max(5, Math.Min(60, took * 5))); }
    if (IsDisposed) return; if (root != p.OutTo) next = DateTime.MinValue; States(); if (!On) return; if (bad != null) { Say(bad, true); var key = Regex.Replace(bad, @"\d+", ""); if (failed != key && Main.Last != null && Main.Last.Local) Main.Alarm("Chưa chép hết file ra thư mục. " + bad); failed = key; } else failed = null; if (again) { again = false; Go(true); }
  }
  static string Small(long n) { return n >= 1 << 20 ? Disks.Size(n) : n < 1024 ? n + " B" : n / 1024 + " KB"; }
  bool again; /** Vừa đổi lựa chọn lúc đang chép: dừng lần này rồi chép lại theo lựa chọn mới. */ void Redo() { again = On; Halt(); }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFile(string n, uint access, uint share, IntPtr sec, uint how, uint flags, IntPtr t);
  /** Ghi dấu "tải từ Internet", để Windows và Office cảnh giác khi mở file người lạ gửi. Giữ nguyên giờ của file. */
  public static void Mark(string f) {
    try { var at = File.GetLastWriteTimeUtc(f); using (var h = CreateFile(@"\\?\" + f + ":Zone.Identifier", 0x40000000, 7, IntPtr.Zero, 2, 0, IntPtr.Zero)) { if (h.IsInvalid) return; using (var s = new FileStream(h, FileAccess.Write)) { var b = Encoding.ASCII.GetBytes("[ZoneTransfer]\r\nZoneId=3\r\n"); s.Write(b, 0, b.Length); } } File.SetLastWriteTimeUtc(f, at); } catch (Exception) { } // ổ exFAT không có chỗ ghi dấu này
  }
}
}
