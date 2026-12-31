using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace FixNhanh {
/** Chạy app thật cho test/kho.test.js: <thư mục> <địa chỉ web> <email> <mật khẩu>, nhận lệnh từ lenh.txt, trả lời ở tra-loi.txt. */
static class KhoTests {
  [ComImport, Guid("00000122-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IDropTarget { [PreserveSig] int DragEnter(System.Runtime.InteropServices.ComTypes.IDataObject d, int keys, long pt, ref int fx); [PreserveSig] int DragOver(int keys, long pt, ref int fx); [PreserveSig] int DragLeave(); [PreserveSig] int Drop(System.Runtime.InteropServices.ComTypes.IDataObject d, int keys, long pt, ref int fx); }
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IShellItem { [PreserveSig] int BindToHandler(IntPtr c, [MarshalAs(UnmanagedType.LPStruct)] Guid h, [MarshalAs(UnmanagedType.LPStruct)] Guid i, [MarshalAs(UnmanagedType.Interface)] out object o); }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHCreateItemFromParsingName(string p, IntPtr c, [MarshalAs(UnmanagedType.LPStruct)] Guid i, [MarshalAs(UnmanagedType.Interface)] out object o);
  /** Thả vào thư mục thật bằng chính bộ nhận kéo thả của Windows Explorer. */
  static string ShellDrop(string dir, DragOut d) {
    object it, t; Marshal.ThrowExceptionForHR(SHCreateItemFromParsingName(dir, IntPtr.Zero, typeof(IShellItem).GUID, out it)); Marshal.ThrowExceptionForHR(((IShellItem)it).BindToHandler(IntPtr.Zero, new Guid("3981e225-f559-11d3-8e3a-00c04f6837d5"), typeof(IDropTarget).GUID, out t));
    var to = (IDropTarget)t; int fx = 3; int a = to.DragEnter(d, 1, 0, ref fx); int shown = fx; fx = 3; int b = to.Drop(d, 1, 0, ref fx); return a + " " + shown + " " + b + " " + fx + " " + d.Problem;
  }
  static void Snap(Form f, string file) { f.Refresh(); Application.DoEvents(); using (var b = new Bitmap(f.Width, f.Height)) { f.DrawToBitmap(b, new Rectangle(Point.Empty, f.Size)); b.Save(file); } }
  static DragOut hold;
  [STAThread] static int Main(string[] a) {
    Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false); var dir = a[0]; Directory.CreateDirectory(dir); Config.Dir = Path.Combine(dir, "cfg"); Config.Load(); S3.Ready(); Config.Now.Server = a[1]; Config.Now.Folder = Path.Combine(dir, "ve");
    var say = Path.Combine(dir, "tin.txt"); Ui.Yes = true; Ui.Test = x => { lock (say) File.AppendAllText(say, x.Replace("\n", " ") + "\n"); }; Application.ThreadException += (s, e) => Ui.Test("LOI LUONG " + e.Exception); AppDomain.CurrentDomain.UnhandledException += (s, e) => Ui.Test("LOI CHET " + e.ExceptionObject);
    Action login = () => { string sid; Api.Call("POST", "/login", new { email = a[2], password = a[3], portal = "user" }, out sid); Config.Now.SetSession(sid); Config.Now.Email = a[2]; Config.Now.Save(); };
    if (Config.Now.Session == "" && a.Length < 5) login(); int how = 0; KhoForm.Clash = (n, isUp) => { Ui.Test("TRUNG " + n); return how; };
    Dav.Log = x => { lock (say) File.AppendAllText(Path.Combine(dir, "dav.txt"), DateTime.Now.ToString("ss.fff ") + x + "\n"); }; KhoForm.Launch = x => Ui.Test("MO " + x); KhoForm.AskDir = (o, x) => Path.Combine(dir, "chon"); var f = new KhoForm(); string cmd = Path.Combine(dir, "lenh.txt"), outp = Path.Combine(dir, "tra-loi.txt"); var t = new Timer { Interval = 40 }; bool busy = false;
    t.Tick += (s, e) => {
      if (busy || !File.Exists(cmd)) return; string[] c; try { c = File.ReadAllLines(cmd); File.Delete(cmd); } catch (IOException) { return; } var r = "ok"; busy = true;
      try {
        if (c[0] == "mo") f.GoTo(c[1], c[2]);
        else if (c[0] == "ds") r = f.Loading ? "..." : string.Join("\n", f.Rows.Select(x => (x.Folder ? "D " : "F ") + x.Key)) + "\n|" + f.Status;
        else if (c[0] == "len") f.Upload(c.Skip(3).ToArray(), c[1], c[2]); else if (c[0] == "ve") f.Download(f.Rows.Where(x => c.Skip(2).Contains(x.Key)).ToList(), c[1]);
        else if (c[0] == "keo") { hold = new DragOut(c[1], f.Rows.Where(x => c.Skip(3).Contains(x.Key)).ToList()); r = ShellDrop(c[2], hold); }
        else if (c[0] == "chuyen") f.MoveTo(f.Rows.Where(x => c.Skip(3).Contains(x.Key)).ToList(), c[1], c[2]); else if (c[0] == "xoa") { f.Pick(c.Skip(1).ToArray()); f.Delete(); }
        else if (c[0] == "viec") r = string.Join("\n", Jobs.Snapshot().Select(j => j.S + "\t" + j.Name + "\t" + j.Done + "\t" + j.Error)) + "\n|" + Jobs.Locked; else if (c[0] == "trung") how = int.Parse(c[1]); else if (c[0] == "dung") Jobs.Halt(Jobs.Snapshot()); else if (c[0] == "lai") Jobs.Retry(Jobs.Snapshot()); else if (c[0] == "don") Jobs.Tidy();
        else if (c[0] == "dn") { login(); foreach (var l in Application.OpenForms.OfType<KhoLoginForm>().ToList()) l.DialogResult = DialogResult.OK; } else if (c[0] == "cua-so") r = string.Join(",", Application.OpenForms.Cast<Form>().Select(x => x.GetType().Name));
        else if (c[0] == "co") { f.WindowState = FormWindowState.Normal; f.Size = new Size(int.Parse(c[1]), int.Parse(c[2])); for (int i = 0; i < 5; i++) { Application.DoEvents(); System.Threading.Thread.Sleep(30); } var l = f.Controls.Find("files", true)[0]; r = (Native.GetWindowLong(l.Handle, -16) & 0x100000) != 0 ? "thua" : "gon"; }
        else if (c[0] == "thoat-de-cap-nhat") { using (var m = new KhoLoginForm("thu")) { m.Shown += (x, y) => { File.WriteAllText(outp, "ok"); Native.PostMessage(f.Handle, Program.Quit, IntPtr.Zero, IntPtr.Zero); }; m.ShowDialog(f); } return; }
        else if (c[0] == "tha") { var v = f.Controls.Find("empty", true)[0]; var q = v.PointToScreen(new Point(v.Width / 2, v.Height / 2)); var d = new DragEventArgs(new DataObject(DataFormats.FileDrop, c.Skip(1).ToArray()), 0, q.X, q.Y, DragDropEffects.Copy, DragDropEffects.None); Action<string> go = n => typeof(Control).GetMethod(n, System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(v, new object[] { d }); go("OnDragEnter"); r = v.Visible + " " + d.Effect + " " + ((EmptyView)v).Hot; go("OnDragDrop"); r += " " + ((EmptyView)v).Hot; }
        else if (c[0] == "luoi") r = f.GridState; else if (c[0] == "ghim") r = f.PinState; else if (c[0] == "dau") r = f.Where1; else if (c[0] == "da-chon") r = string.Join("\n", ((ListView)f.Controls.Find("files", true)[0]).SelectedIndices.Cast<int>().Select(i => f.Rows[i].Key));
        else if (c[0] == "mui-ten") { var l = (ListView)f.Controls.Find("files", true)[0]; var k = (int)(Keys)Enum.Parse(typeof(Keys), c[1]); Native.PostMessage(l.Handle, 0x100, (IntPtr)k, IntPtr.Zero); Application.DoEvents(); r = string.Join("\n", l.SelectedIndices.Cast<int>().Select(i => f.Rows[i].Key)); }
        else if (c[0] == "f8") { var w = Application.OpenForms.OfType<KhoLoginForm>().First(); var m = Message.Create(w.Handle, 0x100, IntPtr.Zero, IntPtr.Zero); typeof(KhoLoginForm).GetMethod("ProcessCmdKey", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(w, new object[] { m, Keys.F8 }); }
        else if (c[0] == "gan-trang") { var was = Config.Now.Server; var ses = Config.Now.Session; Config.Stick(c[1]); r = Config.Now.Server + "|" + (Config.Now.Session == ""); Config.Now.Server = was; Config.Now.Session = ses; Config.Now.Save(); }
        else if (c[0] == "nho") { S3.Whole = S3.Single = 6 << 20; S3.Piece = S3.Least = 5 << 20; } else if (c[0] == "sach") { string b; r = S3.Clean(c[1], out b) + "|" + b; }
        else if (c[0] == "menu-hien") { r = ""; foreach (ToolStripMenuItem m in f.MainMenuStrip.Items) { m.ShowDropDown(); Application.DoEvents(); r += string.Join("\n", m.DropDownItems.Cast<ToolStripItem>().Where(i => i.Available).Select(i => i is ToolStripSeparator ? "--" : i.Text)) + "\n==\n"; m.HideDropDown(); } }
        else if (c[0] == "the") { if (c.Length > 1) f.TabPress(c[1]); r = f.TabState; } else if (c[0] == "the-nut") r = f.TabAct(c[1], c.Length > 2 ? c[2] : null);
        else if (c[0] == "tong") r = f.JobSum; else if (c[0] == "loc") { bool ok = c.Length < 2 || f.JobPress(c[1]); r = ok ? f.JobState : "tat"; }
        else if (c[0] == "xep") r = f.Lay1; else if (c[0] == "rang") { f.Seats1(); var l = f.Gear.Items.OfType<ToolStripMenuItem>().ToList(); if (c.Length > 1) { var i = l.First(x => x.Enabled && x.Text.StartsWith(c[1])); f.BeginInvoke((Action)i.PerformClick); } else r = string.Join("\n", l.Select(x => x.Text)); }
        else if (c[0] == "ban-moi") { if (c.Length > 1) { KhoUpdate.From = c[1]; KhoUpdate.CanReplace = () => c[2] == "da-cai"; KhoUpdate.Start = x => Ui.Test("THAY " + x); f.NewCheck(c[3] == "bam"); } r = f.NewState; }
        else if (c[0] == "ban-moi-nut") { var b = (Button)f.Controls.Find(c[1], true)[0]; r = b.Visible && b.Enabled ? "ok" : "tat"; if (r == "ok") f.BeginInvoke((Action)b.PerformClick); }
        else if (c[0] == "thay-file") { int n = 0; try { KhoUpdate.Swap(c[1], c[2], () => { n++; if (c[3] == "hong") { File.WriteAllText(c[1], "do dang"); throw new IOException("hỏng"); } File.Copy(c[2], c[1], true); }, 2); } catch (IOException x) { r = x.Message; } r += "|" + n + "|" + File.ReadAllText(c[1]); }
        else if (c[0] == "ra") f.Account();
        else if (c[0] == "menu") r = string.Join("\n", f.MainMenuStrip.Items.Cast<ToolStripMenuItem>().SelectMany(m => m.DropDownItems.OfType<ToolStripMenuItem>().Select(i => m.Text + " > " + i.Text + " | " + (i.ShortcutKeyDisplayString ?? (i.ShortcutKeys == Keys.None ? "" : i.ShortcutKeys.ToString())))));
        else if (c[0] == "bam") { if (c.Length > 2) f.Pick(c.Skip(2).ToArray()); var i = f.MainMenuStrip.Items.Cast<ToolStripMenuItem>().SelectMany(m => m.DropDownItems.OfType<ToolStripMenuItem>()).First(x => x.Text == c[1] || x.Name == c[1]); f.BeginInvoke((Action)i.PerformClick); }
        else if (c[0] == "anh-menu") { foreach (ToolStripMenuItem m in f.MainMenuStrip.Items) { m.ShowDropDown(); Application.DoEvents(); using (var b = new Bitmap(m.DropDown.Width, m.DropDown.Height)) { m.DropDown.DrawToBitmap(b, new Rectangle(Point.Empty, b.Size)); b.Save(c[1] + f.MainMenuStrip.Items.IndexOf(m) + ".png"); } m.HideDropDown(); } }
        else if (c[0] == "o-dia") { var free = Mount.Letters(); var let = free[free.Length - 1]; if (c.Length > 2) let = c[2]; f.BeginInvoke((Action)(async () => { bool ok = await f.DriveStart(let, c[1]); Ui.Test("GAN " + ok + " " + Mount.Letter + " " + Dav.Port + " " + Config.Now.DriveKey); })); }
        else if (c[0] == "o-go") f.BeginInvoke((Action)(async () => Ui.Test("GO " + await f.DriveStop(false))));
        else if (c[0] == "o-cho") r = f.Visible + "|" + Mount.Letter + "|" + string.Join("|", Vault.Waiting().Select(p => p.Key + ":" + p.Error));
        else if (c[0] == "ten-kho") r = string.Join("\n", ((ListView)typeof(KhoForm).GetField("stores", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).GetValue(f)).Items.Cast<ListViewItem>().Select(i => i.Text));
        else if (c[0] == "tra-loi") Ui.Yes = c[1] == "co";
        else if (c[0] == "chon") f.Pick(c.Skip(1).ToArray());
        else if (c[0] == "phim") f.BeginInvoke((Action)(() => { var k = (Keys)Enum.Parse(typeof(Keys), c[1]); var m = Message.Create(f.Handle, 0x100, IntPtr.Zero, IntPtr.Zero); f.Controls.Find("files", true)[0].Focus(); typeof(KhoForm).GetMethod("ProcessCmdKey", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(f, new object[] { m, k }); }));
        else if (c[0] == "xem") { var p = f.Controls.Find("peek", true)[0]; var q = p.Controls.OfType<PictureBox>().First(); r = p.Visible + "|" + q.Visible + "|" + (q.Image == null ? "" : q.Image.Size.ToString()) + "|" + p.Controls.OfType<TextBox>().First().Text + "|" + p.Controls.OfType<Label>().First().Text; }
        else if (c[0] == "hop" || c[0] == "nhap" || c[0] == "nut" || c[0] == "chup" || c[0] == "dong-chon") { // hộp thoại đang mở trên cùng
          var w = Application.OpenForms.Cast<Form>().Last(); if (w == f) r = "khong"; else { Func<Control, System.Collections.Generic.IEnumerable<Control>> all = null; all = x => new[] { x }.Concat(x.Controls.Cast<Control>().SelectMany(all)); var l = all(w).ToList();
            if (c[0] == "hop") r = w.Text + "\n" + string.Join("\n", l.Where(x => x is TextBox || x is Label || x is Button).Select(x => x.Text).Concat(l.OfType<ListView>().SelectMany(v => v.Items.Cast<ListViewItem>().Select(i => "- " + string.Join(" | ", i.SubItems.Cast<ListViewItem.ListViewSubItem>().Select(s1 => s1.Text))))));
            else if (c[0] == "nhap") { var x = l.First(y => y.AccessibleName == c[1]); if (x is ComboBox) ((ComboBox)x).SelectedItem = c[2]; else if (x is CheckBox) ((CheckBox)x).Checked = c[2] == "co"; else if (x is TextBox && ((TextBox)x).Multiline) x.Text = string.Join("\r\n", c.Skip(2)); else x.Text = c[2]; if (x is NumericUpDown) ((NumericUpDown)x).Value = int.Parse(c[2]); }
            else if (c[0] == "nut") { var b = l.First(y => y is IButtonControl && y.Text == c[1]); if (!b.Enabled) r = "tat"; else w.BeginInvoke((Action)((IButtonControl)b).PerformClick); }
            else if (c[0] == "dong-chon") { var v = l.OfType<ListView>().First(); v.SelectedItems.Clear(); foreach (ListViewItem i in v.Items) if (c.Skip(1).Contains(i.Text) || c[1] == "#" + i.Index) i.Selected = true; r = v.SelectedItems.Count.ToString(); }
            else Snap(w, c[1] + ".png"); } }
        else if (c[0] == "cua") { r = f.Controls.Find("door", true)[0].Visible + " " + f.Controls.Find("files", true)[0].Visible; if (c.Length > 1) { f.WindowState = FormWindowState.Normal; f.Size = new Size(int.Parse(c[2]), int.Parse(c[3])); Application.DoEvents(); Snap(f, c[1] + ".png"); } }
        else if (c[0] == "bam-dang-nhap") f.BeginInvoke((Action)(() => ((Button)f.Controls.Find("enter", true)[0]).PerformClick()));
        else if (c[0] == "o") { var l = (ListView)typeof(KhoForm).GetField("files", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).GetValue(f); int i = f.Rows.FindIndex(x => x.Key == c[1]); if (i < 0) r = "khong"; else { var q = l.RectangleToScreen(l.GetItemRect(i)); r = q.X + " " + q.Y + " " + q.Width + " " + q.Height; } }
        else if (c[0] == "anh") { f.WindowState = FormWindowState.Normal; f.Size = new Size(1080, 680); if (c.Length > 2) f.Size = new Size(int.Parse(c[2]), int.Parse(c[3])); if (c.Length > 4) f.Pick(c.Skip(4).ToArray()); Application.DoEvents(); Snap(f, c[1] + ".png"); if (c.Length == 2) foreach (var x in new Form[] { new ClashForm(3, true), new NameForm("Đổi tên", "Tên mới", "báo cáo.docx", "Đổi tên"), new StoreAdd(), new ShareForm("kho", new Entry { Key = "a/báo cáo.docx" }), new KhoLoginForm("Mở kho file của bạn trên máy này."), new SetupForm() }) { x.Show(); Snap(x, c[1] + "-" + x.GetType().Name + ".png"); x.Close(); } }
        else if (c[0] == "thoat") { File.WriteAllText(outp, r); if (c.Length > 1) f.Close(); else typeof(KhoForm).GetMethod("Exit", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(f, null); return; }
      } catch (Exception x) { r = "LOI " + x; } finally { busy = false; }
      File.WriteAllText(outp + ".tmp", r, Encoding.UTF8); File.Move(outp + ".tmp", outp);
    };
    t.Start(); Application.Run(f); return 0;
  }
}
}
