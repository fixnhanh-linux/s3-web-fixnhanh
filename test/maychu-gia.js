import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before } from 'node:test';
import { until } from './helpers.js';

/* App Windows trông máy chủ: chạy app thật với một wsl.exe giả. Mọi lệnh của app chạy bằng bash và lệnh fixnhanh thật
   trong một container Ubuntu; chỉ docker và curl ở trong đó là giả. Không đụng tới WSL hay trang của máy này. */
export const opt = { skip: process.platform !== 'win32' };
export const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fn-maychu-'))), exe = path.join(base, 'thu.exe'), wsl = path.join(base, 'wsl-gia.exe'), run = path.join(base, 'app'), box = `fn-maychu-${process.pid}`, reg = `Software\\FixNhanhThu${process.pid}`;
export const rg = (...a) => execFileSync('reg', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }), val = (k, n) => { try { return rg('query', `HKCU\\${reg}\\${k}`, '/v', n).trim().split(/\s{4}/).at(-1).trim(); } catch { return null; } };
export const RUN = 'Software\\Microsoft\\Windows\\CurrentVersion\\Run', OK = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run', SVC = 'May\\SYSTEM\\CurrentControlSet\\Services', LXSS = 'Nguoi\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss\\{thu}';
export const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
export const sh = (s) => docker('exec', box, 'bash', '-c', s);
export const read = (f) => { try { return fs.readFileSync(path.join(run, f), 'utf8').replace(/^\ufeff/, ''); } catch { return ''; } };
export let app;
export const start = () => (app = spawn(exe, [run, wsl, reg, `http://127.0.0.1:${gh.address().port}/moi`], { stdio: 'ignore' }));
export async function say(line) {
  const o = path.join(run, 'tra-loi.txt'); fs.rmSync(o, { force: true }); fs.writeFileSync(path.join(run, 'lenh.tmp'), line); fs.renameSync(path.join(run, 'lenh.tmp'), path.join(run, 'lenh.txt'));
  const r = await until(() => { if (app.exitCode !== null) throw new Error('App đã tắt'); return fs.existsSync(o) && (read('tra-loi.txt') || ' '); }, 20000); if (r.startsWith('LOI')) throw new Error(r); return r;
}
export const look = async () => { const [state, head, foot, hold, more = ''] = (await say('xem')).split('\n'); const [auto, net, mem, parts] = more.split('|'); return { busy: state === 'ban', head, foot, hold: hold === 'giu=True', auto, net, mem: Number(mem), parts }; };
export const see = (ok, ms = 30000) => until(async () => { const s = await look(); return !s.busy && ok(s) && s; }, ms).catch(async (e) => { throw new Error(`${e.message}\n${JSON.stringify(await look())}\n${read('tin.txt')}`); });
export const poll = async () => { await say('nhin'); await new Promise((r) => setTimeout(r, 1500)); };

/** Máy giả: ổ Windows, một RAID phần cứng, hai ổ trống, một ổ USB. */
export const disks = (over = {}) => { const d = (Id, Name, Bus, Size, Free, more) => ({ Id, Name, Media: 'HDD', Bus, Size, Free, Health: 'Healthy', Uid: `U${Id}`, ...more }), c = base[0].toUpperCase();
  fs.writeFileSync(path.join(run, 'o-dia.json'), JSON.stringify({ Disks: [d('0', 'Ổ Windows', 'NVMe', 512e9, false, { Media: 'SSD' }), d('1', 'LSI MegaRAID', 'RAID', 4e12, false), d('2', 'WD Red A', 'SATA', 2e12, true), d('3', 'WD Red B', 'SATA', 2e12, true, over.d3), d('4', 'USB cầm tay', 'USB', 64e9, false)],
    Vols: [{ Letter: c, Disk: '0', Label: '', Fs: 'NTFS', Size: 512e9, Left: 90e9, Fixed: true }, { Letter: 'R', Disk: '1', Label: 'RAID DISK', Fs: 'NTFS', Size: 4e12, Left: 3.5e12, Fixed: true }, { Letter: 'U', Disk: '4', Label: 'USB', Fs: 'exFAT', Size: 64e9, Left: 60e9, Fixed: false }], Raids: [], ...over.all })); };

