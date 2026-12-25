using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Kiểm tra tự động: node build.mjs --test <file.exe>, rồi chạy file đó với <thư mục> <địa chỉ web>. */
static class Tests {
  static readonly StringBuilder log = new StringBuilder(); static int bad;
  static void Ok(bool v, string name) { log.AppendLine((v ? "ok   " : "LOI  ") + name); if (!v) bad++; }
  static bool Same(Bitmap a, Bitmap b) { if (a.Size != b.Size) return false; for (int y = 0; y < a.Height; y += 3) for (int x = 0; x < a.Width; x += 7) if (a.GetPixel(x, y).ToArgb() != b.GetPixel(x, y).ToArgb()) return false; return true; }
  static Bitmap Page(int w, int h, bool repeat = false) {
    var b = new Bitmap(w, h, System.Drawing.Imaging.PixelFormat.Format32bppPArgb); var r = new Random(3);
    using (var g = Graphics.FromImage(b)) using (var f = new Font("Segoe UI", 11)) { g.Clear(Color.White); for (int y = 10; y < h - 20; y += 26) if (r.Next(6) > 0) g.DrawString(repeat ? "Dòng giống nhau " + (y / 26 % 9) : "Dòng " + y + " " + r.Next(99999), f, Brushes.Black, 12, y); g.FillRectangle(Brushes.SteelBlue, 0, h / 2, w, 60); }
    return b;
  }
  static Bitmap Frame(Bitmap page, int y, int h, int head, int foot) { var b = new Bitmap(page.Width, h, page.PixelFormat); using (var g = Graphics.FromImage(b)) { g.Clear(Color.White); g.DrawImage(page, new Rectangle(0, head, page.Width, h - head - foot), new Rectangle(0, y, page.Width, h - head - foot), GraphicsUnit.Pixel); if (head > 0) { g.FillRectangle(Brushes.Navy, 0, 0, page.Width, head); g.DrawString("Đầu trang", SystemFonts.DefaultFont, Brushes.White, 4, 4); } if (foot > 0) { g.FillRectangle(Brushes.Gray, 0, h - foot, page.Width, foot); g.DrawString("Chân trang", SystemFonts.DefaultFont, Brushes.White, 4, h - foot + 4); } } return b; }
  static void Stitch(string name, int head, int foot, bool repeat) {
    using (var p = Page(500, 3000, repeat)) {
      var s = new Stitcher(); int view = 600 - head - foot, y = 0; s.Add(Frame(p, 0, 600, head, foot)); int last = 1;
      while (last > 0) { y = Math.Min(p.Height - view, y + 230); last = s.Add(Frame(p, y, 600, head, foot)); }
      using (var got = s.Result()) { Ok(last == 0 && got.Height == p.Height + head + foot, "ghép cuộn " + name + " đúng chiều cao (" + got.Height + ")"); if (got.Height == p.Height + head + foot) using (var a = Shot.Crop(got, new Rectangle(0, head, 500, 3000))) Ok(Same(a, p), "ghép cuộn " + name + " đúng từng điểm ảnh"); }
    }
  }
  static void Pump(int ms) { var t = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < t) { Application.DoEvents(); System.Threading.Thread.Sleep(10); } }
  static void Snap(Form f, string file) { f.Show(); Pump(250); using (var b = new Bitmap(f.Width, f.Height)) { f.DrawToBitmap(b, new Rectangle(Point.Empty, f.Size)); b.Save(file); } }
  [STAThread] static int Main(string[] a) {
    var dir = a[0]; Directory.CreateDirectory(dir); Application.EnableVisualStyles(); Config.Dir = Path.Combine(dir, "cfg"); Config.Load(); Config.Now.Server = a[1]; Config.Now.Folder = Path.Combine(dir, "anh");
    if (a.Length > 4 && a[4] == "--canh") return Watch(dir, a);
    try { Run(dir, a); } catch (Exception e) { bad++; log.AppendLine("LOI  " + e); }
    File.WriteAllText(Path.Combine(dir, "ket-qua.txt"), log.ToString(), Encoding.UTF8); return bad;
  }
  /** Chạy riêng phần sao lưu cho test/backup.test.js: lệnh vào từ stdin không dùng được với app cửa sổ, nên đọc từ file lenh.txt. */
  static int Watch(string dir, string[] a) {
    Backup.Settle = 1; Backup.Every = 5; var say = Path.Combine(dir, "tin.txt"); Backup.Tell = (t, x) => { lock (log) File.AppendAllText(say, t + ": " + x + "\n"); };
    Ui.Test = x => { lock (log) File.AppendAllText(say, "Hộp thoại: " + x + "\n"); };
    Application.ThreadException += (s, e) => Ui.Test("LOI LUONG " + e.Exception); AppDomain.CurrentDomain.UnhandledException += (s, e) => Ui.Test("LOI CHET " + e.ExceptionObject);
    Action login = () => { string sid; Api.Call("POST", "/login", new { email = a[2], password = a[3], portal = "user" }, out sid); Config.Now.SetSession(sid); Config.Now.Email = a[2]; Config.Now.Save(); };
    // App thật chạy trong Application.Run; ở đây tự bơm sự kiện nên phải giữ ngữ cảnh giao diện, nếu không phần sau await chạy ở luồng khác.
    WindowsFormsSynchronizationContext.AutoInstall = false; System.Threading.SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
    if (Config.Now.Session == "" && !File.Exists(Path.Combine(dir, "khong-dang-nhap"))) login(); Backup.Start(); var cmd = Path.Combine(dir, "lenh.txt"); var outp = Path.Combine(dir, "tra-loi.txt");
    while (true) {
      System.Threading.Thread.Sleep(50); if (!File.Exists(cmd)) continue; string[] c; try { c = File.ReadAllLines(cmd); File.Delete(cmd); } catch (IOException) { continue; } string r = "ok";
      try {
        if (c[0] == "them") { r = Backup.Refuse(c[1]) ?? "ok"; if (r == "ok") Backup.Add(new BackupFolder { Path = c[1], Bucket = c[2], Prefix = c[3], Verify = c[5] == "1" }, c[4] == "1"); }
        else if (c[0] == "tinh-trang") r = string.Join("\n", Backup.All().Select(w => Backup.State(w) + "\t" + w.Sent + "\t" + string.Join(";", Backup.Problems(w).Select(k => k.Key + "=" + k.Value))));
        else if (c[0] == "bo") Backup.Remove(Backup.All()[int.Parse(c[1])]); else if (c[0] == "ngay") Backup.Now(); else if (c[0] == "dung") Backup.Paused = c[1] == "1"; else if (c[0] == "dang-nhap") { login(); Backup.Now(); }
        else if (c[0] == "anh") { using (var f = new BackupForm()) { Snap(f, Path.Combine(dir, "BackupForm.png")); f.Close(); } using (var f = new BackupAdd(c[1])) { f.Show(); Pump(1200); Snap(f, Path.Combine(dir, "BackupAdd.png")); f.Controls.Find("kho", true).OfType<ComboBox>().First().SelectedIndex = 0; ((Button)f.AcceptButton).PerformClick(); f.Close(); for (int i = 0; i < 150 && f.DialogResult != DialogResult.OK && !f.IsDisposed; i++) Pump(100); r = f.DialogResult + " " + f.Size; f.Close(); } }
        else if (c[0] == "thoat") { Backup.Stop(); File.WriteAllText(outp, r); return 0; }
      } catch (Exception e) { r = "LOI " + e; }
      File.WriteAllText(outp + ".tmp", r, Encoding.UTF8); File.Move(outp + ".tmp", outp);
    }
  }
  static void RealScroll() {
    // Chụp cuộn một cửa sổ thật
    using (var tall = Page(560, 2600)) using (var f = new Form { FormBorderStyle = FormBorderStyle.None, TopMost = true, StartPosition = FormStartPosition.Manual, Bounds = new Rectangle(40, 40, 600, 500), AutoScaleMode = AutoScaleMode.None }) {
      var pic = new PictureBox { Image = tall, Size = tall.Size }; var pan = new Panel { Dock = DockStyle.Fill, AutoScroll = true }; pan.Controls.Add(pic); f.Controls.Add(pan); f.Show(); pan.Focus(); Pump(300);
      Task<Bitmap> t = null; string note = null; t = Task.Run(() => Stitcher.Run(new Rectangle(40, 40, 560, 500), out note)); while (!t.IsCompleted) Pump(20);
      Ok(t.Result.Height == 2600 && Same(t.Result, tall), "chụp cuộn cửa sổ thật, cao " + t.Result.Height + " " + note); f.Close();
    }
  }
  static void Run(string dir, string[] a) {
    Stitch("trang thường", 0, 0, false); Stitch("có đầu và chân trang", 48, 30, false); Stitch("nội dung lặp", 0, 0, true);
    uint m, v; Ok(Hot.Parse("Ctrl+Shift+PrintScreen", out m, out v) && v == 44 && m == 0x4006, "đọc phím tắt"); Ok(Hot.Text(Keys.A) == null && Hot.Text(Keys.Control | Keys.D1) == "Ctrl+D1", "không nhận phím thường"); Ok(!Hot.Parse("", out m, out v), "phím trống");
    Ok(Config.CleanUrl("cloud.fixcham.cloud/") == "https://cloud.fixcham.cloud" && Config.CleanUrl("http://localhost:8088/x?y") == "http://localhost:8088" && Config.CleanUrl("ftp://x") == null, "địa chỉ web");
    var exe = Path.Combine(dir, "gan.exe"); File.WriteAllBytes(exe, new byte[5000]); Ok(Config.Embedded(exe) == null, "file chưa gắn địa chỉ"); File.AppendAllText(exe, "\nFIXNHANH-URL:https://cloud.fixcham.cloud\n"); Ok(Config.Embedded(exe) == "https://cloud.fixcham.cloud", "đọc địa chỉ gắn trong file");
    Config.Now.SetSession("abc"); Ok(Config.Now.GetSession() == "abc" && !Config.Now.Session.Contains("abc"), "phiên được mã hoá"); Config.Now.SetSession(null); Ok(Config.Now.GetSession() == null, "xoá phiên");

    var d0 = new Config(); int id = 0; foreach (var k in new[] { d0.KeyRegion, d0.KeyFull, d0.KeyWindow, d0.KeyScroll, d0.KeyLink }) { Hot.Parse(k, out m, out v); bool on = Native.RegisterHotKey(IntPtr.Zero, ++id, m, v); if (on) Native.UnregisterHotKey(IntPtr.Zero, id); Ok(on, "phím " + k + " còn trống"); }

    // Trình sửa ảnh
    var page = Page(900, 560); var ed = new Editor(Shot.Crop(page, new Rectangle(0, 0, 900, 560))); var c = ed.Pad; int n = 0;
    Action<Tool, float, float, float, float, Color> put = (t, x, y, x2, y2, k) => { c.Push(); c.Shapes.Add(new Shape { Kind = t, C = k, W = 5, P = { new PointF(x, y), new PointF(x2, y2) }, Text = "Bấm vào đây", N = ++n }); };
    put(Tool.Arrow, 420, 200, 230, 120, Color.Crimson); put(Tool.Rect, 20, 90, 220, 150, Color.Crimson); put(Tool.Ellipse, 300, 330, 480, 420, Color.RoyalBlue); put(Tool.Text, 430, 180, 430, 180, Color.Crimson); put(Tool.Blur, 10, 170, 200, 260, Color.Black); put(Tool.Cover, 10, 400, 200, 430, Color.Black); put(Tool.Marker, 20, 480, 200, 480, Color.Gold); n = 0; put(Tool.Step, 600, 100, 600, 100, Color.SeaGreen); put(Tool.Step, 660, 100, 660, 100, Color.SeaGreen); put(Tool.Line, 600, 200, 760, 260, Color.Purple);
    using (var r = c.Render()) { r.Save(Path.Combine(dir, "ve.png")); Ok(r.GetPixel(50, 415).ToArgb() == Color.Black.ToArgb(), "che kín"); var set = new HashSet<int>(); for (int y = 170; y < 260; y++) for (int x = 10; x < 200; x++) set.Add(r.GetPixel(x, y).ToArgb()); Ok(set.Count <= 10 * 5, "làm mờ còn " + set.Count + " màu, không còn nét chữ"); }
    int all = c.Shapes.Count; c.Undo(); Ok(c.Shapes.Count == all - 1, "hoàn tác"); c.Redo(); Ok(c.Shapes.Count == all, "làm lại");
    c.DoCrop(new Rectangle(10, 20, 600, 400)); Ok(c.Img.Width == 600 && c.Img.Height == 400 && c.Shapes[1].P[0].X == 10, "cắt ảnh"); c.Undo(); Ok(c.Img.Width == 900 && c.Shapes[1].P[0].X == 20, "hoàn tác cắt"); c.Shrink(0.5); Ok(c.Img.Width == 450 && c.Shapes.Count == 0, "thu nhỏ"); c.Undo();
    foreach (var k in new[] { "png", "jpg" }) { Config.Now.Format = k; string p; using (var r = c.Render()) p = Shot.Save(r); using (var r = Shot.LoadCopy(p)) Ok(r.Width == 900, "lưu và mở lại " + k + " " + new FileInfo(p).Length / 1024 + " KB"); } Config.Now.Format = "png";

    // Kéo chuột thật trong vùng vẽ qua thông điệp Windows
    ed.StartPosition = FormStartPosition.Manual; Snap(ed, Path.Combine(dir, "sua.png")); int was = c.Shapes.Count; ed.Choose(Tool.Rect); Mouse(c, 60, 60, 160, 120); Ok(c.Shapes.Count == was + 1, "kéo chuột vẽ khung"); ed.Choose(Tool.Select); Mouse(c, 60, 90, 90, 110); Ok(Math.Abs(c.Shapes.Last().P[0].X - 90 / c.Zoom) < 2, "kéo để di chuyển"); c.DeleteChosen(); Ok(c.Shapes.Count == was, "xoá nét chọn"); c.Shapes.Clear(); ed.Close();

    // Lớp phủ chọn vùng, dùng ảnh giả chứ không chụp màn hình người dùng
    foreach (var mode in new[] { Pick.Region, Pick.Color }) { var ov = new Overlay(page, new Rectangle(0, 0, 900, 560), new List<Native.Target> { new Native.Target { Win = new Rectangle(100, 80, 500, 300) } }, mode, null); ov.Show(); Pump(120); ov.MoveTo(new Point(300, 200)); ov.Update(); using (var b = new Bitmap(900, 560)) { ov.DrawToBitmap(b, new Rectangle(0, 0, 900, 560)); b.Save(Path.Combine(dir, "phu-" + mode + ".png")); } if (mode == Pick.Region) { Mouse(ov, 50, 60, 349, 259); Ok(ov.Result == new Rectangle(50, 60, 300, 200), "kéo chọn vùng " + ov.Result); } ov.Dispose(); }
    var one = new Overlay(page, new Rectangle(0, 0, 900, 560), new List<Native.Target> { new Native.Target { Win = new Rectangle(100, 80, 500, 300) } }, Pick.Region, null); one.Show(); Pump(50); Mouse(one, 200, 200, 200, 200); Ok(one.Result == new Rectangle(100, 80, 500, 300), "bấm để lấy cửa sổ " + one.Result); one.Dispose();

    // Kéo, thả rồi thao tác tại chỗ
    Func<Overlay> quick = () => { var o = new Overlay(page, new Rectangle(0, 0, 900, 560), new List<Native.Target>(), Pick.Region, null) { InPlace = true }; o.Show(); Pump(60); Mouse(o, 60, 60, 459, 259); return o; };
    var q = quick(); Ok(q.Pad != null && q.Pad.Bounds == new Rectangle(60, 60, 400, 200) && q.Visible, "thả chuột: hiện nút, chưa đóng"); var bar = q.Controls.OfType<InPlaceBar>().First(); Ok(new Rectangle(0, 0, q.Width, q.Height).Contains(bar.Bounds) && !bar.Bounds.IntersectsWith(q.Pad.Bounds), "thanh nút cạnh vùng chọn " + bar.Bounds);
    bar.Choose(Tool.Rect); Mouse(q.Pad, 20, 20, 120, 80); bar.Choose(Tool.Arrow); Mouse(q.Pad, 250, 150, 130, 60); Ok(q.Pad.Shapes.Count == 2 && q.Pad.Shapes[0].P[0] == new PointF(80, 80), "vẽ tại chỗ"); q.Refresh(); using (var b = new Bitmap(900, 560)) { q.DrawToBitmap(b, new Rectangle(0, 0, 900, 560)); b.Save(Path.Combine(dir, "tai-cho.png")); }
    Mouse(q, 465, 265, 505, 305); Ok(q.Pad.Bounds.Right > 495 && q.Pad.Bounds.X == 60, "kéo góc đổi cỡ " + q.Pad.Bounds); q.SetSel(new Rectangle(50, 50, 420, 220)); bar.Choose(Tool.Select); Mouse(q.Pad, 390, 200, 420, 210); /* toạ độ gửi tính theo vùng vẽ, mà vùng vẽ dời theo giữa chừng 15,5 */ Ok(q.Pad.Bounds == new Rectangle(95, 65, 420, 220), "kéo dời vùng " + q.Pad.Bounds); q.SetSel(new Rectangle(50, 50, 420, 220));
    List<Shape> sh; q.Take(Act.Copy); using (var o = q.Output(out sh)) Ok(o.Width == 420 && o.GetPixel(80, 30).ToArgb() == q.Pad.Shapes[0].C.ToArgb(), "ảnh ra có nét vẽ đúng chỗ"); q.Done = Act.Edit; using (var o = q.Output(out sh)) Ok(sh.Count == 2 && sh[0].P[0] == new PointF(30, 30) && o.Height == 220, "chuyển sang cửa sổ sửa còn nguyên nét"); q.Dispose();
    q = quick(); Mouse(q, 600, 300, 799, 449); Ok(q.Pad != null && q.Pad.Bounds == new Rectangle(600, 300, 200, 150), "kéo lại vùng khác"); q.SetSel(new Rectangle(0, 0, 900, 560)); bar = q.Controls.OfType<InPlaceBar>().First(); Ok(bar.Bottom <= Screen.PrimaryScreen.Bounds.Bottom && bar.Top >= 0, "toàn màn hình vẫn thấy nút"); q.Dispose();
    using (var k = new Form()) { var kb = new KeyBox("F8"); k.Controls.Add(kb); k.Show(); Native.PostMessage(kb.Handle, 0x100, (IntPtr)0x78, (IntPtr)1); Pump(80); Ok(kb.Text == "F9", "ô đổi phím nhận phím mới: " + kb.Text); Native.RegisterHotKey(k.Handle, 5, 0x4003, 0x86); kb.Text = "Ctrl+Alt+F23"; Ok(kb.Taken, "báo phím đang bị dùng"); Native.UnregisterHotKey(k.Handle, 5); kb.Text = "Ctrl+Alt+F23"; kb.Text = ""; kb.Text = "Ctrl+Alt+F23"; Ok(!kb.Taken, "phím trống thì nhận"); }
    Directory.CreateDirectory(Config.Dir); File.WriteAllText(Path.Combine(Config.Dir, "cau-hinh.json"), "{\"After\":0,\"KeyRegion\":\"F7\"}"); var keep = Config.Now; Config.Load(); Ok(Config.Now.After == 3 && Config.Now.KeyRegion == "F7", "nâng cấp giữ phím đã đổi"); Config.Now = keep;

    for (int i = 0; i < 2; i++) RealScroll();
    // Gửi lên web
    byte[] data; using (var r = Page(700, 500)) data = Shot.Encode(r, "png", 0); int top = 0; var tk = Api.UploadAsync("Ảnh thử.png", data, "image/png", null, x => top = x); while (!tk.IsCompleted) Pump(20); var link = tk.Result; Ok(link.Url.Contains("/g/") && top == 100, "gửi ảnh: " + link.Url); Config.AddLink(link);
    Ok(Config.Links()[0].Token == link.Token && Math.Abs((Config.Links()[0].Expires.ToLocalTime() - DateTime.Now).TotalHours - 72) < 1, "nhớ link và hạn");
    var big = Path.Combine(dir, "to.bin"); using (var s = File.Create(big)) { var x = new byte[40 << 20]; new Random(1).NextBytes(x); s.Write(x, 0, x.Length); } var tb = Api.UploadFileAsync(big, "mk-1", null); while (!tb.IsCompleted) Pump(20); Ok(tb.Result.Url.Contains("/g/"), "gửi file 40 MB chia phần"); File.WriteAllText(Path.Combine(dir, "link.txt"), link.Token + "\n" + tb.Result.Token);
    try { Api.Call("POST", "/login", new { email = "x@test.local", password = "sai" }); Ok(false, "sai mật khẩu phải báo lỗi"); } catch (ApiError e) { Ok(e.Status == 401, "sai mật khẩu: " + e.Message); }
    if (a.Length > 3) { string sid; Api.Call("POST", "/login", new { email = a[2], password = a[3], portal = "user" }, out sid); Config.Now.SetSession(sid); Config.Now.Email = a[2]; var me = Api.Call("GET", "/me"); Ok(sid != null && me.Count > 0, "đăng nhập"); }
    var srv = Config.Now.Server; Config.Now.Server = "http://127.0.0.1:9"; try { Api.Call("GET", "/config"); Ok(false, "mất mạng phải báo lỗi"); } catch (ApiError e) { Ok(true, "mất mạng: " + e.Message); } Config.Now.Server = srv;
    Api.Call("DELETE", "/public/drops/" + tb.Result.Token, new { manage = tb.Result.Manage });
    var low = new SettingsForm { StartPosition = FormStartPosition.Manual }; low.Show(); low.Fit(new Rectangle(0, 0, 1366, 720)); low.FocusKeys(); Pump(100); var save = (Button)low.AcceptButton; Ok(low.Scroller.VerticalScroll.Visible && !low.Scroller.HorizontalScroll.Visible && low.RectangleToScreen(low.ClientRectangle).Contains(save.RectangleToScreen(save.ClientRectangle)), "Cài đặt trên màn hình thấp: cuộn được, luôn thấy nút Lưu"); low.Close();
    foreach (var f in new Form[] { new SettingsForm(), new LoginForm(), new LinksForm(), new SetupForm(), new CountForm(3) }) { Snap(f, Path.Combine(dir, f.GetType().Name + ".png")); Ok(f.Height <= Screen.PrimaryScreen.WorkingArea.Height, f.GetType().Name + " vừa màn hình " + f.Size); f.Close(); }
  }
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, IntPtr l);
  static void Mouse(Control c, int x, int y, int x2, int y2) { Func<int, int, IntPtr> p = (i, j) => (IntPtr)((j << 16) | (i & 0xffff)); SendMessage(c.Handle, 0x201, (IntPtr)1, p(x, y)); SendMessage(c.Handle, 0x200, (IntPtr)1, p((x + x2) / 2, (y + y2) / 2)); SendMessage(c.Handle, 0x200, (IntPtr)1, p(x2, y2)); SendMessage(c.Handle, 0x202, IntPtr.Zero, p(x2, y2)); }
}
}
