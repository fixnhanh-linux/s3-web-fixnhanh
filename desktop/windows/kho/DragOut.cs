using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using IComData = System.Runtime.InteropServices.ComTypes.IDataObject;

namespace FixNhanh {
[ComImport, Guid("3D8B0590-F691-11d2-8EA9-006097DF5BD4"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAsync {
  void SetAsyncMode([MarshalAs(UnmanagedType.Bool)] bool on); void GetAsyncMode([MarshalAs(UnmanagedType.Bool)] out bool on); void StartOperation(IntPtr ctx); void InOperation([MarshalAs(UnmanagedType.Bool)] out bool on); void EndOperation(int hr, IntPtr ctx, uint effect);
}
/** Kéo file từ kho ra thư mục Windows: Explorer chỉ hỏi tên trước, lúc thả mới đọc nội dung thẳng từ kho. */
class DragOut : IComData, IAsync {
  [DllImport("shell32.dll")] static extern int SHCreateStdEnumFmtEtc(uint n, FORMATETC[] f, out IEnumFORMATETC e);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint f, UIntPtr n); [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr h); [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr h);
  static readonly short Names = (short)DataFormats.GetFormat("FileGroupDescriptorW").Id, Body = (short)DataFormats.GetFormat("FileContents").Id, Prefer = (short)DataFormats.GetFormat("Preferred DropEffect").Id, Zone = (short)DataFormats.GetFormat("ZoneIdentifier").Id;
  static readonly int Main = Thread.CurrentThread.ManagedThreadId;
  readonly string bucket; readonly Task<List<KeyValuePair<string, Entry>>> list; readonly List<Pipe> pipes = new List<Pipe>(); volatile bool dead, busy; public string Problem;

  public DragOut(string bucket, List<Entry> picked) { this.bucket = bucket; list = Task.Run(() => Store.Expand(bucket, picked, () => dead)); }
  /** Gọi khi thả xong: nếu không ai nhận thì thôi đọc danh sách thư mục. */
  public void Over(bool taken) { if (!taken && !busy) Close(); }
  void Close() { dead = true; lock (pipes) foreach (var p in pipes) p.Close(); }

  /** Đợi dữ liệu mà cửa sổ app vẫn bấm được. */
  static void Wait(Func<bool> ready, WaitHandle bell) { while (!ready()) { if (Thread.CurrentThread.ManagedThreadId == Main) Application.DoEvents(); bell.WaitOne(15); } }
  static FORMATETC F(short f, TYMED t) { return new FORMATETC { cfFormat = f, dwAspect = DVASPECT.DVASPECT_CONTENT, lindex = -1, tymed = t }; }
  static IntPtr Global(byte[] b) { var h = GlobalAlloc(0x42, (UIntPtr)(uint)b.Length); var p = GlobalLock(h); Marshal.Copy(b, 0, p, b.Length); GlobalUnlock(h); return h; }
  static int Known(ref FORMATETC f) { return f.cfFormat == Names || f.cfFormat == Prefer || f.cfFormat == Zone ? ((f.tymed & TYMED.TYMED_HGLOBAL) != 0 ? 0 : unchecked((int)0x80040069)) : f.cfFormat == Body ? ((f.tymed & TYMED.TYMED_ISTREAM) != 0 ? 0 : unchecked((int)0x80040069)) : unchecked((int)0x80040064); }
  public int QueryGetData(ref FORMATETC f) { return Known(ref f); }
  public void GetData(ref FORMATETC f, out STGMEDIUM m) {
    m = new STGMEDIUM(); int no = Known(ref f); if (no != 0) Marshal.ThrowExceptionForHR(no, (IntPtr)(-1));
    if (f.cfFormat == Prefer) { m.tymed = TYMED.TYMED_HGLOBAL; m.unionmember = Global(BitConverter.GetBytes(1)); return; }
    if (f.cfFormat == Zone) { m.tymed = TYMED.TYMED_HGLOBAL; m.unionmember = Global(BitConverter.GetBytes(3)); return; }
    var l = Ready(); if (f.cfFormat == Names) { m.tymed = TYMED.TYMED_HGLOBAL; m.unionmember = Global(Describe(l)); return; }
    if (f.lindex < 0 || f.lindex >= l.Count) throw new COMException("", unchecked((int)0x80040068));
    var p = new Pipe(bucket, l[f.lindex].Value); lock (pipes) pipes.Add(p); m.tymed = TYMED.TYMED_ISTREAM; m.unionmember = Marshal.GetComInterfaceForObject(p, typeof(IStream));
  }
  List<KeyValuePair<string, Entry>> Ready() {
    Wait(() => list.IsCompleted, ((IAsyncResult)list).AsyncWaitHandle);
    try { var l = list.Result; if (l.Any(x => x.Key.Length > 259)) throw new Exception("Có file nằm quá sâu nên không kéo ra được. Hãy dùng nút Tải về."); return l; }
    catch (Exception e) { Problem = (e.InnerException ?? e).Message; throw new COMException(Problem, unchecked((int)0x80004005)); }
  }
  static byte[] Describe(List<KeyValuePair<string, Entry>> l) {
    const int Row = 592; var b = new byte[4 + Row * l.Count]; BitConverter.GetBytes(l.Count).CopyTo(b, 0);
    for (int i = 0; i < l.Count; i++) {
      int o = 4 + i * Row; var e = l[i].Value; bool time = e.At.Year > 1980; Action<int, uint> put = (at, v) => BitConverter.GetBytes(v).CopyTo(b, o + at);
      put(0, 4u | 0x4000u | (e.Folder ? 0u : 0x40u) | (time ? 0x20u : 0u)); put(36, e.Folder ? 0x10u : 0x80u); if (time) BitConverter.GetBytes(e.At.ToFileTimeUtc()).CopyTo(b, o + 56); put(64, (uint)(e.Size >> 32)); put(68, (uint)e.Size); Encoding.Unicode.GetBytes(l[i].Key).CopyTo(b, o + 72);
    }
    return b;
  }
  public IEnumFORMATETC EnumFormatEtc(DATADIR d) { if (d != DATADIR.DATADIR_GET) throw new NotImplementedException(); var f = new[] { F(Names, TYMED.TYMED_HGLOBAL), F(Body, TYMED.TYMED_ISTREAM), F(Prefer, TYMED.TYMED_HGLOBAL), F(Zone, TYMED.TYMED_HGLOBAL) }; IEnumFORMATETC e; Marshal.ThrowExceptionForHR(SHCreateStdEnumFmtEtc((uint)f.Length, f, out e)); return e; }
  public void GetDataHere(ref FORMATETC f, ref STGMEDIUM m) { throw new NotImplementedException(); }
  public int GetCanonicalFormatEtc(ref FORMATETC i, out FORMATETC o) { o = i; return 0x40130; }
  public void SetData(ref FORMATETC f, ref STGMEDIUM m, bool release) { throw new NotImplementedException(); }
  public int DAdvise(ref FORMATETC f, ADVF a, IAdviseSink s, out int c) { c = 0; return unchecked((int)0x80040003); }
  public void DUnadvise(int c) { throw new COMException("", unchecked((int)0x80040003)); }
  public int EnumDAdvise(out IEnumSTATDATA e) { e = null; return unchecked((int)0x80040003); }
  public void SetAsyncMode(bool on) { } public void GetAsyncMode(out bool on) { on = true; } public void StartOperation(IntPtr c) { busy = true; } public void InOperation(out bool on) { on = busy; } public void EndOperation(int hr, IntPtr c, uint e) { busy = false; Close(); }

  /** Dòng dữ liệu của một file: luồng nền tải trước tối đa 4 MB, Explorer lấy dần. */
  class Pipe : IStream {
    readonly Entry e; readonly BlockingCollection<byte[]> q = new BlockingCollection<byte[]>(32); readonly AutoResetEvent bell = new AutoResetEvent(false); readonly string bucket; byte[] cur; int at; long pos; bool started; volatile bool dead, done; volatile string bad; HttpWebRequest live;
    public Pipe(string bucket, Entry e) { this.bucket = bucket; this.e = e; }
    ~Pipe() { dead = true; }
    public void Close() { dead = true; var l = live; if (l != null) try { l.Abort(); } catch { } bell.Set(); }
    void Pull() {
      try { Jobs.Fetch(bucket, e.Key, () => dead, x => live = x, n => { throw new ApiError("File trong kho vừa bị thay đổi.", 409); }, (b, n) => { var c = new byte[n]; Buffer.BlockCopy(b, 0, c, 0, n); while (!q.TryAdd(c, 200)) if (dead) throw new Stopped(); bell.Set(); }, n => { if (n != e.Size) throw new ApiError("File trong kho vừa bị thay đổi.", 409); }); }
      catch (Exception x) { bad = x.Message; } finally { done = true; bell.Set(); }
    }
    byte[] Next() {
      if (cur != null && at < cur.Length) return cur; if (pos >= e.Size) return null; if (!started) { started = true; new Thread(Pull) { IsBackground = true }.Start(); }
      byte[] c = null; Wait(() => { bool end = done; return q.TryTake(out c) || end || dead; }, bell); if (c == null) throw new COMException(bad ?? "Đã dừng.", unchecked((int)0x80004005)); cur = c; at = 0; return cur;
    }
    public void Read(byte[] pv, int cb, IntPtr got) { int n = 0; while (n < cb) { var c = Next(); if (c == null) break; int k = Math.Min(cb - n, c.Length - at); Buffer.BlockCopy(c, at, pv, n, k); at += k; n += k; pos += k; } if (got != IntPtr.Zero) Marshal.WriteInt32(got, n); }
    public void Seek(long d, int from, IntPtr to) { long t = from == 0 ? d : from == 1 ? pos + d : e.Size + d; if (t != pos) throw new COMException("", unchecked((int)0x80030001)); if (to != IntPtr.Zero) Marshal.WriteInt64(to, pos); }
    public void CopyTo(IStream s, long cb, IntPtr r, IntPtr w) { long n = 0; while (n < cb) { var c = Next(); if (c == null) break; int k = (int)Math.Min(cb - n, c.Length - at); var x = new byte[k]; Buffer.BlockCopy(c, at, x, 0, k); s.Write(x, k, IntPtr.Zero); at += k; n += k; pos += k; } if (r != IntPtr.Zero) Marshal.WriteInt64(r, n); if (w != IntPtr.Zero) Marshal.WriteInt64(w, n); }
    public void Stat(out System.Runtime.InteropServices.ComTypes.STATSTG s, int f) { s = new System.Runtime.InteropServices.ComTypes.STATSTG { type = 2, cbSize = e.Size, pwcsName = (f & 1) != 0 ? null : Store.Safe(Store.Last(e.Key)) }; }
    public void Write(byte[] b, int n, IntPtr w) { throw new COMException("", unchecked((int)0x80030005)); }
    public void Clone(out IStream s) { throw new NotImplementedException(); } public void Commit(int f) { } public void Revert() { } public void SetSize(long n) { throw new NotImplementedException(); } public void LockRegion(long o, long n, int t) { throw new NotImplementedException(); } public void UnlockRegion(long o, long n, int t) { throw new NotImplementedException(); }
  }
}
}
