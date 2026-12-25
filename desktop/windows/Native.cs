using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;

namespace FixNhanh {
static class Native {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; public Rectangle ToRect() { return Rectangle.FromLTRB(L, T, R, B); } }
  [StructLayout(LayoutKind.Sequential)] struct CURSORINFO { public int cbSize, flags; public IntPtr hCursor; public Point pt; }
  [StructLayout(LayoutKind.Sequential)] struct ICONINFO { public bool fIcon; public int xHotspot, yHotspot; public IntPtr hbmMask, hbmColor; }
  [DllImport("user32.dll", SetLastError = true)] public static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint vk);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr h, int id);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int RegisterWindowMessage(string s);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int dx, int dy, int data, IntPtr extra);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] static extern int DwmGetInt(IntPtr h, int a, out int v, int size);
  [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO c);
  [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr h, out ICONINFO i);
  [DllImport("user32.dll")] static extern bool DrawIconEx(IntPtr dc, int x, int y, IntPtr icon, int w, int h, int step, IntPtr br, int flags);
  [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr h);
  [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr h);

  public static Rectangle WindowBounds(IntPtr h) {
    RECT r;
    // Khung thật của cửa sổ, không tính phần bóng đổ vô hình.
    if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0 && r.R > r.L) return r.ToRect();
    GetWindowRect(h, out r); return r.ToRect();
  }
  public class Target { public Rectangle Win; public List<Rectangle> Kids = new List<Rectangle>(); }
  /** Các cửa sổ đang hiện, từ trên xuống dưới, kèm các khung con để bấm chọn (khung nhỏ trước). */
  public static List<Target> Targets() {
    var list = new List<Target>();
    EnumWindows((h, l) => {
      int cloaked; if (!IsWindowVisible(h) || IsIconic(h)) return true;
      if (DwmGetInt(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      if ((GetWindowLong(h, -20) & 0x20) != 0) return true; // cửa sổ cho chuột xuyên qua
      var t = new Target { Win = WindowBounds(h) };
      if (t.Win.Width < 20 || t.Win.Height < 20) return true;
      var cls = new StringBuilder(64); GetClassName(h, cls, 64);
      if (cls.ToString() != "Progman" && cls.ToString() != "WorkerW") {
        EnumChildWindows(h, (c, x) => { RECT r; if (IsWindowVisible(c) && GetWindowRect(c, out r)) { var k = Rectangle.Intersect(r.ToRect(), t.Win); if (k.Width > 60 && k.Height > 40 && k != t.Win) t.Kids.Add(k); } return t.Kids.Count < 400; }, IntPtr.Zero);
        t.Kids.Sort((a, b) => ((long)a.Width * a.Height).CompareTo((long)b.Width * b.Height));
      }
      list.Add(t); return true;
    }, IntPtr.Zero);
    return list;
  }
  public static void DrawCursor(Graphics g, Point origin) {
    var c = new CURSORINFO(); c.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
    if (!GetCursorInfo(ref c) || (c.flags & 1) == 0) return;
    ICONINFO i; int hx = 0, hy = 0;
    if (GetIconInfo(c.hCursor, out i)) { hx = i.xHotspot; hy = i.yHotspot; if (i.hbmMask != IntPtr.Zero) DeleteObject(i.hbmMask); if (i.hbmColor != IntPtr.Zero) DeleteObject(i.hbmColor); }
    var dc = g.GetHdc();
    try { DrawIconEx(dc, c.pt.X - origin.X - hx, c.pt.Y - origin.Y - hy, c.hCursor, 0, 0, 0, IntPtr.Zero, 3); } finally { g.ReleaseHdc(dc); }
  }
}
}
