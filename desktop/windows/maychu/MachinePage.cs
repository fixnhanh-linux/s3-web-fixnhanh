using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Microsoft.Win32;

namespace FixNhanh {
/** Thẻ Quản lý máy: thông tin máy, mọi thứ đang chạy trong Docker, tắt và khởi động lại máy. */
class MachinePage : Page {
  [DllImport("kernel32.dll")] static extern ulong GetTickCount64();
  readonly Label info; readonly ListView list; readonly Pill start, stop, again, logs, wsl, boot, off, task; readonly Timer clock = new Timer { Interval = 1000 }; DateTime next = DateTime.MinValue; bool mine; string linux = "";
  /** Gọi shutdown.exe của Windows. */ public static Func<string, bool> Power = a => { using (var q = Process.Start(new ProcessStartInfo(System.IO.Path.Combine(Environment.SystemDirectory, "shutdown.exe"), a) { UseShellExecute = false, CreateNoWindow = true })) return q.WaitForExit(15000) && q.ExitCode == 0; };
  public string Sum { get { return info.Text.Replace("\n", " ") + "|" + string.Join(";", list.Items.Cast<ListViewItem>().Select(i => string.Join(",", i.SubItems.Cast<ListViewItem.ListViewSubItem>().Select(z => z.Text)))); } }
  public MachinePage(MainForm m, int w, int h) : base(m, w, h) {
    Title("Máy " + Environment.MachineName); info = Line(Ui.Px(66)); Y += Ui.Px(6); Title("Đang có trong Docker"); list = List(Ui.Px(270), "Các phần trong Docker", new[] { "Tên", "Tình trạng", "Bộ xử lý", "Bộ nhớ", "Cổng" }, new[] { 31, 24, 11, 13, 21 }); list.SelectedIndexChanged += (s, e) => Buttons();
    start = Make("Bật", "\uE768", () => Do1("Đang bật ", "start", "Đã bật ")); stop = Make("Tắt", "\uE71A", () => { if (Ui.Ask("Tắt " + Picked + "?\n\nPhần này ngừng chạy tới khi bạn bật lại. Dữ liệu vẫn giữ.")) Do1("Đang tắt ", "stop", "Đã tắt "); }); again = Make("Khởi động lại", Skin.Again, () => { if (Ui.Ask("Khởi động lại " + Picked + "? Phần này ngắt vài giây.")) Do1("Đang khởi động lại ", "restart", "Đã khởi động lại "); }); logs = Make("Nhật ký", Skin.Lines, () => { using (var f = new LogForm(Main.Distro, "docker logs -t --tail 300 " + Picked + " 2>&1", "Nhật ký " + Picked)) f.ShowDialog(Main); }); Row(start, stop, again, logs);
    wsl = Make("Khởi động lại WSL", "\uE756", () => { if (Ui.Ask("Khởi động lại WSL?\n\nMọi thứ chạy trong Linux ngắt khoảng một phút, gồm trang S3 và web Nhịp VPS, rồi tự chạy lại.")) Main.RestartWsl("Đã khởi động lại WSL."); }); boot = Make("Khởi động lại máy", "\uE777", () => PowerIt(true)); off = Make("Tắt máy", "\uE7E8", () => PowerIt(false)); task = Make("Task Manager", "\uE9D9", () => { try { Process.Start(new ProcessStartInfo("taskmgr.exe") { UseShellExecute = true }).Dispose(); } catch (System.ComponentModel.Win32Exception) { } }); Row(wsl, boot, off, task);
    clock.Tick += (s, e) => { if (Visible && Main.Visible && DateTime.Now >= next) { Facts(); if (!Main.Busy && !string.IsNullOrEmpty(Main.Distro) && Main.Last != null) Load1(); } }; clock.Start(); Disposed += (s, e) => clock.Dispose(); VisibleChanged += (s, e) => { if (Visible) { next = DateTime.MinValue; Facts(); Buttons(); } }; Fill(list, new ListViewItem[0], "Đang xem..."); Facts(); Buttons();
  }
  static string Reg(string key, string name) { try { using (var k = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64).OpenSubKey(key)) return k == null ? "" : Convert.ToString(k.GetValue(name)).Trim(); } catch (System.Security.SecurityException) { return ""; } }
  void Facts() {
    const string nt = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion"; int build; int.TryParse(Reg(nt, "CurrentBuild"), out build); var win = Reg(nt, "ProductName"); if (build >= 22000) win = win.Replace("Windows 10", "Windows 11"); // Windows 11 vẫn ghi tên cũ trong registry
    var ip = new List<string>(); try { foreach (var n in NetworkInterface.GetAllNetworkInterfaces()) if (n.OperationalStatus == OperationalStatus.Up && n.GetIPProperties().GatewayAddresses.Count > 0) ip.AddRange(n.GetIPProperties().UnicastAddresses.Where(a => a.Address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork).Select(a => a.Address.ToString())); } catch (NetworkInformationException) { }
    info.Text = win + " " + Reg(nt, "DisplayVersion") + ", " + Regex.Replace(Reg(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0", "ProcessorNameString"), @"\s+", " ") + ", " + Board.Gb(Tune.Memory()[1]) + " bộ nhớ\nĐịa chỉ trong mạng nhà: " + (ip.Count == 0 ? "chưa có mạng" : string.Join(", ", ip)) + ". Máy đã chạy " + Long(GetTickCount64() / 1000.0) + "." + "\n" + linux;
  }
  string Picked { get { return list.SelectedItems.Count == 0 ? "" : list.SelectedItems[0].Name; } }
  /** Các phần của trang S3 do mục Trang S3 trông: tắt ở đây thì app lại tự bật lên. */ static bool Ours(string n) { return n.StartsWith("s3-fixnhanh-"); }
  void Buttons() { var n = Picked; bool ok = n != "" && !Busy1 && !Main.Busy, up = ok && (string)list.SelectedItems[0].Tag == "running"; start.Enabled = ok && !up; stop.Enabled = up && !Ours(n); again.Enabled = up; logs.Enabled = n != ""; wsl.Enabled = boot.Enabled = off.Enabled = !Busy1 && !Main.Busy || Main.Going; boot.Text = Main.Going ? "Huỷ, không tắt nữa" : "Khởi động lại máy"; if (Main.Going) wsl.Enabled = off.Enabled = false; }
  static string Vn(string s) { return Regex.Replace(s.Replace("Up ", "Chạy ").Replace("(healthy)", "").Replace("(unhealthy)", "có lỗi").Replace("(health: starting)", "đang khởi động").Replace("Restarting", "Đang khởi động lại").Replace("Exited", "Đã tắt").Replace("Created", "Chưa chạy").Replace("Paused", "tạm dừng").Replace("Less than a second", "1 giây").Replace("About a minute", "1 phút").Replace("About an hour", "1 giờ"), @"\b(second|minute|hour|day|week|month|year)s?\b", m => m.Groups[1].Value == "second" ? "giây" : m.Groups[1].Value == "minute" ? "phút" : m.Groups[1].Value == "hour" ? "giờ" : m.Groups[1].Value == "day" ? "ngày" : m.Groups[1].Value == "week" ? "tuần" : m.Groups[1].Value == "month" ? "tháng" : "năm").Replace(" ago", " trước").Trim(); }
  static string Ports(string s) { return string.Join(", ", Regex.Matches(s, @"(?:([\d.]+):)?(\d+(?:-\d+)?)->").Cast<Match>().Select(m => m.Groups[2].Value + (m.Groups[1].Value == "127.0.0.1" ? " (chỉ máy này)" : "")).Distinct()); }
  public async void Load1(string after = null) {
    if (Busy1 || !Ready()) return; Busy1 = mine = true; next = DateTime.Now.AddSeconds(10); try {
      var r = await Wsl.Bash(Main.Distro, "echo \"L|$(. /etc/os-release; echo $PRETTY_NAME)|$(hostname -I | cut -d' ' -f1)|$(nproc)|$(free -m | awk '/^Mem/{print $3 \"|\" $2}')\"\ndocker ps -a --format 'C|{{.Names}}|{{.State}}|{{.Status}}|{{.Ports}}' || return 1\ndocker stats --no-stream --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.NetIO}}|{{.BlockIO}}'", 40); if (IsDisposed) return;
      var rows = r.Text.Split('\n').Select(x => x.Trim().Split('|')).ToList(); var l = rows.FirstOrDefault(x => x[0] == "L" && x.Length == 6); long a, b; if (l != null) { long.TryParse(l[4], out a); long.TryParse(l[5], out b); linux = "WSL: " + l[1] + ", địa chỉ " + l[2] + ", " + l[3] + " nhân, bộ nhớ " + Board.Gb(a) + " / " + Board.Gb(b) + "."; Facts(); }
      var use = rows.Where(x => x.Length == 5 && x[0] != "C").GroupBy(x => x[0]).ToDictionary(g => g.Key, g => g.First());
      Fill(list, rows.Where(x => x.Length == 5 && x[0] == "C" && Regex.IsMatch(x[1], @"\A[a-zA-Z0-9][a-zA-Z0-9_.-]*\z")).OrderBy(x => !Ours(x[1])).ThenBy(x => x[1]).Select(x => { string[] u; use.TryGetValue(x[1], out u); bool up = x[2] == "running"; return new ListViewItem(new[] { x[1], Vn(x[3]), u == null ? "" : u[1], u == null ? "" : u[2].Split('/')[0].Trim().Replace("iB", "B"), Ports(x[4]) }) { Name = x[1], Tag = x[2], ToolTipText = x[1] + ": " + x[3], ForeColor = x[3].Contains("unhealthy") || x[2] == "restarting" ? Board.Of(Mood.Bad) : up ? Skin.Ink : Skin.Pale }; }), r.Ok ? "Chưa có gì" : "Docker chưa chạy");
    } finally { Busy1 = mine = false; } if (IsDisposed) return; Buttons(); if (after != null) Say(after);
  }
  public bool Working { get { return Busy1 && !mine; } }
  async void Do1(string what, string job, string done) {
    var n = Picked; for (int i = 0; i < 300 && mine; i++) await System.Threading.Tasks.Task.Delay(100); if (n == "" || Busy1 || Main.Busy || IsDisposed) { Say("Đang bận việc khác, thử lại sau ít giây.", true); return; } Busy1 = true; Buttons(); Say(what + n + "..."); var r = await Wsl.Bash(Main.Distro, "docker " + job + " " + Wsl.Quote(n), 120); if (IsDisposed) return; Busy1 = false; if (r.Ok) Load1(done + n + "."); else { Say(TunnelPage.Why(r), true); Buttons(); }
  }
  public void PowerIt(bool again) {
    if (Main.Going) { Main.PowerBack(); return; }
    if (!Ui.Ask((again ? "Khởi động lại máy này?" : "Tắt máy này?") + "\n\nTrang S3, web Nhịp VPS và mọi app đang mở đều dừng. App tắt gọn Docker trước rồi mới " + (again ? "khởi động lại" : "tắt") + ". Hãy lưu việc đang làm.\n\n" + (!again ? "Tắt rồi thì phải có người tới bấm nút nguồn mới bật lại được." : "Sau khi máy lên, phải đăng nhập Windows thì trang mới chạy lại." + (Setup.AutoStart ? "" : " Bạn chưa bật Tự chạy app khi mở máy (mục Cài đặt), nên còn phải tự mở app.")))) return; Main.PowerDown(again);
  }
  public void Note(string t, bool bad) { Say(t, bad); Buttons(); }
}
}
