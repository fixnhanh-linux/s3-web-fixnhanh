using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
class Copy1 { public string Path = "", Name = ""; public long Size; public DateTime At; public bool Auto, Out; public string Where { get { return Auto ? "Tự động, trong WSL" : Out ? "Ổ " + char.ToUpperInvariant(Path[5]) + ":" + Path.Substring(6, Path.LastIndexOf('/') - 6).Replace('/', '\\') : "Trong WSL"; } } }
/** Thẻ Sao lưu: danh sách bản lưu, lịch tự động và bản chép sang ổ khác. */
class SavePage : Page {
  readonly ListView list; readonly Pill now, back, test, copy, bin, keep, pick; readonly CheckBox auto, twin; readonly ComboBox hour, count; readonly Prefs p; bool loading, stale, filling, copying; public bool Copying { get { return copying; } }
  public const string Sub = "FixNhanh-sao-luu"; static readonly Regex Good = new Regex(@"^/(var/backups/fixnhanh|mnt/[a-z])(/.*)?/fixnhanh-\d{8}-\d{6}\.tar\.gz$");
  public List<Copy1> Copies = new List<Copy1>(); DateTime tried = DateTime.MinValue; string failed;
  public SavePage(MainForm m, int w, int h, Prefs prefs) : base(m, w, h) {
    p = prefs; Title("Các bản sao lưu"); list = List(Ui.Px(196), "Các bản sao lưu", new[] { "Lúc", "Dung lượng", "Nằm ở" }, new[] { 36, 14, 50 }); list.SelectedIndexChanged += (s, e) => Buttons();
    now = Make("Sao lưu ngay", "\uE74E", () => Main.Backup(), true); back = Make("Khôi phục", "\uE81C", () => { var c = Picked; if (c != null) Main.RestoreFrom(c.Path, c.Name + ", lưu lúc " + c.At.ToString("HH:mm dd/MM/yyyy")); }); test = Make("Kiểm tra", "\uE73E", Test); copy = Make("Chép ra ổ khác", "\uE8C8", CopyIt); bin = Make("Xoá", Skin.Bin, Delete); Row(now, back, test, copy, bin); Y += Ui.Px(8);
    Title("Tự sao lưu mỗi ngày"); auto = Tick("Bật, trang dừng ít phút lúc sao lưu", v => Plan()); int x = 0; Func<string, int, int> text = (t, at) => { var l = new Label { Text = t, AutoSize = true, Location = new Point(at, Y + Ui.Px(8)) }; Controls.Add(l); return l.PreferredWidth; }; Func<string[], int, string, int, ComboBox> combo = (l, i, name, at) => { var c = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = Ui.Px(110), AccessibleName = name, Location = new Point(at, Y) }; c.Items.AddRange(l); c.SelectedIndex = Math.Max(0, i); Skin.Dress(c); Controls.Add(c); return c; };
    x += text("Lúc", x) + Ui.Px(6); hour = combo(Enumerable.Range(0, 24).Select(i => i.ToString("00") + ":00").ToArray(), int.Parse(p.At.Substring(0, 2)), "Giờ sao lưu", x); x += Ui.Px(126); x += text("Giữ", x) + Ui.Px(6); var ks = new[] { 3, 5, 7, 14, 30 }; count = combo(ks.Select(k => k + " bản").ToArray(), Array.IndexOf(ks, p.Keep), "Số bản giữ lại", x); keep = Make("Lưu lịch", null, () => { p.At = hour.Text; p.Keep = int.Parse(count.Text.Split(' ')[0]); p.Save(); Main.SetDaily(true); }); keep.SetBounds(x + Ui.Px(122), Y - Ui.Px(1), Ui.Px(100), Ui.Px(34)); Y += Ui.Px(50);
    Title("Chép thêm một bản sang ổ khác"); twin = Tick("", v => { if (v && p.CopyTo == "") Choose(); else { p.Copy = v; p.Save(); States(); if (v) Twin(true); } }); pick = Make("Chọn thư mục", Skin.Open, Choose); pick.SetBounds(w - Ui.Px(150), Y - Ui.Px(32), Ui.Px(150), Ui.Px(34)); Y += Ui.Px(8); Line(Ui.Px(40)).Text = "Hỏng ổ đang chứa kho thì mất luôn bản lưu nằm cùng ổ. App tự chép bản mới nhất sang đây, giữ đúng số bản đã chọn.";
    VisibleChanged += (s, e) => { if (Visible) { States(); Load1(); } }; States(); Buttons();
  }
  CheckBox Tick(string t, Action<bool> a) { var c = new CheckBox { Text = t, AutoSize = true, UseMnemonic = false, AutoEllipsis = true, Location = new Point(0, Y) }; c.CheckedChanged += (s, e) => { if (!filling) a(c.Checked); }; Controls.Add(c); Y += Ui.Px(30); return c; }
  Copy1 Picked { get { return list.SelectedItems.Count == 0 ? null : list.SelectedItems[0].Tag as Copy1; } }
  void Buttons() { bool free = !Busy1 && !Main.Busy, on = free && Picked != null; now.Enabled = free; foreach (var b in new[] { back, test, copy, bin }) b.Enabled = on; keep.Enabled = pick.Enabled = twin.Enabled = free; auto.Enabled = free && Main.Last != null && Main.Last.Site; }
  public void States() { filling = true; twin.Text = p.CopyTo == "" ? "Chưa chọn thư mục" : "Tự chép sang " + (p.CopyTo.Length > 46 ? p.CopyTo.Substring(0, 43) + "..." : p.CopyTo); twin.Checked = p.Copy && p.CopyTo != ""; auto.Checked = Main.Last != null && Main.Last.Auto; filling = false; Buttons(); }
  /** Lịch vừa đổi từ web: cập nhật các ô chọn. */ public void Remind() { hour.SelectedIndex = int.Parse(p.At.Substring(0, 2)); int i = count.Items.IndexOf(p.Keep + " bản"); if (i >= 0) count.SelectedIndex = i; States(); }
  void Plan() { Main.SetDaily(auto.Checked); }
  static string Dir(string win) { return Wsl.PathOf(win).TrimEnd('/'); }
  /** Chỉ lấy file có đúng tên do app đặt, nên các lệnh sau không bao giờ đụng tới file khác. */
  public async void Load1() {
    if (string.IsNullOrEmpty(Main.Distro)) return; if (loading) { stale = true; return; } loading = true; stale = false; try {
      var dirs = new[] { p.Folder, p.CopyTo == "" ? "" : Path.Combine(p.CopyTo, Sub) }.Where(d => d != "" && Directory.Exists(d) && Wsl.PathOf(d) != null).Select(Dir).Distinct();
      var r = await Wsl.Bash(Main.Distro, "echo tz=$(date +%z); for f in /var/backups/fixnhanh/fixnhanh-*.tar.gz /var/backups/fixnhanh/tu-dong/fixnhanh-*.tar.gz" + string.Concat(dirs.Select(d => " " + Wsl.Quote(d) + "/fixnhanh-*.tar.gz")) + "; do [ -f \"$f\" ] && stat -c '%s|%n' \"$f\"; done; true", 40); if (IsDisposed) return; var l = new List<Copy1>(); var z = Regex.Match(r.Text, @"^tz=([+-])(\d\d)(\d\d)", RegexOptions.Multiline); var off = !z.Success ? TimeZoneInfo.Local.GetUtcOffset(DateTime.Now) : new TimeSpan(int.Parse(z.Groups[2].Value), int.Parse(z.Groups[3].Value), 0); if (z.Success && z.Groups[1].Value == "-") off = off.Negate(); // tên file theo giờ của Linux, có thể khác múi giờ Windows
      foreach (var x in r.Text.Split('\n')) { int i = x.IndexOf('|'); if (i < 1 || !Good.IsMatch(x.Substring(i + 1))) continue; var f = x.Substring(i + 1); var c = new Copy1 { Path = f, Name = f.Substring(f.LastIndexOf('/') + 1), Auto = f.StartsWith("/var/backups/fixnhanh/tu-dong/"), Out = f.StartsWith("/mnt/") }; long.TryParse(x.Substring(0, i), out c.Size); DateTime.TryParseExact(c.Name.Substring(9, 15), "yyyyMMdd-HHmmss", null, System.Globalization.DateTimeStyles.None, out c.At); if (c.At > DateTime.MinValue) c.At = new DateTimeOffset(c.At, off).LocalDateTime; l.Add(c); }
      Copies = l.OrderByDescending(c => c.At).ThenBy(c => c.Out).ToList(); Fill(list, Copies.Select(c => new ListViewItem(new[] { c.At.ToString("HH:mm dd/MM/yyyy") + ((DateTime.Now - c.At).TotalDays < 31 ? "  (" + Ago(c.At) + ")" : ""), Disks.Size(c.Size), c.Where }) { Tag = c, Name = c.Path, ToolTipText = c.Path }), "Chưa có bản nào"); Buttons(); Main.CopiesSeen();
      if (Foot == "" || Foot.StartsWith("Có ") || Foot.StartsWith("Chưa có bản")) Say(Copies.Count == 0 ? "Chưa có bản sao lưu nào. Nên bấm Sao lưu ngay." : "Có " + Copies.Count + " bản, tổng " + Disks.Size(Copies.Sum(c => c.Size)) + ".", Copies.Count == 0);
    } finally { loading = false; } if (stale && !IsDisposed) Load1();
  }
  async Task<bool> Work(string what, string script, int seconds, string done) { Busy1 = true; Buttons(); Say(what); var r = await Wsl.Bash(Main.Distro, script, seconds); if (IsDisposed) return false; Busy1 = false; var why = r.Text.Split('\n').Select(x => x.Trim()).LastOrDefault(x => x != ""); Say(r.Ok ? done : why ?? "Không làm được.", !r.Ok); Buttons(); return r.Ok; }
  public async void Test() { var c = Picked; if (c == null || Busy1) return; await Work("Đang đọc hết bản lưu để kiểm tra...", "l=$(tar -tzf " + Wsl.Quote(c.Path) + " 2>/dev/null) || { echo 'Bản này bị hỏng, không dùng để khôi phục được.'; return 1; }\nfor x in '^\\.env$' '^s3-fixnhanh_app/_data/app\\.db$' '^s3-fixnhanh_minio/_data/'; do grep -q \"$x\" <<<\"$l\" || { echo 'Bản này thiếu dữ liệu, không dùng để khôi phục được.'; return 1; }; done", 6 * 3600, "Bản lúc " + c.At.ToString("HH:mm dd/MM/yyyy") + " còn tốt, khôi phục được."); }
  static string CopyLine(string from, string dir) { return "[ -d " + Wsl.Quote(dir) + " ] || { echo 'WSL chưa thấy ổ này. Ổ vừa cắm thì hãy khởi động lại WSL, hoặc chọn ổ gắn trong.'; return 1; }\nn=$(basename " + from + "); t=" + Wsl.Quote(dir) + "\n"; }
  const string Safe = "[ \"$(df -Pm \"$t\" | awk 'NR==2{print $4}')\" -gt \"$(( $(stat -c %s \"$f\") / 1048576 + 50 ))\" ] || { echo 'Ổ đích không đủ chỗ.'; return 1; }\nrm -f \"$t/$n.dang-chep\"; cp -- \"$f\" \"$t/$n.dang-chep\" && cmp -s -- \"$f\" \"$t/$n.dang-chep\" && mv -- \"$t/$n.dang-chep\" \"$t/$n\" || { rm -f \"$t/$n.dang-chep\"; echo 'Chép không xong hoặc bản chép bị sai lệch.'; return 1; }\n";
  public async void CopyIt() {
    var c = Picked; if (c == null || Busy1) return; var dir = MainForm.AskDir(Main, p.CopyTo != "" ? p.CopyTo : App.Home); if (dir == null) return; if (Wsl.PathOf(dir) == null) { Ui.Error("Hãy chọn thư mục trên ổ của máy này, không chọn ổ mạng."); return; } var to = Dir(dir); if (c.Path == to + "/" + c.Name) { Say("Bản này đang nằm ở đó rồi."); return; }
    if (await Work("Đang chép...", "f=" + Wsl.Quote(c.Path) + "\n" + CopyLine("\"$f\"", to) + Safe, 6 * 3600, "Đã chép sang " + dir + ".")) Load1();
  }
  public async void Delete() { var c = Picked; if (c == null || Busy1 || !Good.IsMatch(c.Path)) return; if (!Ui.Ask("Xoá hẳn bản sao lưu này?\n\n" + c.At.ToString("HH:mm dd/MM/yyyy") + ", " + Disks.Size(c.Size) + "\n" + c.Where + "\n\nKhông lấy lại được." + (Copies.Count == 1 ? " Đây là bản duy nhất." : ""))) return; if (await Work("Đang xoá...", "rm -f -- " + Wsl.Quote(c.Path), 60, "Đã xoá bản lúc " + c.At.ToString("HH:mm dd/MM/yyyy") + ".")) Load1(); }
  public void Choose() { var dir = MainForm.AskDir(Main, p.CopyTo != "" ? p.CopyTo : App.Home); if (dir == null) { States(); return; } if (Wsl.PathOf(dir) == null) { Ui.Error("Hãy chọn thư mục trên ổ của máy này, không chọn ổ mạng."); States(); return; }
    var home = Disks.Home(Main.Distro ?? ""); if (home != null && home.Length > 0 && char.ToUpperInvariant(home[0]) == char.ToUpperInvariant(dir[0]) && !Ui.Ask("Thư mục này nằm cùng ổ " + dir.Substring(0, 2) + " với kho S3, ổ hỏng thì mất cả hai. Vẫn dùng?")) { States(); return; } p.CopyTo = dir; p.Copy = true; p.Save(); States(); Twin(true); }
  /** Chép bản mới nhất nằm trong WSL sang ổ khác. Tự chạy mỗi 30 phút; bản đã chép rồi thì bỏ qua. */
  public async void Twin(bool say = false) {
    if (copying || !p.Copy || p.CopyTo == "" || string.IsNullOrEmpty(Main.Distro) || (!say && (DateTime.Now - tried).TotalMinutes < 30)) return; copying = true; tried = DateTime.Now; string bad = null; bool fresh = false; try {
      if (!Directory.Exists(p.CopyTo)) bad = "Không thấy thư mục " + p.CopyTo + "."; else {
        Directory.CreateDirectory(Path.Combine(p.CopyTo, Sub)); if (say) Say("Đang chép bản mới nhất sang " + p.CopyTo + "...");
        var r = await Wsl.Bash(Main.Distro, "f=$(for x in /var/backups/fixnhanh/fixnhanh-*.tar.gz /var/backups/fixnhanh/tu-dong/fixnhanh-*.tar.gz; do [ -f \"$x\" ] && echo \"$(basename \"$x\") $x\"; done | sort | tail -1 | cut -d' ' -f2-)\n[ -n \"$f\" ] || { echo KHONG-CO; return 0; }\n" + CopyLine("\"$f\"", Dir(Path.Combine(p.CopyTo, Sub))) + "[ -e \"$t/$n\" ] && return 0\n" + Safe + "echo DA-CHEP\nls \"$t\" | grep -E '^fixnhanh-[0-9]{8}-[0-9]{6}\\.tar\\.gz$' | sort -r | tail -n +" + (p.Keep + 1) + " | while read -r x; do rm -f -- \"$t/$x\"; done", 6 * 3600); if (IsDisposed) return;
        fresh = r.Text.Contains("DA-CHEP"); if (!r.Ok) bad = r.Text.Split('\n').Select(x => x.Trim()).LastOrDefault(x => x != "") ?? "Không rõ lý do."; else if (say || fresh) Say(fresh ? "Đã chép bản mới nhất sang " + p.CopyTo + "." : r.Text.Contains("KHONG-CO") ? "Chưa có bản nào trong WSL để chép. Bật tự sao lưu mỗi ngày để có." : "Bản mới nhất đã có ở " + p.CopyTo + "."); }
    } catch (Exception e) { bad = e.Message; } finally { copying = false; }
    if (IsDisposed) return; if (bad != null) { Say("Chưa chép được sang ổ khác. " + bad, true); if (failed != bad) Main.Alarm("Chưa chép được bản sao lưu sang ổ khác. " + bad); } failed = bad; if (fresh && Visible) Load1();
  }
}
}
