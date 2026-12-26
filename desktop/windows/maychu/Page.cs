using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FixNhanh {
/** Khung chung của các thẻ: xếp từ trên xuống, dòng báo ở chân thẻ. */
class Page : Panel {
  protected readonly MainForm Main; protected readonly Label Note1; protected int Y; protected bool Busy1; readonly ToolTip tip = new ToolTip();
  public string Foot { get { return Note1.Text; } } public bool Busy { get { return Busy1; } }
  public Page(MainForm main, int w, int h) { Main = main; Size = new Size(w, h); BackColor = Color.White; Note1 = new Label { AutoSize = false, AutoEllipsis = true, UseMnemonic = false, ForeColor = Skin.Mute, Bounds = new Rectangle(0, h - Ui.Px(24), w, Ui.Px(22)) }; Controls.Add(Note1); Disposed += (s, e) => tip.Dispose(); }
  protected void Say(string t, bool bad = false) { Note1.ForeColor = bad ? Board.Of(Mood.Bad) : Skin.Mute; Note1.Text = t; tip.SetToolTip(Note1, t); }
  protected Label Title(string t) { var l = new Label { Text = t, AutoSize = true, UseMnemonic = false, Font = new Font("Segoe UI Semibold", 9.75f), Location = new Point(-Ui.Px(2), Y) }; Controls.Add(l); Y += Ui.Px(26); return l; }
  protected Label Line(int tall) { var l = new Label { AutoSize = false, AutoEllipsis = true, UseMnemonic = false, ForeColor = Skin.Mute, Bounds = new Rectangle(0, Y, Width, tall) }; Controls.Add(l); Y += tall; return l; }
  protected Pill Make(string t, string icon, Action a, bool main = false) { var b = (Pill)Dlg.Btn(t, a, main); b.Icon = icon; b.AutoSize = false; b.Margin = Padding.Empty; Controls.Add(b); return b; }
  protected void Row(params Pill[] l) { int gap = Ui.Px(10), bw = (Width - gap * (l.Length - 1)) / l.Length; for (int i = 0; i < l.Length; i++) l[i].SetBounds(i * (bw + gap), Y, bw, Ui.Px(38)); Y += Ui.Px(48); }
  /** part: phần trăm bề ngang của từng cột. */
  protected ListView List(int tall, string name, string[] cols, int[] part) {
    var l = new ListView { View = View.Details, FullRowSelect = true, HideSelection = false, MultiSelect = false, HeaderStyle = ColumnHeaderStyle.Nonclickable, BorderStyle = BorderStyle.FixedSingle, Bounds = new Rectangle(0, Y, Width, tall), AccessibleName = name, ShowItemToolTips = true };
    int room = Width - Ui.Px(24); for (int i = 0; i < cols.Length; i++) l.Columns.Add(cols[i], room * part[i] / 100); typeof(Control).GetProperty("DoubleBuffered", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).SetValue(l, true, null); Controls.Add(l); Y += tall + Ui.Px(12); return l;
  }
  /** Thay nội dung danh sách, giữ dòng đang chọn theo khoá. */
  protected static void Fill(ListView l, IEnumerable<ListViewItem> items, string empty) {
    var was = l.SelectedItems.Count == 0 ? null : l.SelectedItems[0].Name; int top = l.TopItem == null ? 0 : l.TopItem.Index; l.BeginUpdate(); l.Items.Clear(); l.Items.AddRange(items.ToArray()); if (l.Items.Count == 0) l.Items.Add(new ListViewItem(empty) { ForeColor = Skin.Pale });
    foreach (ListViewItem i in l.Items) if (!string.IsNullOrEmpty(was) && i.Name == was) i.Selected = true; if (top > 0 && top < l.Items.Count) l.TopItem = l.Items[top]; l.EndUpdate();
  }
  protected bool Ready() { if (!string.IsNullOrEmpty(Main.Distro)) return true; Say("Chưa thấy trang S3 trên máy này.", true); return false; }
  public static string Ago(DateTime t) { var d = DateTime.Now - t; return d.TotalMinutes < 1 ? "vừa xong" : d.TotalHours < 1 ? (int)d.TotalMinutes + " phút trước" : d.TotalDays < 1 ? (int)d.TotalHours + " giờ trước" : d.TotalDays < 31 ? (int)d.TotalDays + " ngày trước" : t.ToString("dd/MM/yyyy"); }
  public static string Long(double s) { return s < 60 ? (int)s + " giây" : s < 3600 ? (int)(s / 60) + " phút" : s < 86400 ? (int)(s / 3600) + " giờ " + (int)(s % 3600 / 60) + " phút" : (int)(s / 86400) + " ngày"; }
  public static DateTime Unix(long s) { return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(s).ToLocalTime(); }
}
/** Mục ở cột bên trái. */
class Nav : Pill {
  public bool On; bool hot; protected override void OnMouseEnter(EventArgs e) { hot = true; base.OnMouseEnter(e); } protected override void OnMouseLeave(EventArgs e) { hot = false; base.OnMouseLeave(e); }
  protected override void OnPaint(PaintEventArgs e) {
    if (SystemInformation.HighContrast) { base.OnPaint(e); return; } var g = e.Graphics; g.Clear(Parent.BackColor); if (On || hot) Skin.Fill(g, ClientRectangle, 7, On ? Ui.Brand : Skin.Hover); var c = On ? Color.White : Skin.Ink; Skin.Glyph(g, Icon, new Rectangle(Ui.Px(12), 0, Ui.Px(18), Height), 16, On ? Color.White : Ui.Brand);
    TextRenderer.DrawText(g, Text, Font, new Rectangle(Ui.Px(Skin.Icons ? 40 : 12), 0, Width - Ui.Px(44), Height), c, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis); if (Focused && ShowFocusCues) Skin.Edge(g, Rectangle.Inflate(ClientRectangle, -2, -2), 6, On ? Color.White : Ui.Brand);
  }
}
/** Hỏi trang qua server/tro-ly.js, chạy thẳng trong container nên không cần đăng nhập. */
static class Aide {
  /** input đi qua ống, không nằm trong dòng lệnh, để mật khẩu không lộ trong danh sách tiến trình. */
  public static async Task<Dictionary<string, object>> Ask(string distro, string job, string input = null, int seconds = 60) {
    var r = await Wsl.Bash(distro, MainForm.Here + (input == null ? "" : "echo " + Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(input)) + " | base64 -d | ") + "docker compose exec -T app node server/tro-ly.js " + job, seconds); var t = r.Text.Split('\n').LastOrDefault(x => x.StartsWith("{\"ok\":"));
    if (t == null) throw new Exception(r.Text.Contains("Cannot find module") ? "Trang đang ở bản cũ. Hãy bấm Cập nhật để dùng mục này." : r.Code == -2 ? r.Text : "Trang chưa trả lời. Kiểm tra trang có đang chạy không.");
    var o = (Dictionary<string, object>)new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = 20000000 }.DeserializeObject(t); if (!(bool)o["ok"]) throw new Exception(Str(o, "error")); return o;
  }
  public static string Str(Dictionary<string, object> o, string k) { object v; return o.TryGetValue(k, out v) && v != null ? Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) : ""; }
  public static long Num(Dictionary<string, object> o, string k) { object v; return o.TryGetValue(k, out v) && v != null ? Convert.ToInt64(v) : 0; }
}
}