/** GitHub giả: kho riêng tư cần mã; file nằm ở máy khác (localhost thay cho 127.0.0.1) và không được nhận mã. */
export const KEY = `github_pat_${'A'.repeat(30)}`, hub = { files: {}, tag: 'may-chu-1.0', notes: '', leak: false, bad: false };
const gh = http.createServer((q, r) => {
  if (q.url.startsWith('/__')) { q.resume(); return q.on('end', () => r.end(q.url.startsWith('/__down') ? Buffer.alloc(3e6) : '')); }
  const port = gh.address().port, name = q.url.split('/').pop(), key = q.headers.authorization; if (q.url.startsWith('/tai/')) { hub.leak ||= Boolean(key); return r.end(hub.bad ? 'bị sửa' : hub.files[name]); }
  if (key !== `Bearer ${KEY}`) { r.writeHead(key ? 401 : 404); return r.end('{}'); } if (q.url.startsWith('/asset/')) { r.writeHead(302, { location: `http://localhost:${port}/tai/${name}` }); return r.end(); }
  r.end(JSON.stringify({ tag_name: hub.tag, body: hub.notes, assets: Object.entries(hub.files).map(([n, t]) => ({ name: n, url: `http://127.0.0.1:${port}/asset/${n}`, digest: `sha256:${createHash('sha256').update(t).digest('hex')}` })) }));
});

