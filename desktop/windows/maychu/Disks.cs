using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

namespace FixNhanh {
class PDisk { public string Id = "", Name = "", Media = "", Bus = "", Health = "", Uid = "", Raid = ""; public long Size; public bool Free; public List<string> Letters = new List<string>(); public bool Bad { get { return Health != "" && Health != "Healthy"; } } }
class Vol { public string Letter = "", Label = "", Fs = "", Disk = ""; public long Size, Left; public bool Fixed; }
class Raid { public string Name = "", Level = "", Health = "", Op = ""; public long Size; public string Disk = ""; public List<string> Uids = new List<string>(), Letters = new List<string>(); public bool Bad { get { return Health != "Healthy"; } } }
class DiskMap { public List<PDisk> Disks = new List<PDisk>(); public List<Vol> Vols = new List<Vol>(); public List<Raid> Raids = new List<Raid>(); public string Error; }
/** Ổ đĩa và RAID mềm (Storage Spaces có sẵn trong Windows). Chỉ dùng ổ hoàn toàn trống; app không bao giờ xoá phân vùng của ai. */
static class Disks {
  // Các đoạn PowerShell không có dấu nháy kép; tham số đi qua biến môi trường nên tên ổ lạ không biến thành lệnh.
  // Ổ rẻ tiền có khi không có số seri nên hai ổ trùng mã: ghép thêm số thứ tự ổ.
  const string Blank = "function Ma($d){ [string]$d.DeviceId+'#'+[string]$d.UniqueId }; function Trong($d){ if(-not $d.CanPool){return $false}; $k=Get-Disk | Where-Object { [string]$_.Number -eq [string]$d.DeviceId }; if(-not $k){return $true}; if($k.IsBoot -or $k.IsSystem){return $false}; @(Get-Partition -DiskNumber $k.Number -ErrorAction SilentlyContinue | Where-Object { [string]$_.Type -ne 'Reserved' }).Count -eq 0 };";
  const string List = "[Console]::OutputEncoding=New-Object Text.UTF8Encoding $false; $ErrorActionPreference='SilentlyContinue';" + Blank +
    "$o=@{Disks=@();Vols=@();Raids=@()}; foreach($d in Get-PhysicalDisk){ $o.Disks+=@{Id=[string]$d.DeviceId;Name=[string]$d.FriendlyName;Media=[string]$d.MediaType;Bus=[string]$d.BusType;Size=[long]$d.Size;Health=[string]$d.HealthStatus;Uid=(Ma $d);Free=[bool](Trong $d)} };" +
    "foreach($p in Get-Partition | Where-Object { [string]$_.DriveLetter -match '[A-Z]' }){ $v=Get-Volume -DriveLetter $p.DriveLetter; $o.Vols+=@{Letter=[string]$p.DriveLetter;Disk=[string]$p.DiskNumber;Label=[string]$v.FileSystemLabel;Fs=[string]$v.FileSystem;Size=[long]$v.Size;Left=[long]$v.SizeRemaining;Fixed=([string]$v.DriveType -eq 'Fixed')} };" +
    "foreach($r in Get-VirtualDisk){ $o.Raids+=@{Name=[string]$r.FriendlyName;Level=[string]$r.ResiliencySettingName;Size=[long]$r.Size;Health=[string]$r.HealthStatus;Op=[string]$r.OperationalStatus;Disk=[string]($r | Get-Disk).Number;Uids=@($r | Get-PhysicalDisk | ForEach-Object { Ma $_ })} }; ConvertTo-Json $o -Depth 5 -Compress";
  const string Create = "$ErrorActionPreference='Stop';" + Blank + "$ids=@($env:FN_IDS -split '\\|'); $lv=$env:FN_LEVEL; $n=$env:FN_NAME;" +
    "$d=@(Get-PhysicalDisk | Where-Object { $ids -contains (Ma $_) }); if($d.Count -ne $ids.Count -or @($d | Where-Object { -not (Trong $_) }).Count){ exit 11 };" +
    "try{ $s=Get-StorageSubSystem | Where-Object { [string]$_.FriendlyName -like 'Windows Storage*' } | Select-Object -First 1; $p=New-StoragePool -FriendlyName $n -StorageSubSystemUniqueId $s.UniqueId -PhysicalDisks $d }catch{ exit 12 };" +
    "try{ $v=New-VirtualDisk -StoragePoolUniqueId $p.UniqueId -FriendlyName $n -ResiliencySettingName $lv -ProvisioningType Fixed -UseMaximumSize }catch{ try{ Remove-StoragePool -UniqueId $p.UniqueId -Confirm:$false }catch{}; exit 13 };" +
    "try{ $k=$v | Get-Disk; Set-Disk -Number $k.Number -IsOffline $false; Set-Disk -Number $k.Number -IsReadOnly $false; Initialize-Disk -Number $k.Number -PartitionStyle GPT; $q=New-Partition -DiskNumber $k.Number -UseMaximumSize -AssignDriveLetter; [void](Format-Volume -Partition $q -FileSystem NTFS -NewFileSystemLabel $n -Confirm:$false) }catch{ exit 14 }; exit 0";
  public static Func<string, Dictionary<string, string>, KeyValuePair<int, string>> Shell = Run; // bài kiểm tra thay bằng ổ giả
  static KeyValuePair<int, string> Run(string script, Dictionary<string, string> env) {
    var i = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"), "-NoProfile -NonInteractive -Command \"" + script + "\"") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, StandardOutputEncoding = Encoding.UTF8 }; i.EnvironmentVariables.Remove("PSModulePath"); foreach (var x in env) i.EnvironmentVariables[x.Key] = x.Value;
    using (var p = Process.Start(i)) { var t = p.StandardOutput.ReadToEnd(); p.WaitForExit(); return new KeyValuePair<int, string>(p.ExitCode, t); }
  }
  public static DiskMap Look() {
    DiskMap m = null; try { m = new JavaScriptSerializer { MaxJsonLength = 5000000 }.Deserialize<DiskMap>(Shell(List, new Dictionary<string, string>()).Value.Trim()); } catch (Exception e) { return new DiskMap { Error = e.Message }; } if (m == null) return new DiskMap { Error = "Windows không trả lời danh sách ổ." };
    foreach (var r in m.Raids) { r.Letters = m.Vols.Where(v => v.Disk == r.Disk && r.Disk != "").Select(v => v.Letter).ToList(); foreach (var d in m.Disks.Where(d => r.Uids.Contains(d.Uid))) d.Raid = r.Name; } foreach (var d in m.Disks) d.Letters = m.Vols.Where(v => v.Disk == d.Id && v.Disk != "").Select(v => v.Letter).ToList(); m.Disks = m.Disks.OrderBy(d => d.Id.PadLeft(4)).ToList(); return m;
  }
  /** Kiểu RAID: mã của Windows, số ổ ít nhất, tên, giải thích. */
  public static readonly string[][] Levels = { new[] { "Mirror", "2", "RAID 1 (soi gương)", "Mỗi file nằm trên 2 ổ. Hỏng 1 ổ vẫn không mất dữ liệu. Dùng được nửa dung lượng. Nên chọn. Từ 4 ổ thì nhanh hơn, như RAID 10." }, new[] { "Parity", "3", "RAID 5 (chẵn lẻ)", "Cần từ 3 ổ. Hỏng 1 ổ vẫn không mất dữ liệu, mất chỗ của 1 ổ. Ghi chậm." }, new[] { "Simple", "2", "RAID 0 (ghép ổ)", "Nhanh và dùng hết dung lượng, nhưng hỏng MỘT ổ là MẤT HẾT. Không nên dùng cho kho của khách." } };
  public static string LevelName(string id) { var l = Levels.FirstOrDefault(x => x[0] == id); return l == null ? id : l[2]; }
  /** Dung lượng dùng được, ước tính theo ổ nhỏ nhất. */
  public static long Usable(string level, List<long> sizes) { if (sizes.Count == 0) return 0; long min = sizes.Min(); int n = sizes.Count; return level == "Mirror" ? Math.Min(sizes.Sum() / 2, sizes.Sum() - sizes.Max()) : level == "Parity" ? min * (n - 1) : min * n; }
  public static int Make(string level, string name, string[] uids) { return Shell(Create, new Dictionary<string, string> { { "FN_LEVEL", level }, { "FN_NAME", name }, { "FN_IDS", string.Join("|", uids) } }).Key; }
  public static bool NameOk(string n) { return n.Length > 0 && n.Length <= 24 && n.All(c => char.IsLetterOrDigit(c) || c == ' ' || c == '-' || c == '_') && n.Trim() == n; }
  public static bool Valid(string level, string name, string[] uids) { var l = Levels.FirstOrDefault(x => x[0] == level); return l != null && NameOk(name) && uids.Length >= int.Parse(l[1]) && uids.Length <= 32 && uids.Distinct().Count() == uids.Length && uids.All(u => u.Length > 0 && !u.Contains("|")); }
  public static string Why(int c) { return c == 1223 ? "Bạn chưa đồng ý cấp quyền quản trị, nên chưa đổi gì." : c == 11 ? "Có ổ không còn trống hoặc đã rút ra. Chưa đổi gì." : c == 12 ? "Windows không gom được các ổ này. Chưa có RAID nào được tạo." : c == 13 ? "Windows không tạo được kiểu RAID này với các ổ đã chọn. Đã trả các ổ về như cũ." : c == 14 ? "Đã tạo RAID nhưng chưa định dạng được. Mở Quản lý đĩa của Windows để tạo phân vùng." : "Chưa tạo được RAID (mã " + c + ")."; }
  public static string Size(long b) { double g = b / 1e9; return g >= 1000 ? (g / 1000).ToString("0.##") + " TB" : g >= 1 ? g.ToString("0") + " GB" : (b / 1e6).ToString("0") + " MB"; }

  /* ---- Chỗ chứa của Linux trong WSL, tức là toàn bộ trang và file của khách ---- */
  const string Lxss = @"Software\Microsoft\Windows\CurrentVersion\Lxss";
  public static string Home(string distro) { using (var k = Tune.Open(false, Lxss)) if (k != null) foreach (var n in k.GetSubKeyNames()) using (var s = k.OpenSubKey(n)) if (s != null && Convert.ToString(s.GetValue("DistributionName")) == distro) { var p = Convert.ToString(s.GetValue("BasePath")); return p.StartsWith(@"\\?\") ? p.Substring(4) : p; } return null; }
  public static long HomeSize(string dir) { try { return Directory.GetFiles(dir, "*.vhdx").Sum(f => new FileInfo(f).Length); } catch (Exception) { return 0; } }
}
}
