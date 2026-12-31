using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
enum Mood { Wait, Good, Warn, Bad, Off }
/** Bảng tình trạng: tiêu đề lớn, các phần đang chạy và ba thanh dung lượng. Tự vẽ để không nháy khi cập nhật. */
class Board : Control {
  public Mood Mood = Mood.Wait; public string Head = "Đang kiểm tra...", Note = ""; public Status S;
  static readonly string[,] names = { { "app", "Trang web" }, { "minio", "Kho lưu file" }, { "tunnel", "Nối Internet" }, { "proxy", "Cổng nhận file" }, { "clamav", "Quét virus" } };
  public Board() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true); SetStyle(ControlStyles.Selectable, false); BackColor = Color.White; }
  public static Color Of(Mood m) { return m == Mood.Good ? Color.FromArgb(22, 143, 92) : m == Mood.Warn ? Color.FromArgb(196, 120, 10) : m == Mood.Bad ? Color.FromArgb(196, 43, 60) : m == Mood.Off ? Skin.Mute : Ui.Brand; }
  public static string Say(Part p, out Mood m) {
    if (p == null) { m = Mood.Off; return "Không dùng"; } if (p.State != "running") { m = p.State == "restarting" ? Mood.Warn : Mood.Off; return p.State == "restarting" ? "Đang khởi động lại" : "Đang tắt"; }
    if (p.Health == "starting") { m = Mood.Warn; return "Đang khởi động"; } if (p.Health == "unhealthy") { m = Mood.Bad; return "Có lỗi"; } m = Mood.Good; return "Đang chạy";
  }
  public static string Gb(long mb) { return mb >= 1024 ? (mb / 1024.0).ToString("0.#") + " GB" : mb + " MB"; }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; g.Clear(BackColor); Func<int, int> px = Ui.Px; var c = Of(Mood); var top = new Rectangle(0, 0, Width, px(84)); Skin.Fill(g, top, 10, Color.FromArgb(24, c)); Skin.Fill(g, new Rectangle(px(20), px(30), px(24), px(24)), 12, c);
    var f = TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding; using (var big = new Font(Font.FontFamily, 15f, FontStyle.Bold)) TextRenderer.DrawText(g, Head, big, new Rectangle(px(60), px(14), Width - px(72), px(32)), Skin.Ink, f);
    TextRenderer.DrawText(g, Note, Font, new Rectangle(px(60), px(47), Width - px(72), px(22)), Skin.Mute, f); int half = (Width - px(24)) / 2, y = px(100);
    using (var semi = new Font("Segoe UI Semibold", 9.75f)) {
      TextRenderer.DrawText(g, "Các phần của trang", semi, new Point(0, y), Skin.Ink, f); TextRenderer.DrawText(g, "Máy", semi, new Point(half + px(24), y), Skin.Ink, f); y += px(28);
      for (int i = 0; i < 5; i++) { int yy = y + i * px(28); Mood m = Mood.Off; var id = names[i, 0]; var t = S == null ? "" : Say(S.Parts.FirstOrDefault(p => p.Id == id), out m); Skin.Fill(g, new Rectangle(0, yy + px(6), px(9), px(9)), 5, S == null ? Skin.Line : Of(m)); TextRenderer.DrawText(g, names[i, 1], Font, new Point(px(20), yy), Skin.Ink, f); TextRenderer.DrawText(g, t, Font, new Rectangle(half - px(150), yy, px(150), px(22)), Of(m), f | TextFormatFlags.Right); }
      int x = half + px(24); Action<int, string, long, long> bar = (row, label, used, all) => { int yy = y + row * px(50); TextRenderer.DrawText(g, label, Font, new Point(x, yy), Skin.Ink, f); TextRenderer.DrawText(g, all > 0 ? Gb(used) + " / " + Gb(all) : "", Font, new Rectangle(x, yy, half, px(22)), Skin.Mute, f | TextFormatFlags.Right); var r = new Rectangle(x, yy + px(26), half, px(6)); Skin.Fill(g, r, 3, Color.FromArgb(214, 224, 243)); if (all > 0) { r.Width = Math.Max(r.Height, (int)(half * Math.Min(used, all) / all)); Skin.Fill(g, r, 3, used * 10 >= all * 9 ? Of(Mood.Bad) : Ui.Brand); } };
      bar(0, "Bộ nhớ WSL", S == null ? 0 : S.MemUsed, S == null ? 0 : S.MemAll); bar(1, "Ổ đĩa WSL", S == null ? 0 : S.DiskUsed, S == null ? 0 : S.DiskAll);
      TextRenderer.DrawText(g, "Sao lưu gần nhất", Font, new Point(x, y + px(108)), Skin.Ink, f); bool none = S == null || S.Backup == DateTime.MinValue; TextRenderer.DrawText(g, S == null ? "" : none ? "Chưa có" : S.Backup.ToString("HH:mm dd/MM/yyyy"), Font, new Rectangle(x, y + px(108), half, px(22)), none ? Of(Mood.Warn) : Skin.Mute, f | TextFormatFlags.Right);
    }
  }
}
class MainForm : Form {
  readonly Prefs prefs = Prefs.Load(); readonly Board board = new Board(); readonly Label foot; readonly NotifyIcon tray; readonly Timer clock = new Timer { Interval = 1000 }; readonly CheckBox daily; readonly Pill open, admin, onoff, again, save, back, logs, update, name; readonly Nav[] tabs; readonly Panel side = new Panel(), rest = new Panel(); readonly Panel[] pages; readonly History history = History.Load(); public readonly Panel Site = new Panel(); public readonly TunePage Win; public readonly DiskPage Drives; public readonly WatchPage Seen; public readonly SavePage Saves; public readonly PeoplePage People; public readonly ToolPage Tools; public readonly GuardPage Guards; public readonly VpsPage Vps; public readonly TunnelPage Net; public readonly MachinePage Machine; public readonly ConfPage Conf; public readonly FilesPage Files; readonly ToolStripMenuItem mOpen, mOnOff;
  string distro; Status last; bool looking, busy, leaving, filling, rebooting; int badLocal, badNet; DateTime next = DateTime.MinValue, healed = DateTime.MinValue, fixedNet = DateTime.MinValue, woke = DateTime.Now; bool? told; bool hidden;
  public static Func<Form, string> AskFile = o => { using (var d = new OpenFileDialog { Title = "Chọn file cài fixnhanh-install.sh", Filter = "File cài (*.sh)|*.sh" }) return d.ShowDialog(o) == DialogResult.OK ? d.FileName : null; };
  public static Func<Form, string, string> AskDir = (o, was) => { using (var d = new FolderBrowserDialog { Description = "Lưu bản sao lưu vào thư mục nào? File này chứa mật khẩu và dữ liệu khách.", SelectedPath = was }) return d.ShowDialog(o) == DialogResult.OK ? d.SelectedPath : null; };
  public static Func<Form, string> AskBackup = o => { using (var d = new OpenFileDialog { Title = "Chọn bản sao lưu", Filter = "Bản sao lưu (fixnhanh-*.tar.gz)|*.tar.gz" }) return d.ShowDialog(o) == DialogResult.OK ? d.FileName : null; }; public static Func<Form, string, bool> Sure = (o, f) => { using (var d = new RestoreForm(f)) return d.ShowDialog(o) == DialogResult.OK; };
  public bool Busy { get { return busy; } } public string Head { get { return board.Head + " | " + board.Note; } } public string Foot { get { return foot.Text; } } public Status Last { get { return last; } } public string Distro { get { return distro; } } public Prefs Choice { get { return prefs; } }