before(async () => {
  if (opt.skip) return; fs.mkdirSync(path.join(run, 'Tải về'), { recursive: true }); fs.mkdirSync(path.join(run, "Sao lưu 'nhà'"));
  execFileSync(process.execPath, ['desktop/windows/build.mjs', '--test', exe, 'maychu'], { stdio: 'ignore' });
  fs.writeFileSync(path.join(base, 'w.cs'), `using System;using System.IO;using System.Diagnostics;class W{static int Main(string[] a){var d=AppDomain.CurrentDomain.BaseDirectory;var s=string.Join(" ",a);var live=d+"dang-chay";if(s=="--shutdown"){File.Delete(live);File.AppendAllText(d+"tat-wsl","x");return 0;}
if(a.Length==2&&a[0]=="--terminate"){File.Delete(live);File.AppendAllText(d+"lenh-wsl",s+"\\n");return 0;}
if(a.Length==4&&a[0]=="--manage"&&a[2]=="--move"){File.AppendAllText(d+"lenh-wsl",s+"\\n");if(File.Exists(d+"chuyen-hong")){Console.Error.WriteLine("Khong du cho.");return 1;}Microsoft.Win32.Registry.SetValue(@"HKEY_CURRENT_USER\\${reg}\\${LXSS}","BasePath",@"\\\\?\\"+a[3]);return 0;}
if(s=="-l -q"||s=="-l --running -q"){if(File.Exists(d+"khong-co")){Console.WriteLine("Windows Subsystem for Linux has no installed distributions.");return 1;}if(s=="-l -q"||File.Exists(live))Console.Write("docker-desktop\\r\\nUbuntu-24.04\\r\\n");return 0;}
try{File.WriteAllText(live,"");}catch(IOException){}if(s.EndsWith("--exec cat")){File.WriteAllText(d+"giu","");Console.In.ReadToEnd();File.Delete(d+"giu");return 0;}
var p=Process.Start(new ProcessStartInfo("docker","exec -i ${box} bash -s"){UseShellExecute=false});p.WaitForExit();return p.ExitCode;}}`);
  execFileSync(path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), ['/nologo', `/out:${wsl}`, path.join(base, 'w.cs')]);
  const drive = `/mnt/${base[0].toLowerCase()}${base.slice(2).replaceAll('\\', '/')}`;
  docker('run', '-d', '--rm', '--name', box, '--network', 'none', '-v', `${base}:${drive}`, 'ubuntu:24.04', 'sleep', '1800');
  const cli = fs.readFileSync('deploy/linux/install.sh', 'utf8').replaceAll('\r\n', '\n').split("<<'CLI'\n")[1].split('\nCLI\n')[0].replace('@DIR@', '/opt/fixnhanh-s3');
  const files = { '/usr/local/bin/fixnhanh': cli, '/opt/fixnhanh-s3/.env': 'APP_URL=http://localhost:8088\nPORT=8088\nCOMPOSE_PROFILES=scan\n',
    '/usr/local/bin/docker': `#!/bin/bash
echo "$*" >>/viec
k=running; [ -e /khac-tat ] && k=exited; n=running; [ -e /noi-tat ] && n=exited
case "$*" in "ps -a --format"*) echo 'C|s3-fixnhanh-app-1|running|Up 2 hours (healthy)|127.0.0.1:8088->8088/tcp'; echo "C|web-khac|$k|Up 3 days|0.0.0.0:8080->80/tcp, [::]:8080->80/tcp"; exit 0 ;; "stop web-khac") touch /khac-tat; exit 0 ;; "start web-khac") rm -f /khac-tat; exit 0 ;; "compose stop tunnel") touch /noi-tat; exit 0 ;; *"up -d proxy tunnel"|"compose restart proxy tunnel") rm -f /noi-tat; exit 0 ;; "compose ps -aq tunnel") echo cf; exit 0 ;; "inspect -f"*" cf") echo "$n|172.18.0.9 |2026-12-26T01:00:00Z"; exit 0 ;; "logs --tail 400 cf") echo "INF Registered tunnel connection connIndex=0 location=sin01"; exit 0 ;; *"cloudflared --version") echo "cloudflared version 2026.12.2 (built)"; exit 0 ;; run*validate*) exit 0 ;; esac
case "$*" in "ps -q --filter"*service=chep*) [ -e /chep-chay ] && echo chepid; exit 0 ;; "stop -t 5 chepid") rm -f /chep-chay; exit 0 ;; esac
if [ "$1" = ps ]; then [ -e /opt/nhip/package.json ] && echo abc; exit 0; fi
if [ "$1" = inspect ]; then echo /opt/nhip; exit 0; fi
if [ "$PWD" = /opt/nhip ]; then case "$*" in
  "compose ps"*) [ -e /nhip ] && echo running || echo exited ;; "compose stop"*) rm -f /nhip ;; "compose up"*|"compose restart"*) touch /nhip ;;
  *"scripts/backup.js"*) echo 'Đã sao lưu: /app/data/backups/app-tay-1.db' ;; "compose cp"*) echo 'SQLite format 3' >"\${!#}" ;; "compose logs"*) echo 'nhật ký nhịp' ;;
  *NOI-XONG*) cat >/noi; echo NOI-XONG ;; *"SELECT COUNT"*) printf 'users=12\nvps=5\nerror=1\ntopups=2\ntickets=0\n'; [ ! -e /noi ] || echo 's3=https://s3.thu' ;; esac; exit 0; fi
case "$*" in
  "compose ps"*) s=exited; [ -e /bat ] && s=running; echo "app|$s|"; echo "minio|$s|healthy"; echo "clamav|$s|starting"; [ ! -e /noi ] || echo "tunnel|$n|" ;;
  "compose stop"*) rm -f /bat ;;
  "compose up"*|"compose start"*|"compose restart"*) [ -e /hong ] && { echo 'khong bat duoc'; exit 1; }; touch /bat ;;
  "compose logs"*) echo "2026-12-26 nhật ký của \${!#}" ;;
  "compose exec -T app"*) shift 4; mkdir -p /web/data; cd /web && exec "$@" ;;
  "compose run"*" chep node server/chep-ra.js "*) d="\${7%:/ra}"; [ -e /chep-hong ] && { echo 'xong 0 0 0 0'; echo 'hong Ổ đích sắp đầy, còn 9.1 GB. Đã dừng chép.'; exit 1; }
    if [ -e /chep-lau ]; then touch /chep-chay; while [ -e /chep-chay ]; do sleep 0.2; done; echo dung; exit 0; fi
    mkdir -p "$d/Gui-file/2026-12-31"; echo thu >"$d/Gui-file/2026-12-31/ảnh chụp.png"; echo x >"$d/.fixnhanh"; echo 'dang 5 10 Gui-file/2026-12-31/ảnh chụp.png'; echo 'moi Gui-file/2026-12-31/ảnh chụp.png'
    echo 'gan 1766700000000 2048 Gui-file/2026-12-31/ảnh chụp.png'; echo 'xong 1 2048 0 1' ;;
  "stats"*) printf '%s\\n' 's3-fixnhanh-app-1|1.25%|80.5MiB / 7.6GiB|10MB / 20MB|1MB / 2MB' 's3-fixnhanh-minio-1|0.50%|210MiB / 7.6GiB|1GB / 2GB|3GB / 4GB' ;;
  "image prune -f") echo 'Total reclaimed space: 1.2GB' ;;
  "builder prune -f") printf 'Total:\\t0B\\n' ;;
  "volume inspect"*) d=/var/lib/docker/volumes/\${!#}/_data; mkdir -p $d; echo $d ;;
esac`,
    '/usr/local/bin/node': `#!/bin/bash
shift; echo "$*" >>/tro-ly
case "$1" in
  khach) echo '{"ok":true,"users":[{"id":1,"email":"chu@test.local","name":"Chủ","role":"admin","status":"active","plan":"Free","used":0,"quota":5368709120,"files":0,"login":1766700000000},{"id":2,"email":"moi@test.local","name":"Người mới","role":"user","status":"pending","plan":"Free","used":0,"quota":5368709120,"files":0,"login":null},{"id":3,"email":"day@test.local","name":"Đầy","role":"user","status":"active","plan":"Plus","used":26843545600,"quota":26843545600,"files":1234,"login":1766700000000}],"total":3,"bytes":26843545600,"files":1234,"pending":1,"requests":0,"reports":2}' ;;
  trangthai) echo '{"ok":true,"email":"moi@test.local"}' ;;
  matkhau) cat >/mat-khau; echo '{"ok":true,"email":"chu@test.local"}' ;;
  bao) cat >>/bao; echo '{"ok":true}' ;;
  qr) printf '{"ok":true,"size":21,"bits":"%s"}\\n' "$(printf '1%.0s' $(seq 441))" ;;
  chongpha) d='"blocks":[],'; [ -e /chan ] && d='"blocks":[{"ip":"203.0.113.9","until":0,"why":"Quản trị viên chặn","auto":0,"times":1,"at":1}],'; printf '{"ok":true,"live":{"at":%s000,"rate":{"web":1500,"s3":20},"ips":3,"attack":null,"tight":false,"top":[{"ip":"203.0.113.9","cc":"VN","rate":900,"bad":12,"s3":0,"total":2000,"bytes":1,"path":"GET /api/config","ua":"curl","last":1,"local":false,"mine":false,"blocked":false},{"ip":"192.168.1.5","cc":"","rate":3,"bad":0,"s3":0,"total":9,"bytes":1,"path":"GET /","ua":"","last":1,"local":true,"mine":false,"blocked":false}]},"mode":"block","tight":0,%s"attacks":[],"events":[{"at":1766700000000,"kind":"chan","ip":"198.51.100.7","text":"160 lượt bị từ chối trong một phút, chặn 15 phút"}]}\n' "$(date +%s)" "$d" ;;
  chan) touch /chan; echo '{"ok":true,"ip":"x"}' ;;
  bochan) rm -f /chan; echo '{"ok":true,"ip":"x"}' ;;
  thumail) cat >/thu; grep -q sai-mk /thu && echo '{"ok":false,"error":"Sai tài khoản hoặc mật khẩu email."}' || echo '{"ok":true}' ;;
  siet|chedo) echo '{"ok":true}' ;;
  kham) echo '{"ok":true,"db":true,"now":1,"mail":false,"admins":1,"no2fa":1}' ;;
esac`,
    '/opt/fixnhanh-s3/server/version.json': '{ "version": "1.0" }\n',
    '/usr/local/bin/curl': `#!/bin/bash\ncase "$*" in *:20241/*) echo '{"status":200,"readyConnections":4}'; exit 0 ;; *:3010/*) f=/nhip ;; *) f=/bat ;; esac; [ -e $f ] && echo '{"ok":true}' || exit 7`,
    '/usr/local/bin/systemctl': `#!/bin/bash\ncase "$*" in "is-active -q"*) [ -e /lich ] ;; "restart fixnhanh-backup.timer") touch /lich ;; "disable --now"*) rm -f /lich ;; esac` };
  for (const [f, t] of Object.entries(files)) execFileSync('docker', ['exec', '-i', box, 'bash', '-c', `mkdir -p "$(dirname ${f})" && cat >${f} && chmod 755 ${f}`], { input: t });
  sh('touch /bat');
  // Registry giả nằm gọn trong một khoá riêng, xoá khi xong; không đụng tới dịch vụ hay app tự chạy thật.
  for (const [k, n, t, d] of [[`Nguoi\\${RUN}`, 'Ứng dụng chat', 'REG_SZ', '"C:\\Chat\\chat.exe" --an'], [`May\\${RUN}`, 'AnyDesk', 'REG_SZ', 'C:\\AnyDesk\\AnyDesk.exe'], [`${SVC}\\DiagTrack`, 'Start', 'REG_DWORD', '2'], [`${SVC}\\XblGameSave`, 'Start', 'REG_DWORD', '3'], [`${SVC}\\MapsBroker`, 'Start', 'REG_DWORD', '4'], [LXSS, 'DistributionName', 'REG_SZ', 'Ubuntu-24.04'], [LXSS, 'BasePath', 'REG_SZ', path.join(run, 'wsl-cu')]]) rg('add', `HKCU\\${reg}\\${k}`, '/v', n, '/t', t, '/d', d, '/f');
  const tam = path.join(run, 'Rác tạm của máy'); fs.mkdirSync(path.join(tam, 'cu', 'sau'), { recursive: true }); fs.mkdirSync(path.join(base, 'quan-trong'));
  for (const f of [path.join(tam, 'cu.tmp'), path.join(tam, 'cu', 'sau', 'b.log'), path.join(base, 'quan-trong', 'giu.txt')]) fs.writeFileSync(f, 'x'.repeat(3e6)); fs.writeFileSync(path.join(tam, 'moi.tmp'), 'x'); fs.symlinkSync(path.join(base, 'quan-trong'), path.join(tam, 'loi-tat'), 'junction');
  execFileSync('powershell', ['-NoProfile', '-Command', `Get-ChildItem -LiteralPath '${tam}','${path.join(base, 'quan-trong')}' -Recurse | Where-Object { $_.Name -notin 'moi.tmp','loi-tat' } | ForEach-Object { $_.CreationTime = $_.LastWriteTime = (Get-Date).AddDays(-9) }`]);
  fs.mkdirSync(path.join(run, 'wsl-cu')); fs.writeFileSync(path.join(run, 'wsl-cu', 'ext4.vhdx'), 'x'.repeat(5e6)); disks();
  fs.writeFileSync(path.join(run, 'wslconfig'), '# của tôi\r\n[wsl2]\r\nprocessors=4\r\nmemory=2GB\r\n[experimental]\r\nsparseVhd=true\r\n');
  await new Promise((r) => gh.listen(0, r)); start();
});
after(() => { app?.kill(); gh.close(); try { docker('rm', '-f', box); } catch { /* chưa kịp tạo */ } try { rg('delete', `HKCU\\${reg}`, '/f'); } catch { /* chưa kịp tạo */ } fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

