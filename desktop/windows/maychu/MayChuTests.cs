using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace FixNhanh {
/** Chạy app thật cho test/maychu.test.js: <thư mục> <wsl giả>, nhận lệnh từ lenh.txt, trả lời ở tra-loi.txt. */
static class MayChuTests {
  static void Snap(Form f, string file) { f.Refresh(); Application.DoEvents(); using (var b = new Bitmap(f.Width, f.Height)) { f.DrawToBitmap(b, new Rectangle(Point.Empty, f.Size)); b.Save(file); } }
  [STAThread] static int Main(string[] a) {
    Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false); Dlg.NewButton = () => new Pill(); var dir = a[0]; Config.Dir = Path.Combine(dir, "cfg"); Config.Load(); Wsl.Exe = a[1]; MainForm.Grace = 0; Tune.Prefix = a[2]; Tune.Temp = Path.Combine(dir, "Rác tạm của máy"); Tune.Dumps = Path.Combine(dir, "khong-co"); Tune.WslFile = Path.Combine(dir, "wslconfig"); Updates.Api = a[3]; Updates.CanReplace = () => File.Exists(Path.Combine(dir, "da-cai")); Updates.Launch = x => Ui.Test("THAY " + File.ReadAllText(x)); MainForm.AskUpdate = (o, u) => { u.Show(); Ui.Test("HOI " + u.Say); Snap(u, Path.Combine(dir, "capnhat.png")); u.Dispose(); return "tai"; }; Disks.Shell = (x, env) => { if (env.Count == 0) return new System.Collections.Generic.KeyValuePair<int, string>(0, File.ReadAllText(Path.Combine(dir, "o-dia.json"))); File.WriteAllText(Path.Combine(dir, "raid.txt"), env["FN_LEVEL"] + "\n" + env["FN_NAME"] + "\n" + env["FN_IDS"]); return new System.Collections.Generic.KeyValuePair<int, string>(File.Exists(Path.Combine(dir, "raid-hong")) ? 11 : 0, ""); }; DiskPage.Pick = (o, l, n) => { Ui.Test("CHON " + string.Join(",", l.Select(v => v.Letter)) + " " + n); return l[0].Letter; }; DiskPage.Ask = (o, m) => { var r = new RaidForm(m); r.Show(); Snap(r, Path.Combine(dir, "taoraid.png")); r.Hide(); return r; }; var sc = Path.Combine(dir, "sc.txt"); Tune.Sc = x => { File.AppendAllText(sc, x + "\n"); var w = x.Split(' '); if (w[0] == "config") Microsoft.Win32.Registry.SetValue(@"HKEY_CURRENT_USER\" + a[2] + @"\May\SYSTEM\CurrentControlSet\Services\" + w[1], "Start", w[3] == "disabled" ? 4 : w[3] == "auto" ? 2 : 3); return 0; };
    var say = Path.Combine(dir, "tin.txt"); Ui.Yes = true; Ui.Test = x => { lock (say) File.AppendAllText(say, x.Replace("\n", " ") + "\n"); }; Application.ThreadException += (s, e) => Ui.Test("LOI LUONG " + e.Exception);
    MainForm.AskFile = o => Path.Combine(dir, "Tải về", "cài đặt.sh"); MainForm.AskBackup = o => Directory.GetFiles(Path.Combine(dir, "Sao lưu 'nhà'"))[0]; MainForm.Sure = (o, x) => true; MainForm.Console1 = (d, x) => Ui.Test("CUASO " + d + " " + x); MainForm.AskDir = (o, w) => Path.Combine(dir, "Sao lưu 'nhà'"); var f = new MainForm(false) { ShowInTaskbar = false, Opacity = 0 }; LogForm log = null;
    string cmd = Path.Combine(dir, "lenh.txt"), outp = Path.Combine(dir, "tra-loi.txt"); var t = new Timer { Interval = 40 };
    t.Tick += (s, e) => {
      if (!File.Exists(cmd)) return; string c; try { c = File.ReadAllText(cmd).Trim(); File.Delete(cmd); } catch (IOException) { return; } var r = "ok";
      try {
        switch (c.Split(' ')[0]) {
          case "xem": r = string.Join("\n", f.Busy ? "ban" : "ranh", f.Head, f.Foot, "giu=" + Wsl.Held, f.Last == null ? "" : f.Last.Auto + "|" + f.Last.Net + "|" + f.Last.MemAll + "|" + string.Join(",", f.Last.Parts.Select(p => p.Id + ":" + p.State))); break;
          case "ma": f.SetKey(c.Length > 3 ? c.Substring(3) : ""); break; case "hoimoi": f.Check().ContinueWith(z => { }); break; case "bancap": f.ShowUpdate(); break; case "xemmoi": r = (f.Fresh == null ? "" : f.Fresh.Version + "/" + string.Join(";", f.Fresh.Notes)) + "|" + f.HasNew + "|" + f.CheckError; break; case "nhin": f.Look(); break; case "battat": f.Toggle(); break; case "lai": f.Restart(); break; case "saoluu": f.Backup(); break; case "capnhat": f.UpdateSite(); break;
          case "lich": f.Site.Controls.OfType<CheckBox>().Last().Checked ^= true; break; case "khoiphuc": f.RestoreIt(); break; case "tenmien": f.Domain(); break; case "the": f.Turn(int.Parse(c.Substring(4))); break; case "xemo": r = f.Drives.Busy + "|" + f.Drives.Foot + "|" + f.Drives.Where.Replace("\n", " ") + "|" + string.Join(";", f.Drives.Controls.OfType<ListView>().SelectMany(l => l.Items.Cast<ListViewItem>()).Select(i => string.Join(",", i.SubItems.Cast<ListViewItem.ListViewSubItem>().Select(z => z.Text)))); break; case "raid": f.Drives.MakeIt(); break; case "taio": f.Drives.Load1(); break; case "chuyen": if (c.Length > 7) f.MoveStore(c.Substring(7)); else f.Drives.MoveIt(); break; case "bonho": f.Win.Apply(int.Parse(c.Substring(6))); break; case "xemwin": r = f.Win.Busy + "|" + f.Win.Foot; break; case "don": f.Win.Clean(); break;
          case "chon": { var w = f.Win.Controls.OfType<ListView>().Last(); var it = w.Items.Cast<ListViewItem>().First(x => x.Text == c.Substring(5)); it.Checked ^= true; r = it.Checked.ToString(); break; } case "dichvu": f.Win.Controls.OfType<CheckBox>().First().Checked ^= true; break; case "hieuung": f.Win.Controls.OfType<CheckBox>().Last().Checked ^= true; break; case "hoi": Ui.Yes = c.EndsWith("co"); break;
          case "dong": r = Tune.CloseApp(c.Substring(5), true) + "|" + (Tune.KeepWhy("UltraViewer_Desktop") ?? "") + "|" + (Tune.KeepWhy("AnyDesk") ?? ""); break; case "nang": r = string.Join("\n", Tune.Hogs(400).Select(x => x.Name + "|" + x.Mb + "|" + x.Why)); break; case "ve": Snap(f, c.Substring(3)); break;
          case "nhatky": if (log == null) { log = new LogForm("Ubuntu-24.04", f.Last) { ShowInTaskbar = false, Opacity = 0 }; log.Show(); } r = log.Body; break; case "venk": Snap(log, c.Substring(5)); log.Close(); log = null; break;
          case "thoat": Application.Exit(); break;
        }
      } catch (Exception x) { r = "LOI " + x; } File.WriteAllText(outp + ".tmp", r); File.Move(outp + ".tmp", outp);
    }; t.Start(); Application.Run(f); return 0;
  }
}
}