  public MainForm(bool start) {
    hidden = start; Text = App.Name; Icon = Ui.AppIcon; Font = new Font("Segoe UI", 9.75f); BackColor = Color.White; ForeColor = Skin.Ink; AutoScaleMode = AutoScaleMode.None; FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen; int w = Ui.Px(700), pad = Ui.Px(24), top = Ui.Px(22), tall = Ui.Px(536), bar = Ui.Px(196); ClientSize = new Size(bar + w + pad * 2, top + tall); side.BackColor = Color.FromArgb(243, 247, 254); side.SetBounds(0, 0, bar, ClientSize.Height); Controls.Add(side); rest.BackColor = Color.White; rest.SetBounds(bar, 0, w + pad * 2, ClientSize.Height); Controls.Add(rest);
    var words = new[] { "Trang S3", "Ổ đĩa, RAID", "Tối ưu Windows", "Theo dõi", "Khách hàng", "Sao lưu", "Công cụ", "Chống phá", "Nhịp VPS", "Tunnel", "Quản lý máy", "Cài đặt", "Chép file" }; var icons = new[] { "\uE774", "\uEDA2", "\uE945", "\uE9D9", "\uE716", "\uE74E", "\uE90F", "\uE83D", "\uE977", "\uE753", "\uE7F4", Skin.Gear, "\uE8B7" }; Dlg.NewButton = () => new Nav(); tabs = words.Select((t, i) => { var b = (Nav)Dlg.Btn(t, () => Turn(i)); b.Icon = icons[i]; b.AutoSize = false; b.Margin = Padding.Empty; return b; }).ToArray(); Dlg.NewButton = () => new Pill();
    var brand = new PictureBox { Image = Ui.AppIcon.ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom, Bounds = new Rectangle(Ui.Px(18), Ui.Px(20), Ui.Px(30), Ui.Px(30)) }; side.Controls.Add(brand); side.Controls.Add(new Label { Text = "Máy Chủ", AutoSize = true, Font = new Font("Segoe UI", 12f, FontStyle.Bold), Location = new Point(Ui.Px(54), Ui.Px(22)) }); int ny = Ui.Px(72); foreach (int i in new[] { 0, 9, 8, 3, 7, 4, 12, 5, 10, 1, 2, 6, 11 }) { tabs[i].SetBounds(Ui.Px(12), ny, bar - Ui.Px(24), Ui.Px(32)); side.Controls.Add(tabs[i]); ny += Ui.Px(34); } side.Controls.Add(new Label { Text = "Bản " + App.Version, AutoSize = true, ForeColor = Skin.Mute, Location = new Point(Ui.Px(20), ClientSize.Height - Ui.Px(34)) });
    Win = new TunePage(w, tall, x => RestartWsl("Đã áp dụng mức bộ nhớ mới.")); Drives = new DiskPage(w, tall, () => distro, MoveStore, Alarm) { Seen = DisksSeen }; Seen = new WatchPage(this, w, tall, history); People = new PeoplePage(this, w, tall); Saves = new SavePage(this, w, tall, prefs); Tools = new ToolPage(this, w, tall, prefs); Guards = new GuardPage(this, w, tall); Vps = new VpsPage(this, w, tall, prefs); Net = new TunnelPage(this, w, tall, prefs); Machine = new MachinePage(this, w, tall); Conf = new ConfPage(this, w, tall, prefs); Files = new FilesPage(this, w, tall, prefs); Site.Size = new Size(w, tall); Site.BackColor = Color.White; pages = new Panel[] { Site, Drives, Win, Seen, People, Saves, Tools, Guards, Vps, Net, Machine, Conf, Files }; foreach (var x in pages) { x.Location = new Point(pad, top); x.Visible = false; rest.Controls.Add(x); } pad = 0;
    board.SetBounds(0, 0, w, Ui.Px(272)); Site.Controls.Add(board); int y = Ui.Px(284);
    Func<string, string, Action, bool, Pill> make = (t, icon, a, main) => { var b = (Pill)Dlg.Btn(t, a, main); b.Icon = icon; b.AutoSize = false; b.Margin = Padding.Empty; Site.Controls.Add(b); return b; };
    open = make("Mở trang", "\uE774", () => { if (last != null) Ui.Open(last.Url); }, true); admin = make("Quản trị", "\uE7EF", () => { if (last != null) Ui.Open(last.Url + "/admin"); }, false); onoff = make("Tắt trang", "\uE7E8", Toggle, false); again = make("Khởi động lại", Skin.Again, Restart, false);
    save = make("Sao lưu", "\uE74E", Backup, false); back = make("Khôi phục", "\uE81C", RestoreIt, false); logs = make("Nhật ký", Skin.Lines, () => { using (var f = new LogForm(distro, last)) f.ShowDialog(this); }, false); update = make("Cập nhật", Skin.Down, ShowUpdate, false); name = make("Tên miền", Skin.Link, Domain, false);
    int gap = Ui.Px(10), h = Ui.Px(38), bw = (w - gap * 3) / 4; var row1 = new[] { open, admin, onoff, again }; for (int i = 0; i < 4; i++) row1[i].SetBounds(pad + i * (bw + gap), y, bw, h); int cw = (w - gap * 4) / 5; var row2 = new[] { save, back, logs, update, name }; for (int i = 0; i < 5; i++) row2[i].SetBounds(pad + i * (cw + gap), y + h + gap, cw, h); y += h * 2 + gap + Ui.Px(16);
    Func<string, Action<bool>, CheckBox> tick = (t, a) => { var c = new CheckBox { Text = t, AutoSize = true, Location = new Point(pad, y) }; c.CheckedChanged += (s, e) => { if (!filling) a(c.Checked); }; Site.Controls.Add(c); y += Ui.Px(26); return c; };
    filling = true; daily = tick("Tự sao lưu lúc 3 giờ sáng mỗi ngày, giữ 7 bản mới nhất", Daily); daily.Enabled = false; filling = false;
    foot = new Label { AutoSize = false, AutoEllipsis = true, UseMnemonic = false, ForeColor = Skin.Mute, Bounds = new Rectangle(pad, y + Ui.Px(8), w, Ui.Px(22)) }; Site.Controls.Add(foot); Turn(0);
    var menu = new ContextMenuStrip { Renderer = new MenuLook() }; menu.Items.Add("Mở cửa sổ", null, (s, e) => Front()); mOpen = (ToolStripMenuItem)menu.Items.Add("Mở trang web", null, (s, e) => open.PerformClick()); mOnOff = (ToolStripMenuItem)menu.Items.Add("Tắt trang", null, (s, e) => Toggle()); menu.Items.Add(new ToolStripSeparator()); menu.Items.Add("Thoát", null, (s, e) => Leave1());
    tray = new NotifyIcon { Icon = Ui.AppIcon, Text = App.Name, ContextMenuStrip = menu, Visible = true }; tray.DoubleClick += (s, e) => Front(); tray.BalloonTipClicked += (s, e) => Front();
    clock.Tick += (s, e) => { if (!looking && !busy && DateTime.Now >= next) Look(); if (!rebooting && !string.IsNullOrEmpty(distro)) { Drives.Watch(); if (last != null && last.Site && DateTime.Now >= nextCheck) Check1(); if (prefs.Night && prefs.On && HasNew && DateTime.Now.Hour == NightHour && night != DateTime.Now.Date) Night(); if (last != null && last.Site && !busy) { Saves.Twin(); Files.Auto(); } } }; clock.Start(); Native.Awake(prefs.Awake && prefs.On); Draw();
  }
  public void Turn(int n) { for (int i = 0; i < pages.Length; i++) { tabs[i].On = i == n; tabs[i].AccessibleDescription = i == n ? "Đang mở" : ""; tabs[i].Invalidate(); if (i != n) pages[i].Visible = false; } pages[n].Visible = true; }
  /** Báo ở góc màn hình, và ra chuông, Telegram hoặc ntfy nếu trang còn chạy. */
  public void Alarm(string t) { Tip(t, true); Tell("Máy chủ cần xem", t); }
  async void Tell(string title, string body) { if (string.IsNullOrEmpty(distro) || last == null || !last.Local) return; try { await Aide.Ask(distro, "bao", Dict("title", title, "body", body), 90); } catch (Exception) { } } // trang bản cũ chưa có lệnh này thì chỉ báo ở máy
  /** Số liệu cho trang Quản trị xem từ xa. */
  async Task Live(Status s) {
    var m = Tune.Memory(); Func<DateTime, long> ms = t => t == DateTime.MinValue ? 0 : (long)(t.ToUniversalTime() - new DateTime(1970, 1, 1)).TotalMilliseconds; var j = new Dictionary<string, object> { { "cpu", Math.Round(Seen.Meter.Cpu) }, { "mem", m }, { "down", (long)Seen.Meter.Down }, { "up", (long)Seen.Meter.Up }, { "net", s.Net != false }, { "backup", ms(s.Backup) }, { "auto", s.Auto }, { "hour", prefs.At }, { "keep", prefs.Keep }, { "twin", prefs.Copy ? prefs.CopyTo : "" }, { "tunnel", Net.Live() }, { "moi", true },
      { "days", history.Days.OrderBy(x => x.Key).Skip(Math.Max(0, history.Days.Count - 30)).Select(x => new Dictionary<string, object> { { "day", x.Key }, { "up", x.Value[0] }, { "down", x.Value[1] } }).ToList() }, { "gaps", history.Gaps.AsEnumerable().Reverse().Take(20).Select(g => new Dictionary<string, object> { { "from", g.From }, { "to", g.To }, { "why", g.Why } }).ToList() }, { "copies", Saves.Copies.Take(60).Select(c => new Dictionary<string, object> { { "at", ms(c.At) }, { "size", c.Size }, { "where", c.Where } }).ToList() } };
    await Wsl.Bash(distro, Put("may.json", Updates.Json(j)), 40);
  }
  /** Mục Nhịp VPS, Tunnel, Quản lý máy hoặc Cài đặt đang làm dở một việc. */ bool Side { get { return Vps.Working || Net.Working || Machine.Working || Conf.Working; } }
  public bool Going { get; private set; }
  /** Tắt gọn Docker rồi mới tắt hoặc khởi động lại Windows, để dữ liệu không bị cắt ngang. Có 30 giây để đổi ý. */
  public async void PowerDown(bool again) {
    if (busy || rebooting || jobbing || Side || Win.Busy || Drives.Busy || Saves.Busy || Saves.Copying || Tools.Busy) { Ui.Error("Đang làm dở việc khác. Hãy chờ xong rồi thử lại."); return; }
    rebooting = busy = true; history.Skip(); Machine.Note("Đang tắt gọn trang và Docker...", false); if (!string.IsNullOrEmpty(distro)) await Wsl.Bash(distro, "systemctl stop docker.socket docker", 150); if (IsDisposed) return; string bad = null; try { if (!await Task.Run(() => MachinePage.Power((again ? "/r" : "/s") + " /t 30"))) bad = "Windows không cho tắt máy lúc này."; } catch (Exception e) { bad = e.Message; } if (IsDisposed) return;
    if (bad != null) { Back1(bad, true); return; } Going = true; Machine.Note("Máy sẽ " + (again ? "khởi động lại" : "tắt") + " sau 30 giây. Đổi ý thì bấm Huỷ.", false);
  }
  public async void PowerBack() { if (!Going) return; bool ok = false; try { ok = await Task.Run(() => MachinePage.Power("/a")); } catch (Exception) { } if (IsDisposed) return; if (ok) Back1("Đã huỷ. Trang đang bật lại.", false); else Machine.Note("Không huỷ được nữa.", true); }
  async void Back1(string t, bool bad) { Going = false; if (!string.IsNullOrEmpty(distro)) await Wsl.Bash(distro, "systemctl start docker", 120); if (IsDisposed) return; rebooting = busy = false; if (prefs.On && !string.IsNullOrEmpty(distro)) await Do("Đang bật trang...", Boot1, 400, null); if (IsDisposed) return; next = DateTime.MinValue; Machine.Note(t, bad); Draw(); }
  public void CopiesSeen() { next = DateTime.MinValue; }
  /* ---- Việc bấm từ web Quản trị. Chỉ nhận đúng tên việc trong danh sách, không nhận câu lệnh ---- */
  bool jobbing;
  async Task Mark(string id, string job, string state, string text) { for (int i = 0; i < 20; i++) { if (IsDisposed || (await Wsl.Bash(distro, Put("viec-xong.json", Dict("id", id, "job", job, "state", state, "text", text)), 40)).Ok) return; await Task.Delay(3000); } }
  async void RunJob(string raw) {
    if (jobbing || busy || rebooting || updating || Side || Drives.Busy || Win.Busy || Saves.Busy || Saves.Copying || Tools.Busy) return; jobbing = true; try {
      Dictionary<string, object> j = null; try { j = new System.Web.Script.Serialization.JavaScriptSerializer().DeserializeObject(raw) as Dictionary<string, object>; } catch (ArgumentException) { } catch (InvalidOperationException) { } if (!(await Wsl.Bash(distro, Here + "docker compose exec -T app rm -f data/cap-nhat/viec", 40)).Ok || j == null || IsDisposed) return;
      string id = Aide.Str(j, "id"), job = Aide.Str(j, "job"); if (!System.Text.RegularExpressions.Regex.IsMatch(id, "^[0-9a-f]{16}$") || !new[] { "saoluu", "khoidong", "kham", "don", "lich", "tunnel", "moi" }.Contains(job)) return; string bad = null, ok = "Xong.";
      if (busy || rebooting) { await Mark(id, job, "loi", "Máy chủ vừa bận việc khác. Hãy bấm lại."); return; }
      if (job == "saoluu") { await Mark(id, job, "lam", "Trang tạm dừng trong lúc chép."); history.Skip(); if (await Do("Web yêu cầu sao lưu...", "fixnhanh backup", 6 * 3600, null)) { ok = "Đã sao lưu, bản lưu nằm trên máy chủ."; Saves.Load1(); Saves.Twin(true); } else bad = foot.Text; }
      else if (job == "khoidong") { await Mark(id, job, "lam", "Trang tự hiện lại sau khoảng một phút."); history.Skip(); if (await Do("Web yêu cầu khởi động lại...", "fixnhanh restart", 400, null)) ok = "Đã khởi động lại."; else bad = foot.Text; }
      else if (job == "tunnel") { await Mark(id, job, "lam", "Trang mất kết nối vài giây rồi tự hiện lại."); history.Skip(); if (await Do("Web yêu cầu nối lại Tunnel...", "fixnhanh tunnel restart", 180, null)) { ok = "Đã nối lại Tunnel."; Net.Load1(); } else bad = foot.Text; }
      else if (job == "lich") {
        object on, hour, keep; bool want = j.TryGetValue("on", out on) && on is bool && (bool)on; int k = j.TryGetValue("keep", out keep) && keep is int ? (int)keep : 0; var h = j.TryGetValue("hour", out hour) ? hour as string ?? "" : ""; if (want && (!System.Text.RegularExpressions.Regex.IsMatch(h, "^([01][0-9]|2[0-3]):00$") || k < 1 || k > 999)) bad = "Lịch không hợp lệ."; else { if (want) { prefs.At = h; prefs.Keep = k; prefs.Save(); }
          if (await Do("Web yêu cầu đổi lịch sao lưu...", want ? "fixnhanh auto on " + prefs.At + " " + prefs.Keep : "fixnhanh auto off", 60, null)) { if (last != null) last.Auto = want; Saves.Remind(); ok = want ? "Tự sao lưu lúc " + prefs.At + " mỗi ngày, giữ " + prefs.Keep + " bản." : "Đã tắt lịch sao lưu."; } else bad = foot.Text; } }
      else if (job == "moi") {
        await Mark(id, job, "lam", "Máy chủ đang hỏi GitHub."); for (int i = 0; i < 600 && checking; i++) await Task.Delay(100); await Check(); if (IsDisposed) return; if (checkError != null) bad = checkError; else if (HasNew && (sent == null || !sent.Contains("\"" + fresh.Version + "\""))) bad = "Có bản " + fresh.Version + " nhưng chưa gửi được lên web. Hãy bấm lại."; else ok = HasNew ? "Có bản " + fresh.Version + "." : "Đang ở bản mới nhất."; }
      else { await Mark(id, job, "lam", ""); try { if (job == "don") ok = await Tools.CleanNow(); else { await Tools.CheckNow(); if (!(await Wsl.Bash(distro, Put("kham.json", Updates.Json(new Dictionary<string, object> { { "list", Tools.Findings } })), 40)).Ok) throw new Exception("Không gửi được kết quả lên web."); ok = Tools.Foot; } } catch (Exception e) { bad = e.Message; } }
      if (IsDisposed) return; await Mark(id, job, bad == null ? "xong" : "loi", bad ?? ok);
    } finally { jobbing = false; next = DateTime.MinValue; }
  }
  /** Cập nhật ban đêm: mỗi đêm thử một lần. Đang sao lưu thì để đêm sau, vì cả hai đều tắt mở trang. */
  DateTime night = DateTime.MinValue; public static int NightHour = 4;
  async void Night() { if (busy || rebooting || jobbing || looking) return; night = DateTime.Now.Date; if ((await Wsl.Bash(distro, "case $(systemctl is-active fixnhanh-backup.service) in active|activating) exit 1 ;; esac", 40)).Ok && !IsDisposed) UpdateAll(true); }
  string diskJson, diskSent;
  void DisksSeen(DiskMap m, string home, Vol v, long size) {
    Func<string, object, KeyValuePair<string, object>> kv = (k, x) => new KeyValuePair<string, object>(k, x); Func<KeyValuePair<string, object>[], Dictionary<string, object>> o = l => l.ToDictionary(x => x.Key, x => x.Value);
    Saves.Load1(); diskJson = Updates.Json(o(new[] { kv("home", home ?? ""), kv("used", size), kv("disks", m.Disks.Select(d => o(new[] { kv("name", d.Name), kv("type", (d.Media == "Unspecified" ? "" : d.Media + " ") + d.Bus), kv("size", d.Size), kv("letters", d.Letters), kv("state", DiskPage.State(d.Health)), kv("bad", d.Bad), kv("use", DiskPage.Use(d)), kv("store", v != null && v.Disk != "" && v.Disk == d.Id) })).ToList()),
      kv("raids", m.Raids.Select(r => o(new[] { kv("name", r.Name), kv("level", Disks.LevelName(r.Level)), kv("size", r.Size), kv("letters", r.Letters), kv("count", r.Uids.Count), kv("bad", r.Bad), kv("busy", r.Op.Replace(" ", "").Contains("InService")) })).ToList()), kv("vols", m.Vols.Where(x => x.Size > 0).Select(x => o(new[] { kv("letter", x.Letter), kv("label", x.Label), kv("size", x.Size), kv("left", x.Left), kv("store", v == x) })).ToList()) }));
  }
  protected override void SetVisibleCore(bool v) { if (hidden && v) { hidden = false; if (!IsHandleCreated) CreateHandle(); v = false; } base.SetVisibleCore(v); }
  protected override void WndProc(ref Message m) { if (m.Msg == Program.Wake) Front(); else if (m.Msg == Program.Quit) { if (!busy && !rebooting && !Drives.Busy && !Saves.Busy && !Saves.Copying) { leaving = true; Close(); Application.Exit(); } } base.WndProc(ref m); }
  void Front() { Show(); WindowState = FormWindowState.Normal; Activate(); Native.SetForegroundWindow(Handle); next = DateTime.MinValue; }
  protected override void OnFormClosing(FormClosingEventArgs e) {
    if (!leaving && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); if (told == null) told = true; if (!prefs_hint) { prefs_hint = true; Tip("App vẫn chạy cạnh đồng hồ để giữ trang hoạt động."); } return; }
    clock.Stop(); tray.Visible = false; Native.Awake(false); Wsl.Release(); base.OnFormClosing(e);
  }
  bool prefs_hint;
  void Leave1() { if (busy || rebooting || jobbing || Side || Win.Busy || Drives.Busy || Saves.Busy || Saves.Copying || Tools.Busy) { Ui.Error("Đang làm dở việc khác. Hãy chờ xong rồi thoát."); return; } if (prefs.On && !Ui.Ask("Thoát app thì trang có thể tự tắt sau ít phút, vì không còn gì giữ WSL chạy. Vẫn thoát?")) return; leaving = true; Close(); Application.Exit(); }
  void Tip(string t, bool bad = false) { if (Ui.Test != null) { Ui.Test("BAO " + t); return; } tray.ShowBalloonTip(6000, App.Name, t, bad ? ToolTipIcon.Warning : ToolTipIcon.Info); }

  /** Xem tình trạng, và tự sửa khi trang hỏng dù người dùng muốn nó chạy. */
  public async void Look() {
    if (looking || busy || rebooting) return; looking = true;
    try {
      if (string.IsNullOrEmpty(distro)) { var d = await Wsl.Find(prefs.Distro); if (IsDisposed) return; distro = d; if (!string.IsNullOrEmpty(d) && d != prefs.Distro) { prefs.Distro = d; prefs.Save(); } if (string.IsNullOrEmpty(d)) { last = null; Draw(); return; } }
      if (prefs.On) { bool had = Wsl.Held; Wsl.Hold(distro); if (!had) woke = DateTime.Now; } else if (!await Wsl.Running(distro)) { last = null; Draw(); return; } // đang tắt thì đừng đánh thức WSL chỉ để hỏi
      var s = await Wsl.Look(distro); if (IsDisposed || busy) return; if (prefs.Backup > s.Backup.Ticks) s.Backup = new DateTime(prefs.Backup); last = s; if (s.Local) { await Publish(); if (diskJson != null && diskJson != diskSent) { var dj = diskJson; if ((await Wsl.Bash(distro, Put("o-dia.json", dj), 40)).Ok) diskSent = dj; } if (IsDisposed || busy || rebooting) return; if (s.Want != null && prefs.On) { UpdateAll(true); return; } if (s.Job != null && prefs.On && !jobbing) { RunJob(s.Job); return; } }
      badLocal = s.Local ? 0 : badLocal + 1; bool shut = prefs.NetOff && s.Tunnel && !s.Up("tunnel"); if (s.Up("tunnel") && prefs.NetOff && !Net.Working) { prefs.NetOff = false; prefs.Save(); } badNet = s.Local && s.Net == false && !shut ? badNet + 1 : 0; Draw(); if (shut && s.Local) { history.Skip(); await Live(s); return; } if (!prefs.On) { history.Skip(); return; }
      bool fine = s.Local && s.Net != false; var gap = history.Mark(fine ? true : Math.Max(badLocal, badNet) >= 2 ? (bool?)false : null, s.Local ? "Mất đường ra Internet" : "Trang không trả lời"); if (Seen.Visible) Seen.Draw(); if (s.Local) { await Live(s); if (IsDisposed || busy) return; } if (gap != null && gap.To - gap.From >= 60) Tell("Trang đã chạy lại", "Trang vừa bị ngắt " + Page.Long(gap.To - gap.From) + " từ " + Page.Unix(gap.From).ToString("HH:mm") + ". Lý do: " + gap.Why.ToLowerInvariant() + ".");
      bool good = s.Local && s.Net != false; if (good) { if (told == false) Tip("Trang đã chạy lại bình thường."); told = true; } else if (told == true && Math.Max(badLocal, badNet) >= 2) { told = false; Tip(s.Local ? "Khách không vào được trang từ Internet." : "Trang không trả lời.", true); }
      if (!s.Site) { distro = null; return; } bool calm = (DateTime.Now - woke).TotalSeconds > Grace;
      if (badLocal >= 3 && calm && (DateTime.Now - healed).TotalMinutes > 5) { healed = DateTime.Now; await Do("Trang không trả lời, đang tự bật lại...", "fixnhanh start", 300, null); }
      else if (badNet >= 3 && calm && s.Tunnel && (DateTime.Now - fixedNet).TotalMinutes > 10 && System.Net.NetworkInformation.NetworkInterface.GetIsNetworkAvailable()) { fixedNet = DateTime.Now; await Do("Mất đường ra Internet, đang nối lại...", Here + "docker compose up -d && docker compose restart proxy tunnel", 180, null); }
    } finally { looking = false; if (!IsDisposed) next = DateTime.Now.AddSeconds(last != null && last.Local && last.Net != false ? Visible ? 20 : 30 : 8); }
  }
  /** WSL vừa bật thì Docker cần thời gian, chưa vội coi là hỏng. */ public static int Grace = 90;
  public const string Here = "cd \"$(sed -n 's/^cd \"\\(.*\\)\" ||.*/\\1/p' /usr/local/bin/fixnhanh | head -1)\" || return 1\n";
  void Set(Mood m, string head, string note) { board.Mood = m; board.Head = head; board.Note = note; }
  void Draw() {
    var s = last; board.S = s; bool found = !string.IsNullOrEmpty(distro);
    if (distro == null && !looking) Set(Mood.Wait, "Đang kiểm tra...", ""); else if (distro == null) Set(Mood.Bad, "Máy này chưa có Linux trong WSL", "Mở CMD, chạy: wsl --install -d Ubuntu-24.04"); else if (distro == "") Set(Mood.Bad, "Chưa thấy trang S3 trong WSL", "Hãy chạy file cài fixnhanh-install.sh trước, rồi mở lại app này.");
    else if (!prefs.On && (s == null || !s.Local)) Set(Mood.Off, "Trang đang tắt", "Bấm Bật trang để khách vào được."); else if (s == null) Set(Mood.Wait, "Đang kiểm tra...", "");
    else if (!s.Site) Set(Mood.Bad, "Không đọc được tình trạng trang", s.Error); else if (!s.Local) Set(badLocal < 3 ? Mood.Wait : Mood.Bad, badLocal < 3 ? "Trang đang khởi động" : "Trang không trả lời", badLocal < 3 ? "Thường mất khoảng một phút sau khi bật máy." : "App sẽ tự bật lại. Nếu vẫn lỗi, bấm Nhật ký để xem.");
    else if (s.Net == false && prefs.NetOff && !s.Up("tunnel")) Set(Mood.Warn, "Trang chạy, Tunnel đang tắt", "Khách chưa vào được bằng tên miền. Vào mục Tunnel để bật lại."); else if (s.Net == false) Set(Mood.Warn, "Trang chạy, nhưng Internet chưa vào được", s.Url + " không trả lời. Kiểm tra mạng của máy."); else if (s.Net == null) Set(Mood.Good, "Trang đang chạy trên máy này", s.Url + " (chưa nối tên miền)"); else Set(Mood.Good, "Trang đang chạy, khách vào được", s.Url);
    bool live = s != null && s.Local; foreach (var b in new[] { open, admin }) b.Enabled = live; onoff.Text = mOnOff.Text = prefs.On || live ? "Tắt trang" : "Bật trang"; onoff.Enabled = mOnOff.Enabled = found && !busy; again.Enabled = update.Enabled = name.Enabled = back.Enabled = found && !busy && prefs.On; save.Enabled = found && !busy && live; logs.Enabled = found && s != null && s.Site; mOpen.Enabled = live; onoff.Invalidate(); bool hot = HasNew; update.Text = hot ? "Có bản " + fresh.Version : "Cập nhật"; update.BackColor = hot ? Ui.Brand : Skin.Tint; update.ForeColor = hot ? Color.White : Skin.Ink; update.Invalidate();
    filling = true; daily.Text = "Tự sao lưu lúc " + prefs.At + " mỗi ngày, giữ " + prefs.Keep + " bản mới nhất"; daily.Enabled = found && !busy && s != null && s.Site; if (s != null && s.Site) daily.Checked = s.Auto; filling = false; if (Saves.Visible) Saves.States(); board.Invalidate(); var t = App.Name + ": " + board.Head; tray.Text = t.Length > 63 ? t.Substring(0, 60) + "..." : t;
  }
  /** Chạy một việc, khoá các nút trong lúc đó, dòng mới nhất hiện ở chân cửa sổ. done: câu báo khi xong. */
  async Task<bool> Do(string what, string script, int seconds, string done) {
    if (busy) return false; busy = true; if (done != null) history.Skip(); foot.ForeColor = Skin.Mute; foot.Text = what; Draw(); var r = await Wsl.Bash(distro, script, seconds, x => { var t = Clean(x); if (t != "" && IsHandleCreated) try { BeginInvoke((Action)(() => { if (busy) foot.Text = what + " " + t; })); } catch (InvalidOperationException) { } });
    if (IsDisposed) return false; busy = false; next = DateTime.MinValue; badLocal = badNet = 0; woke = DateTime.Now; foot.Text = r.Ok ? done ?? "" : ""; Draw();
    if (!r.Ok) { var l = r.Text.Split('\n').Select(Clean).Where(x => x != "").ToList(); var why = l.LastOrDefault(x => x.StartsWith("[LOI]")) ?? l.LastOrDefault() ?? "Mã lỗi " + r.Code; foot.ForeColor = Board.Of(Mood.Bad); foot.Text = why.Replace("[LOI] ", "Lỗi: "); if (done != null) Ui.Error(what.TrimEnd('.') + " không xong.\n\n" + string.Join("\n", l.Skip(Math.Max(0, l.Count - 8)))); } return r.Ok;
  }
  static string Clean(string s) { return System.Text.RegularExpressions.Regex.Replace(s, "\x1b\\[[0-9;?]*[A-Za-z]", "").Trim(); }
  public async void Toggle() {
    if (busy || string.IsNullOrEmpty(distro)) return; bool on = !(prefs.On || (last != null && last.Local)); if (!on && !Ui.Ask("Tắt trang? Khách sẽ không vào được và không tải file được cho tới khi bật lại. Dữ liệu vẫn giữ nguyên.")) return;
    if (on) { prefs.On = true; prefs.Save(); Wsl.Hold(distro); Native.Awake(prefs.Awake); await Do("Đang bật trang...", Boot1, 400, "Đã bật trang."); }
    else if (await Do("Đang tắt trang...", "fixnhanh stop", 200, "Đã tắt trang.")) { prefs.On = false; prefs.Save(); told = null; Wsl.Release(); Native.Awake(false); if (last != null) { last.Local = false; last.Net = null; } Draw(); }
  }
  public async void Restart() { if (Ui.Ask("Khởi động lại trang? Khách bị ngắt khoảng một phút.")) await Do("Đang khởi động lại...", "fixnhanh restart", 400, "Đã khởi động lại."); }
  public async void Backup() {
    var dir = AskDir(this, Directory.Exists(prefs.Folder) ? prefs.Folder : App.Home); if (dir == null) return; var to = Wsl.PathOf(dir); if (to == null) { Ui.Error("Hãy chọn thư mục trên ổ của máy này, không chọn ổ mạng."); return; }
    if (!Ui.Ask("Sao lưu vào " + dir + "?\n\nTrang tạm dừng trong lúc chép, nhiều dữ liệu thì lâu hơn.")) return; prefs.Folder = dir; prefs.Save(); if (await Do("Đang sao lưu...", "fixnhanh backup " + Wsl.Quote(to), 6 * 3600, "Đã sao lưu vào " + dir)) { prefs.Backup = DateTime.Now.Ticks; prefs.Save(); if (Saves.Visible) Saves.Load1(); Tip("Đã sao lưu xong. File chứa mật khẩu và dữ liệu khách, hãy cất kỹ."); }
  }
  public void SetDaily(bool on) { if (last != null && !busy) Daily(on); }
  async void Daily(bool on) { bool ok = await Do(on ? "Đang bật lịch sao lưu..." : "Đang tắt lịch sao lưu...", on ? "fixnhanh auto on " + prefs.At + " " + prefs.Keep : "fixnhanh auto off", 60, on ? "Mỗi ngày lúc " + prefs.At + " trang dừng ít phút để sao lưu. Bản lưu nằm trong WSL." : "Đã tắt lịch sao lưu."); if (last != null) last.Auto = ok ? on : !on; Draw(); }
  public async void UpdateSite() {
    var f = AskFile(this); if (f == null) return; var p = Wsl.PathOf(f); if (p == null) { Ui.Error("Hãy chép file cài vào ổ của máy này trước."); return; } if (!Genuine(f)) { Ui.Error("Đây không phải file cài FixNhanh S3. Hãy chọn fixnhanh-install.sh tải từ kho của bạn."); return; }
    if (!Ui.Ask("Cập nhật trang bằng file này?\n\n" + f + "\n\nTài khoản và dữ liệu giữ nguyên. Chỉ dùng file bạn tự tải từ kho của mình.")) return;
    await Do("Đang cập nhật...", Installer(p), 3600, "Đã cập nhật trang.");
  }
  static string Installer(string p) {
    // setsid: cắt khỏi cửa sổ lệnh ẩn, để file cài dùng luôn thông tin cũ thay vì ngồi chờ người gõ. Đang dùng tên miền thì giữ tên miền.
    return Here + "t=; grep -q '^COMPOSE_PROFILES=.*tunnel' .env || t=--no-tunnel\nsetsid -w bash " + Wsl.Quote(p) + " $t";
  }
  /* ---- Tự hỏi bản mới, báo lên web Quản trị, và cài khi được bấm ở app hoặc ở web ---- */
  Release fresh; string checkError, sent; DateTime nextCheck = DateTime.MinValue; bool checking, updating;
  public Release Fresh { get { return fresh; } } public string CheckError { get { return checkError; } }
  bool NewSite { get { return fresh != null && fresh.Site != null && last != null && last.Site && Updates.Newer(fresh.Version, last.Web); } } bool NewApp { get { return fresh != null && fresh.App != null && Updates.Newer(fresh.Version, App.Version); } }
  public bool HasNew { get { return NewSite || NewApp; } } public string SiteVersion { get { return last == null || last.Web == "0.0" ? "cũ" : last.Web; } }
  async void Check1() { await Check(); }
  public async Task Check() {
    if (checking) return; checking = true; nextCheck = DateTime.Now.AddMinutes(30); var key = Config.Unseal(prefs.Key);
    try { fresh = await Task.Run(() => Updates.Latest(key)); checkError = null; } catch (Exception e) { checkError = e.Message; } finally { checking = false; }
    if (IsDisposed) return; if (HasNew && prefs.Told != fresh.Version) { prefs.Told = fresh.Version; prefs.Save(); Tip("Có bản cập nhật " + fresh.Version + ". Bấm nút Có bản " + fresh.Version + " trong app, hoặc cập nhật trên web Quản trị."); } if (!busy) Draw(); if (last != null && last.Local) await Publish();
  }
  static string Dict(params string[] kv) { var d = new Dictionary<string, string>(); for (int i = 0; i < kv.Length; i += 2) d[kv[i]] = kv[i + 1]; return Updates.Json(d); }
  /** Ghi tin bản mới vào dữ liệu của web để trang Quản trị báo. Chỉ ghi khi có thay đổi. */
  async Task Publish() {
    if (fresh == null || string.IsNullOrEmpty(distro)) return; var t = Updates.Json(new Dictionary<string, object> { { "version", fresh.Version }, { "web", fresh.Site == null ? "0" : fresh.Version }, { "app", fresh.App == null ? "0" : fresh.Version }, { "have", App.Version }, { "notes", fresh.Notes } }); if (t == sent) return;
    if ((await Wsl.Bash(distro, Put("ban-moi.json", t) + (sent == null && !updating ? " && docker compose exec -T app rm -f data/cap-nhat/trang-thai.json" : ""), 40)).Ok) sent = t;
  }
  static string Put(string file, string text) { return Here + "echo " + Convert.ToBase64String(Encoding.UTF8.GetBytes(text)) + " | base64 -d | docker compose exec -T app sh -c 'mkdir -p data/cap-nhat && cat >data/cap-nhat/tam && mv data/cap-nhat/tam data/cap-nhat/" + file + "'"; }
  Task State(string state, string text) { return Wsl.Bash(distro, Put("trang-thai.json", Dict("state", state, "text", text)), 40); }
  public static Func<Form, UpdateForm, string> AskUpdate = (o, f) => { using (f) { f.ShowDialog(o); return f.Choice; } };
  bool showing;
  /** Bấm nút là hỏi lại GitHub ngay, không dùng kết quả của lần hỏi trước. */
  public async void ShowUpdate() {
    if (busy || rebooting || showing) return; showing = true; foot.ForeColor = Skin.Mute; foot.Text = "Đang hỏi GitHub..."; try { while (checking) await Task.Delay(100); await Check(); } finally { showing = false; } if (IsDisposed || busy) return; foot.Text = ""; var c = AskUpdate(this, new UpdateForm(this)); if (c == "tai") UpdateAll(false); else if (c == "file") UpdateSite();
  }
  public void SetKey(string k) { prefs.Key = k == "" ? "" : Config.Seal(k); prefs.Save(); fresh = null; }
  public async void UpdateAll(bool web) {
    if (busy || rebooting || updating || Side || Drives.Busy || Win.Busy || Saves.Busy || Saves.Copying || Tools.Busy || string.IsNullOrEmpty(distro)) return; updating = rebooting = busy = true; history.Skip(); string bad = null, cur = null; bool self = false; foot.ForeColor = Skin.Mute; foot.Text = "Đang hỏi bản mới..."; Draw();
    try {
      if (web) await Wsl.Bash(distro, Here + "docker compose exec -T app rm -f data/cap-nhat/yeu-cau", 40); while (checking) await Task.Delay(100); await Check(); if (IsDisposed) return; if (checkError != null) { bad = checkError; return; }
      bool site = NewSite, app = NewApp && Updates.CanReplace(); if (!site && !app) { if (NewApp) bad = "App đang chạy thử nên không tự thay được. Hãy cài app trước."; else foot.Text = "Đang ở bản mới nhất."; return; }
      var r = fresh; var v = r.Version; string fs = null, fa = null; foot.Text = "Đang tải bản " + v + "..."; await State("lam", "Đang tải bản " + v + "."); var key = Config.Unseal(prefs.Key);
      try { if (site) fs = await Task.Run(() => Updates.Get(r.Site, key, "fixnhanh-install.sh")); if (app) fa = await Task.Run(() => Updates.Get(r.App, key, "FixNhanhMayChu.exe")); if (site && !Genuine(fs)) throw new Exception("File cài tải về không đúng."); } catch (Exception e) { bad = e.Message; } if (IsDisposed || bad != null) return;
      if (site) { await State("lam", "Đang cài bản " + v + ". Trang sẽ ngắt khoảng một phút."); busy = false; if (!await Do("Đang cập nhật...", Installer(Wsl.PathOf(fs)), 3600, web ? null : "")) { bad = foot.Text; return; } busy = true; if (last != null) last.Web = v; }
      if (app) { await State("lam", "Đang thay app FixNhanh Máy Chủ."); try { Updates.Launch(fa); self = true; } catch (Exception e) { bad = "Chưa thay được app: " + e.Message; return; } }
      cur = v;
    } finally {
      updating = rebooting = busy = false; next = DateTime.MinValue;
      if (self) { leaving = true; Close(); Application.Exit(); } else if (!IsDisposed) { if (cur != null) { foot.Text = "Đã cập nhật lên " + cur + "."; Tip(foot.Text); } if (bad != null) { foot.ForeColor = Board.Of(Mood.Bad); foot.Text = bad; Tip("Chưa cập nhật được. " + bad, true); } Draw(); Settle(bad); }
    }
  }
  async void Settle(string bad) { if (bad != null) await State("loi", bad); else await Wsl.Bash(distro, Here + "docker compose exec -T app rm -f data/cap-nhat/trang-thai.json", 40); }
  public void RestoreIt() {
    var f = AskBackup(this); if (f == null) return; var p = Wsl.PathOf(f); if (p == null) { Ui.Error("Hãy chép bản sao lưu vào ổ của máy này trước."); return; } RestoreFrom(p, f);
  }
  public async void RestoreFrom(string p, string show) {
    if (busy || rebooting || !Sure(this, show)) return; Turn(0);
    if (await Do("Đang khôi phục...", "fixnhanh restore " + Wsl.Quote(p) + " --yes", 6 * 3600, "Đã khôi phục bản sao lưu.")) Tip("Đã khôi phục. Đăng nhập bằng mật khẩu của lúc sao lưu.");
  }
  /** Nối hoặc đổi tên miền cần đăng nhập Cloudflare, nên mở cửa sổ lệnh thật để người dùng trả lời. */
  public async void Domain() {
    if (!Ui.Ask("Nối trang với tên miền, hoặc đổi tên miền khác?\n\nBạn chọn file cài fixnhanh-install.sh, rồi trả lời trong cửa sổ đen hiện ra: tên miền trang web, tên miền S3, và mở đường dẫn Cloudflare để đăng nhập. Dữ liệu giữ nguyên.")) return;
    var f = AskFile(this); if (f == null) return; var p = Wsl.PathOf(f); if (p == null || !Genuine(f)) { Ui.Error("Hãy chọn đúng file fixnhanh-install.sh nằm trên ổ của máy này."); return; }
    if (await Do("Đang chuẩn bị...", "cp " + Wsl.Quote(p) + " /root/fixnhanh-install.sh && printf '%s\\n' 'bash /root/fixnhanh-install.sh' 'echo; read -rp \"Nhan Enter de dong cua so.\"' >/root/noi-ten-mien.sh", 60, "Làm tiếp trong cửa sổ đen vừa mở.")) try { Console1(distro, "/root/noi-ten-mien.sh"); } catch (Exception e) { Ui.Error(e.Message); }
  }
  public static Action<string, string> Console1 = (d, script) => System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(Wsl.Exe, "-d " + d + " -u root --exec bash " + script) { UseShellExecute = true }).Dispose();
  /** Tắt trang cho gọn, tắt WSL rồi bật lại tất cả. */
  public async void RestartWsl(string done) {
    if (busy || rebooting || Side || Saves.Busy || Saves.Copying) { Ui.Error("Đang làm dở việc khác. Mức mới sẽ có tác dụng ở lần WSL khởi động sau."); return; } Turn(0); rebooting = true; bool on = prefs.On && !string.IsNullOrEmpty(distro);
    try {
      if (on && !await Do("Đang tắt trang...", "fixnhanh stop", 200, "")) return; Wsl.Release(); foot.Text = "Đang khởi động lại WSL..."; bool ok = await Wsl.Shutdown(); if (IsDisposed) return; if (!ok) Ui.Error("Chưa tắt được WSL. Khởi động lại máy để áp dụng.");
      if (on) { Wsl.Hold(distro); await Do("Đang bật trang...", Boot1, 400, done); } else foot.Text = done;
    } finally { rebooting = false; next = DateTime.MinValue; }
  }
  /** Chuyển cả Linux sang ổ khác. Hỏng giữa chừng thì bản cũ vẫn ở chỗ cũ và trang được bật lại. */
  public async void MoveStore(string dir) {
    if (busy || rebooting || Saves.Busy || Saves.Copying || string.IsNullOrEmpty(distro)) { Ui.Error("Đang làm dở việc khác. Hãy chờ xong rồi thử lại."); return; } if (Directory.Exists(dir) && Directory.EnumerateFileSystemEntries(dir).Any()) { Ui.Error("Thư mục " + dir + " đã có file. Hãy đổi tên hoặc dọn thư mục đó trước."); return; }
    Turn(0); rebooting = true; bool on = prefs.On, done = false; string why = ""; try {
      if (on && !await Do("Đang tắt trang...", "fixnhanh stop", 200, "")) return; Wsl.Release(); foot.ForeColor = Skin.Mute; foot.Text = "Đang chuyển kho sang " + dir + ". Kho lớn sẽ lâu, đừng tắt máy..."; Set(Mood.Wait, "Đang chuyển kho sang ổ khác", "Trang tạm dừng cho tới khi chép xong."); board.Invalidate(); Lock1(); Native.Awake(true);
      try { Directory.CreateDirectory(dir); var r = await Wsl.Move(distro, dir); if (IsDisposed) return; var now = Disks.Home(distro) ?? ""; done = r.Ok && string.Equals(now.TrimEnd('\\'), dir, StringComparison.OrdinalIgnoreCase); why = r.Text.Trim(); if (!done && Directory.Exists(dir) && !Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir); } catch (Exception e) { why = e.Message; }
      if (!done) Ui.Error("Chưa chuyển được. Kho vẫn ở chỗ cũ" + (on ? ", trang sẽ được bật lại." : ".") + "\n\n" + why); Native.Awake(prefs.Awake && prefs.On);
      if (on) { Wsl.Hold(distro); await Do("Đang bật trang...", Boot1, 400, done ? "Đã chuyển kho sang " + dir + "." : ""); } else { foot.Text = done ? "Đã chuyển kho sang " + dir + "." : ""; Draw(); }
    } finally { rebooting = false; next = DateTime.MinValue; }
  }
  void Lock1() { foreach (var b in new[] { open, admin, onoff, again, save, back, logs, update, name }) b.Enabled = false; }
  const string Boot1 = "for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 1; done\nfixnhanh start";
  public static bool Genuine(string f) { try { using (var r = new StreamReader(f, Encoding.UTF8)) { var b = new char[60000]; int n = r.ReadBlock(b, 0, b.Length); var s = new string(b, 0, n); return s.StartsWith("#!/usr/bin/env bash\n# FixNhanh S3:") && s.Contains("\n__GOI_CAI_DAT__\n"); } } catch (Exception) { return false; } }
  protected override void Dispose(bool d) { if (d) { clock.Dispose(); tray.Dispose(); } base.Dispose(d); }
}
/** Nhật ký từng phần, để chép gửi người hỗ trợ. */
class LogForm : Form {
  readonly string distro; readonly ComboBox pick; readonly TextBox box; readonly string[] ids; readonly string cmd; int run;
  public LogForm(string distro, Status s) {
    this.distro = distro; Text = "Nhật ký"; Icon = Ui.AppIcon; Font = new Font("Segoe UI", 9.75f); BackColor = Color.White; AutoScaleMode = AutoScaleMode.None; StartPosition = FormStartPosition.CenterParent; ClientSize = new Size(Ui.Px(820), Ui.Px(520)); MinimumSize = new Size(Ui.Px(500), Ui.Px(320)); ShowInTaskbar = false; MinimizeBox = false;
    ids = new[] { "app", "minio", "tunnel", "proxy", "clamav" }.Where(x => s.Parts.Any(p => p.Id == x)).ToArray(); var name = new Dictionary<string, string> { { "app", "Trang web" }, { "minio", "Kho lưu file" }, { "tunnel", "Nối Internet" }, { "proxy", "Cổng nhận file" }, { "clamav", "Quét virus" } };
    pick = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = Ui.Px(200), AccessibleName = "Xem phần nào", Location = new Point(Ui.Px(16), Ui.Px(14)) }; foreach (var x in ids) pick.Items.Add(name[x]); Skin.Dress(pick); Controls.Add(pick);
    var again = Dlg.Btn("Tải lại", Fill); again.Location = new Point(Ui.Px(228), Ui.Px(12)); var copy = Dlg.Btn("Sao chép", () => { try { if (box.Text != "") Clipboard.SetText(box.Text); } catch (System.Runtime.InteropServices.ExternalException) { } }); copy.Location = new Point(Ui.Px(320), Ui.Px(12)); Controls.Add(again); Controls.Add(copy);
    box = new TextBox { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Both, WordWrap = false, Font = new Font("Consolas", 9.5f), BackColor = Color.FromArgb(247, 249, 253), BorderStyle = BorderStyle.FixedSingle, Bounds = new Rectangle(Ui.Px(16), Ui.Px(58), Ui.Px(788), Ui.Px(446)), Anchor = AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Top | AnchorStyles.Bottom, AccessibleName = "Nội dung nhật ký" }; Controls.Add(box);
    pick.SelectedIndexChanged += (o, e) => Fill(); Shown += (o, e) => { if (ids.Length > 0) pick.SelectedIndex = 0; };
  }
  /** Nhật ký của một thứ khác: chạy lệnh cho trước, không có ô chọn phần. */
  public LogForm(string distro, string cmd, string title) : this(distro, new Status()) { this.cmd = cmd; Text = title; pick.Visible = false; Shown += (o, e) => Fill(); }
  async void Fill() {
    if (cmd != null) { int now = ++run; box.Text = "Đang tải..."; var a = await Wsl.Bash(distro, cmd, 40); if (IsDisposed || now != run) return; box.Text = a.Text.Trim() == "" ? "Chưa có gì." : a.Text.Replace("\n", "\r\n"); box.SelectionStart = box.TextLength; box.ScrollToCaret(); return; }
    if (pick.SelectedIndex < 0) return; int me = ++run; box.Text = "Đang tải..."; var r = await Wsl.Bash(distro, "cd \"$(sed -n 's/^cd \"\\(.*\\)\" ||.*/\\1/p' /usr/local/bin/fixnhanh | head -1)\" && docker compose logs --no-color --no-log-prefix -t --tail 300 " + ids[pick.SelectedIndex], 40);
    if (IsDisposed || me != run) return; box.Text = r.Text.Trim() == "" ? "Chưa có gì." : r.Text.Replace("\n", "\r\n"); box.SelectionStart = box.TextLength; box.ScrollToCaret();
  }
  public string Body { get { return box.Text; } }
  protected override bool ProcessCmdKey(ref Message m, Keys k) { if (k == Keys.Escape) { Close(); return true; } return base.ProcessCmdKey(ref m, k); }
}
}
