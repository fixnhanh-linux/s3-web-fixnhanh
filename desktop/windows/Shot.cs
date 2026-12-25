using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace FixNhanh {
static class Shot {
  public static Bitmap Screen(Rectangle r, bool cursor = false) {
    var b = new Bitmap(r.Width, r.Height, PixelFormat.Format32bppPArgb);
    using (var g = Graphics.FromImage(b)) { g.CopyFromScreen(r.Location, Point.Empty, r.Size, CopyPixelOperation.SourceCopy); if (cursor) Native.DrawCursor(g, r.Location); }
    return b;
  }
  public static Bitmap Crop(Bitmap s, Rectangle r) {
    r.Intersect(new Rectangle(Point.Empty, s.Size));
    var b = new Bitmap(Math.Max(1, r.Width), Math.Max(1, r.Height), PixelFormat.Format32bppPArgb);
    using (var g = Graphics.FromImage(b)) { g.CompositingMode = CompositingMode.SourceCopy; g.DrawImage(s, new Rectangle(0, 0, b.Width, b.Height), r, GraphicsUnit.Pixel); }
    return b;
  }
  public static byte[] Encode(Bitmap b, string format, int quality) {
    using (var m = new MemoryStream()) {
      if (format != "jpg") { b.Save(m, ImageFormat.Png); return m.ToArray(); }
      using (var flat = new Bitmap(b.Width, b.Height, PixelFormat.Format24bppRgb)) {
        using (var g = Graphics.FromImage(flat)) { g.Clear(Color.White); g.DrawImage(b, 0, 0, b.Width, b.Height); }
        var p = new EncoderParameters(1); p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)quality);
        flat.Save(m, ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid), p);
      }
      return m.ToArray();
    }
  }
  public static string NewName(string ext) { return "Anh-" + DateTime.Now.ToString("yyyy-MM-dd-HHmmss") + "." + ext; }
  public static string Save(Bitmap b) {
    var c = Config.Now; Directory.CreateDirectory(c.Folder);
    var name = NewName(c.Format); var p = Path.Combine(c.Folder, name);
    for (int n = 2; File.Exists(p); n++) p = Path.Combine(c.Folder, Path.GetFileNameWithoutExtension(name) + "-" + n + "." + c.Format);
    File.WriteAllBytes(p, Encode(b, c.Format, c.Quality)); return p;
  }
  public static void Copy(Bitmap b) {
    var d = new DataObject(); d.SetImage(b);
    d.SetData("PNG", false, new MemoryStream(Encode(b, "png", 0)));
    Clipboard.SetDataObject(d, true, 5, 100);
  }
  public static Bitmap LoadCopy(string file) { using (var m = new MemoryStream(File.ReadAllBytes(file))) using (var i = Image.FromStream(m)) return ToBitmap(i); }
  public static Bitmap ToBitmap(Image i) { var b = new Bitmap(i.Width, i.Height, PixelFormat.Format32bppPArgb); using (var g = Graphics.FromImage(b)) g.DrawImage(i, 0, 0, i.Width, i.Height); return b; }
}

/** Ghép các khung chụp liên tiếp khi cuộn. Tự bỏ phần đầu và chân trang đứng yên. */
class Stitcher {
  public const int MaxRows = 20000;
  readonly List<int[]> rows = new List<int[]>();
  int[][] prev; long[] prevHash; int w, h, lastD;
  public int Height { get { return rows.Count; } }

