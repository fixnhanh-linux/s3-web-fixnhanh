using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace FixNhanh {
class Gap { public long From, To; public string Why = ""; }
/** Sổ theo dõi trang: mỗi ngày chạy và ngắt bao lâu, từng lần ngắt. Lúc tự tắt, sao lưu hay cập nhật thì không tính. */
class History {
  public Dictionary<string, long[]> Days = new Dictionary<string, long[]>(); public List<Gap> Gaps = new List<Gap>(); DateTime at, saved;
  static string File1 { get { return Path.Combine(Config.Dir, "theo-doi.json"); } }
  static long Now { get { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds; } }
  public static History Load() { var h = Config.Read<History>(File1) ?? new History(); if (h.Days == null) h.Days = new Dictionary<string, long[]>(); if (h.Gaps == null) h.Gaps = new List<Gap>(); foreach (var g in h.Gaps.Where(x => x.To == 0)) g.To = g.From; return h; } // app tắt giữa lúc ngắt: không biết ngắt tới khi nào
  void Save() { saved = DateTime.Now; foreach (var k in Days.Keys.OrderByDescending(x => x).Skip(60).ToList()) Days.Remove(k); if (Gaps.Count > 200) Gaps.RemoveRange(0, Gaps.Count - 200); try { Config.Write(File1, this); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
  /** Bỏ qua khoảng thời gian từ lần trước tới giờ. */ public void Skip() { at = DateTime.MinValue; Close(); }
  Gap Close() { var g = Gaps.LastOrDefault(); if (g == null || g.To != 0) return null; g.To = Now; Save(); return g; }
  /** good: true chạy, false ngắt, null chưa chắc. Trả về lần ngắt vừa kết thúc. */
  public Gap Mark(bool? good, string why) {
    var t = DateTime.Now; long s = at == DateTime.MinValue ? 0 : Math.Min(120, Math.Max(0, (long)(t - at).TotalSeconds)); at = t; if (good == null) return null; long[] d; var k = t.ToString("yyyy-MM-dd"); if (!Days.TryGetValue(k, out d) || d.Length != 2) Days[k] = d = new long[2]; d[good.Value ? 0 : 1] += s; Gap done = null;
    if (good.Value) done = Close(); else if (Gaps.Count == 0 || Gaps[Gaps.Count - 1].To != 0) { Gaps.Add(new Gap { From = Now, Why = why }); Save(); } if ((t - saved).TotalSeconds > 60) Save(); return done;
  }
  public double? Percent(int days) { var l = Enumerable.Range(0, days).Select(i => DateTime.Now.AddDays(-i).ToString("yyyy-MM-dd")).Where(Days.ContainsKey).Select(k => Days[k]).ToList(); double up = l.Sum(x => x[0]), all = up + l.Sum(x => x[1]); return all < 1 ? (double?)null : up * 100 / all; }
}
/** Đo máy Windows: bộ xử lý và mạng. */
class Meter1 {
  [DllImport("kernel32.dll")] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
  long idle, total, down, up; DateTime at; public double Cpu, Down, Up;
  public void Read() {
    long i, k, u; if (GetSystemTimes(out i, out k, out u)) { if (total > 0 && k + u > total) Cpu = Math.Max(0, Math.Min(100, 100.0 - (i - idle) * 100.0 / (k + u - total))); idle = i; total = k + u; }
    long d = 0, p = 0; try { foreach (var n in NetworkInterface.GetAllNetworkInterfaces()) if (n.OperationalStatus == OperationalStatus.Up && n.GetIPProperties().GatewayAddresses.Count > 0) { var s = n.GetIPv4Statistics(); d += s.BytesReceived; p += s.BytesSent; } } catch (NetworkInformationException) { }
    var t = DateTime.Now; double sec = (t - at).TotalSeconds; if (at != DateTime.MinValue && sec > 0) { Down = d >= down ? (d - down) / sec : 0; Up = p >= up ? (p - up) / sec : 0; } down = d; up = p; at = t;
  }
}
/** Biểu đồ nhỏ: một hoặc hai đường, 5 phút gần nhất. */
class Chart : Control {
  public const int Room = 150; readonly string name; readonly double max; readonly List<double> a = new List<double>(), b; public string Value = "";
  public Chart(string name, double max, bool two = false) { this.name = name; this.max = max; if (two) b = new List<double>(); AccessibleName = name; SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true); SetStyle(ControlStyles.Selectable, false); BackColor = Color.White; }
  public void Add(string value, double x, double y = 0) { Value = value; AccessibleDescription = value; a.Add(x); if (a.Count > Room) a.RemoveAt(0); if (b != null) { b.Add(y); if (b.Count > Room) b.RemoveAt(0); } Invalidate(); }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; g.Clear(BackColor); Skin.Fill(g, ClientRectangle, 8, Color.FromArgb(246, 249, 254)); int p = Ui.Px(12); var f = TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding; TextRenderer.DrawText(g, name, Font, new Point(p, Ui.Px(9)), Skin.Mute, f); using (var big = new Font("Segoe UI Semibold", b == null ? 12.5f : 9.75f)) TextRenderer.DrawText(g, Value, big, new Rectangle(p, Ui.Px(28), Width - p * 2, Ui.Px(24)), Skin.Ink, f | TextFormatFlags.VerticalCenter);
    var r = new RectangleF(p, Ui.Px(58), Width - p * 2, Height - Ui.Px(68)); double top = max > 0 ? max : Math.Max(100000, a.Concat(b ?? a).DefaultIfEmpty(0).Max() * 1.15); g.SmoothingMode = SmoothingMode.AntiAlias; using (var line = new Pen(Skin.Line)) g.DrawLine(line, r.X, r.Bottom, r.Right, r.Bottom); Draw(g, a, r, top, Ui.Brand); if (b != null) Draw(g, b, r, top, Board.Of(Mood.Good));
  }
  static void Draw(Graphics g, List<double> l, RectangleF r, double top, Color c) {
    if (l.Count < 2) return; float step = r.Width / (Room - 1), x0 = r.Right - step * (l.Count - 1); var pt = l.Select((v, i) => new PointF(x0 + i * step, r.Bottom - (float)(Math.Min(v, top) / top * r.Height))).ToList();
    using (var pen = new Pen(c, Ui.Px(2)) { LineJoin = LineJoin.Round }) using (var fill = new SolidBrush(Color.FromArgb(28, c))) { g.FillPolygon(fill, pt.Concat(new[] { new PointF(r.Right, r.Bottom), new PointF(x0, r.Bottom) }).ToArray()); g.DrawLines(pen, pt.ToArray()); }
  }
}
/** 30 vạch, mỗi vạch một ngày. */
class Strip : Control {
  public History H; readonly ToolTip tip = new ToolTip(); int over = -1; const int N = 30;
  public Strip() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true); SetStyle(ControlStyles.Selectable, false); BackColor = Color.White; Disposed += (s, e) => tip.Dispose(); }
  long[] Day(int i, out DateTime d) { d = DateTime.Now.Date.AddDays(i - N + 1); long[] v; return H != null && H.Days.TryGetValue(d.ToString("yyyy-MM-dd"), out v) && v[0] + v[1] > 0 ? v : null; }
  protected override void OnPaint(PaintEventArgs e) { float w = Width / (float)N; DateTime d; e.Graphics.Clear(BackColor); for (int i = 0; i < N; i++) { var v = Day(i, out d); double bad = v == null ? 0 : v[1] * 100.0 / (v[0] + v[1]); Skin.Fill(e.Graphics, new Rectangle((int)(i * w), 0, (int)w - Ui.Px(4), Height), 3, v == null ? Color.FromArgb(228, 234, 245) : Board.Of(bad < .5 ? Mood.Good : bad < 5 ? Mood.Warn : Mood.Bad)); } }
  protected override void OnMouseMove(MouseEventArgs e) { int i = Math.Min(N - 1, Math.Max(0, e.X * N / Math.Max(1, Width))); if (i == over) return; over = i; DateTime d; var v = Day(i, out d); tip.SetToolTip(this, d.ToString("dd/MM") + ": " + (v == null ? "chưa có số liệu" : v[1] == 0 ? "không ngắt lần nào" : "ngắt " + Page.Long(v[1]))); }
}
/** Thẻ Theo dõi. */
class WatchPage : Page {
  readonly Chart cpu, mem, net; readonly Strip strip; readonly Label sum; readonly ListView parts, gaps; readonly Meter1 meter = new Meter1(); public Meter1 Meter { get { return meter; } } readonly Timer clock = new Timer { Interval = 2000 }; readonly History h; bool asking; DateTime next = DateTime.MinValue;
  static readonly Dictionary<string, string> Names = new Dictionary<string, string> { { "app", "Trang web" }, { "minio", "Kho lưu file" }, { "tunnel", "Nối Internet" }, { "proxy", "Cổng nhận file" }, { "clamav", "Quét virus" } };
  public string Sum { get { return sum.Text; } } public string Now { get { return cpu.Value + "|" + mem.Value + "|" + net.Value; } }
  public WatchPage(MainForm m, int w, int tall, History history) : base(m, w, tall) {
    h = history; int gap = Ui.Px(12), cw = (w - gap * 2) / 3; var l = new[] { cpu = new Chart("Bộ xử lý", 100), mem = new Chart("Bộ nhớ máy", 100), net = new Chart("Mạng: tải xuống, tải lên", 0, true) }; for (int i = 0; i < 3; i++) { l[i].SetBounds(i * (cw + gap), 0, cw, Ui.Px(118)); Controls.Add(l[i]); } Y = Ui.Px(130);
    Title("Trang chạy ổn định, 30 ngày"); strip = new Strip { H = h, Bounds = new Rectangle(0, Y, w, Ui.Px(28)) }; Controls.Add(strip); Y += Ui.Px(34); sum = Line(Ui.Px(26));
    Title("Từng phần của trang đang dùng"); parts = List(Ui.Px(132), "Từng phần của trang", new[] { "Phần", "Bộ xử lý", "Bộ nhớ", "Mạng vào / ra", "Đọc / ghi ổ" }, new[] { 24, 14, 16, 23, 23 }); Title("Những lần trang bị ngắt"); gaps = List(tall - Y - Ui.Px(30), "Những lần trang bị ngắt", new[] { "Lúc", "Kéo dài", "Vì sao" }, new[] { 24, 20, 56 });
    clock.Tick += (s, e) => Tick(); clock.Start(); Disposed += (s, e) => clock.Dispose(); VisibleChanged += (s, e) => { if (Visible) { next = DateTime.MinValue; Draw(); Ask(); } }; meter.Read(); Draw();
  }
  void Tick() { meter.Read(); var m = Tune.Memory(); cpu.Add(Math.Round(meter.Cpu) + "%", meter.Cpu); mem.Add(Board.Gb(m[0]) + " / " + Board.Gb(m[1]), m[1] == 0 ? 0 : m[0] * 100.0 / m[1]); net.Add(Speed(meter.Down) + "   " + Speed(meter.Up), meter.Down, meter.Up); if (Visible && Main.Visible && DateTime.Now >= next) { Draw(); Ask(); } }
  public static string Speed(double b) { b *= 8; return b >= 1e6 ? (b / 1e6).ToString("0.#") + " Mb/s" : (b / 1e3).ToString("0") + " Kb/s"; }
  public void Draw() {
    Func<int, string> pc = d => { var v = h.Percent(d); return v == null ? "chưa có" : (v.Value >= 99.995 ? "100" : (Math.Floor(v.Value * 100) / 100).ToString("0.##")) + "%"; }; sum.Text = "Hôm nay " + pc(1) + ", 7 ngày " + pc(7) + ", 30 ngày " + pc(30) + ". Không tính lúc bạn tắt trang, sao lưu, cập nhật."; strip.Invalidate();
    Fill(gaps, h.Gaps.AsEnumerable().Reverse().Take(50).Select(g => new ListViewItem(new[] { Unix(g.From).ToString("HH:mm dd/MM/yyyy"), g.To == 0 ? "Đang ngắt" : g.To == g.From ? "Không rõ" : Long(g.To - g.From), g.Why }) { Name = g.From.ToString(), ForeColor = g.To == 0 ? Board.Of(Mood.Bad) : Skin.Ink }), "Chưa bị ngắt lần nào");
  }
  async void Ask() {
    next = DateTime.Now.AddSeconds(10); if (asking || Main.Busy || Main.Last == null || !Main.Last.Site) return; asking = true; try {
      var r = await Wsl.Bash(Main.Distro, MainForm.Here + "docker stats --no-stream --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.NetIO}}|{{.BlockIO}}' $(docker compose ps -q)", 40); if (IsDisposed) return;
      Fill(parts, r.Text.Split('\n').Select(x => x.Trim().Split('|')).Where(x => x.Length == 5).Select(x => { var id = Names.Keys.FirstOrDefault(k => x[0].Contains("-" + k + "-")); return new ListViewItem(new[] { id == null ? x[0] : Names[id], x[1], x[2].Split('/')[0].Trim().Replace("iB", "B"), x[3], x[4] }) { Name = x[0] }; }), "Trang chưa chạy");
    } finally { asking = false; }
  }
}
}