  static int[][] Read(Bitmap b) {
    var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppPArgb);
    var r = new int[b.Height][];
    try { for (int y = 0; y < b.Height; y++) { r[y] = new int[b.Width]; Marshal.Copy(IntPtr.Add(d.Scan0, y * d.Stride), r[y], 0, b.Width); } } finally { b.UnlockBits(d); }
    return r;
  }
  /** 0 nghĩa là hàng một màu: không dùng để định vị vì chỗ nào cũng khớp. */
  static long Hash(int[] a) {
    int n = a.Length > 200 ? a.Length - 26 : a.Length; // bỏ thanh cuộn bên phải
    long x = 1469598103934665603; bool flat = true;
    unchecked { for (int i = 0; i < n; i++) { x = (x ^ a[i]) * 1099511628211; if (a[i] != a[0]) flat = false; } }
    return flat ? (long)(uint)a[0] : x | (1L << 40);
  }
  static bool Flat(long x) { return x <= uint.MaxValue && x >= 0; }
  /** Trả về số hàng mới. 0: hết trang. -1: không khớp được với khung trước. */
  public int Add(Bitmap b) {
    var cur = Read(b); var hash = cur.Select(Hash).ToArray();
    if (prev == null) { w = b.Width; h = b.Height; prev = cur; prevHash = hash; rows.AddRange(cur); return h; }
    int top = 0, bot = 0;
    while (top < h && prevHash[top] == hash[top]) top++;
    if (top == h) return 0;
    while (bot < h - top && prevHash[h - 1 - bot] == hash[h - 1 - bot]) bot++;
    int best = 0; double bestScore = 0;
    for (int d = 1; d < h - top - bot - 4; d++) {
      int ok = 0, bad = 0;
      for (int y = top; y < h - bot - d; y++) {
        if (prevHash[y + d] == hash[y]) { if (!Flat(hash[y])) ok++; } else if (++bad > (h - top - bot) / 6) break;
      }
      if (ok < 8 || bad > ok / 4) continue;
      double s = (double)ok / (ok + 3 * bad) + ok * 1e-5 + (d == lastD ? 0.05 : 0);
      if (s > bestScore) { bestScore = s; best = d; }
    }
    if (best == 0) return -1;
    rows.RemoveRange(rows.Count - bot, bot);
    for (int y = h - bot - best; y < h; y++) rows.Add(cur[y]);
    prev = cur; prevHash = hash; lastD = best;
    return best;
  }
  public Bitmap Result() {
    var b = new Bitmap(w, rows.Count, PixelFormat.Format32bppPArgb);
    var d = b.LockBits(new Rectangle(0, 0, w, rows.Count), ImageLockMode.WriteOnly, PixelFormat.Format32bppPArgb);
    try { for (int y = 0; y < rows.Count; y++) Marshal.Copy(rows[y], 0, IntPtr.Add(d.Scan0, y * d.Stride), w); } finally { b.UnlockBits(d); }
    return b;
  }
  /** Tự cuộn và chụp vùng r. Nhấn Esc để dừng sớm và giữ phần đã chụp. */
  public static Bitmap Run(Rectangle r, out string note) {
    var s = new Stitcher(); note = null; int fails = 0, still = 0;
    var old = Cursor.Position; var mid = new Point(r.X + r.Width / 2, r.Y + r.Height / 2); Cursor.Position = mid;
    Native.GetAsyncKeyState(27);
    try {
      Thread.Sleep(250);
      using (var f = Shot.Screen(r)) s.Add(f);
      int notch = Math.Max(1, r.Height / 2 / 130);
      while (s.Height < MaxRows) {
        if ((Native.GetAsyncKeyState(27) & 0x8001) != 0) { note = "Đã dừng theo phím Esc."; break; }
        if (Cursor.Position != mid) Cursor.Position = mid; // chuột bị dịch thì cuộn nhầm cửa sổ khác
        for (int i = 0; i < notch; i++) { Native.mouse_event(0x0800, 0, 0, -120, IntPtr.Zero); Thread.Sleep(15); }
        int n;
        using (var f = Settle(r)) n = s.Add(f);
        // Đứng yên 3 lần liền mới coi là hết trang: trang có thể đang tải hoặc vẽ chậm.
        if (n == 0) { if (++still >= 3) break; Thread.Sleep(200); continue; }
        still = 0;
        if (n < 0) { if (++fails >= 2) { note = "Nội dung thay đổi khi cuộn nên chỉ ghép được một phần."; break; } } else fails = 0;
      }
      if (s.Height >= MaxRows) note = "Trang quá dài, chỉ chụp " + MaxRows.ToString("N0") + " điểm ảnh đầu.";
    } finally { Cursor.Position = old; }
    return s.Result();
  }
  /** Chờ trang cuộn mượt đứng yên. */
  static Bitmap Settle(Rectangle r) {
    Thread.Sleep(140);
    var a = Shot.Screen(r); long ha = Sum(a);
    for (int i = 0; i < 12; i++) {
      Thread.Sleep(70);
      var b = Shot.Screen(r); long hb = Sum(b); a.Dispose(); a = b;
      if (ha == hb) break;
      ha = hb;
    }
    return a;
  }
  static long Sum(Bitmap b) { long x = 17; unchecked { foreach (var r in Read(b)) x = x * 31 + Hash(r); } return x; }
}
}
