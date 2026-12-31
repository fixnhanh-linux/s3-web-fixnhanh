#!/usr/bin/env bash
# FixNhanh S3: tu cai tren Linux va dua ra Internet qua Cloudflare Tunnel.
# Khong can mo cong, NAT hay IP tinh. Chay lai file nay de cap nhat; du lieu va .env duoc giu nguyen.
#   sudo bash fixnhanh-install.sh [--domain web] [--s3-domain s3] [--email admin] [--no-tunnel] [--overwrite-dns] [--scan | --no-scan]
set -Eeuo pipefail
umask 022

DIR=${FIXNHANH_DIR:-/opt/fixnhanh-s3}
DOMAIN= S3_DOMAIN= EMAIL= TUNNEL=1 OVERWRITE=0 SCAN=
DEF_DOMAIN=cloud.fixcham.cloud DEF_S3=s3-cloud.fixcham.cloud
CF_IMAGE=${CLOUDFLARED_IMAGE:-cloudflare/cloudflared:2026.12.2}
SWAP=/swapfile-fixnhanh-tam

say() { printf '\n\033[1;34m>> %s\033[0m\n' "$*"; }
ok() { printf '\033[32m[OK] %s\033[0m\n' "$*"; }
warn() { printf '\033[33m! %s\033[0m\n' "$*" >&2; }
die() { printf '\033[31m[LOI] %s\033[0m\n' "$*" >&2; exit 1; }
trap 'die "Dung o dong $LINENO. Sua loi phia tren roi chay lai, phan da xong se duoc giu."' ERR

while [ $# -gt 0 ]; do
  case $1 in
    --domain) DOMAIN=${2:?}; shift 2 ;;
    --s3-domain) S3_DOMAIN=${2:?}; shift 2 ;;
    --email) EMAIL=${2:?}; shift 2 ;;
    --no-tunnel) TUNNEL=0; shift ;;
    --overwrite-dns) OVERWRITE=1; shift ;;
    --scan) SCAN=1; shift ;;
    --no-scan) SCAN=0; shift ;;
    -h|--help) sed -n '2,4p' "$0" | cut -c3-; exit 0 ;;
    *) die "Khong hieu tuy chon $1. Xem: bash $0 --help" ;;
  esac
done

[ "$(uname -s)" = Linux ] || die 'File nay chi chay tren Linux.'
[ -f "$0" ] || die 'Hay luu file ve may roi chay: sudo bash fixnhanh-install.sh'
if [ "$(id -u)" -ne 0 ]; then
  command -v sudo >/dev/null || die 'Can quyen root. Dang nhap root roi chay lai.'
  args=(); [ -n "$DOMAIN" ] && args+=(--domain "$DOMAIN"); [ -n "$S3_DOMAIN" ] && args+=(--s3-domain "$S3_DOMAIN"); [ -n "$EMAIL" ] && args+=(--email "$EMAIL")
  [ $TUNNEL = 1 ] || args+=(--no-tunnel); [ $OVERWRITE = 0 ] || args+=(--overwrite-dns)
  case $SCAN in 1) args+=(--scan) ;; 0) args+=(--no-scan) ;; esac
  exec sudo bash "$0" ${args[@]+"${args[@]}"}
fi

tty_ok() { { : </dev/tty; } 2>/dev/null; }
ask() { # ask "cau hoi" mac_dinh -> REPLY
  REPLY=$2
  if tty_ok; then printf '%s [%s]: ' "$1" "$2" >/dev/tty; local a=; read -r a </dev/tty || true; [ -z "$a" ] || REPLY=$a; fi
}
get() { [ -f "$DIR/.env" ] && sed -n "s/^$1=//p" "$DIR/.env" | tail -1 | tr -d '\r' || true; }
put() { # put KHOA GIA_TRI
  local t; t=$(mktemp "$DIR/.env.XXXXXX")
  K=$1 V=$2 awk 'BEGIN{k=ENVIRON["K"];v=ENVIRON["V"]} index($0,k"=")==1{if(!d)print k"="v;d=1;next} {print} END{if(!d)print k"="v}' "$DIR/.env" >"$t"
  chmod 600 "$t"; mv "$t" "$DIR/.env"
}
rnd() { head -c 256 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | cut -c1-"$1"; }
is_domain() { [[ $1 =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]]; }

# ---------- Hoi thong tin ----------
say 'Thong tin cai dat'
if [ $TUNNEL = 1 ]; then
  [ -n "$DOMAIN" ] || { d=$(get APP_DOMAIN); [ "$d" = kho.example.com ] && d=; ask 'Ten mien trang web' "${d:-$DEF_DOMAIN}"; DOMAIN=$REPLY; }
  if [ -z "$S3_DOMAIN" ]; then
    d=$(get S3_DOMAIN); [ "$d" = s3.example.com ] && d=
    # Chung chi mien phi cua Cloudflare chi phu mot cap, nen goi y s3-cloud.x.y chu khong phai s3.cloud.x.y.
    [ "$DOMAIN" = "$DEF_DOMAIN" ] && def=$DEF_S3 || def="s3-$DOMAIN"
    ask 'Ten mien S3 (chua file)' "${d:-$def}"; S3_DOMAIN=$REPLY
  fi
  DOMAIN=${DOMAIN,,}; S3_DOMAIN=${S3_DOMAIN,,}
  is_domain "$DOMAIN" || die "Ten mien khong hop le: $DOMAIN"
  is_domain "$S3_DOMAIN" || die "Ten mien khong hop le: $S3_DOMAIN"
  [ "$DOMAIN" != "$S3_DOMAIN" ] || die 'Hai ten mien phai khac nhau: file cua khach khong duoc chay chung voi trang dang nhap.'
fi
NEW=0; [ -f "$DIR/.env" ] || NEW=1
if [ $NEW = 1 ]; then
  [ -n "$EMAIL" ] || { ask 'Email quan tri vien' "admin@${DOMAIN:-example.com}"; EMAIL=$REPLY; }
  [[ $EMAIL =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || die "Email khong hop le: $EMAIL"
fi

# ---------- Docker ----------
say 'Kiem tra Docker'
. /etc/os-release
pkg() { if command -v apt-get >/dev/null; then apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@" >/dev/null; elif command -v dnf >/dev/null; then dnf install -y -q "$@"; elif command -v yum >/dev/null; then yum install -y -q "$@"; else die "Hay tu cai: $*"; fi; }
command -v curl >/dev/null || pkg curl ca-certificates
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  echo 'Chua co Docker, dang cai ban chinh thuc...'
  case "$ID" in
    almalinux|rocky|ol)
      dnf install -y -q dnf-plugins-core
      dnf config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo
      dnf install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin ;;
    *) t=$(mktemp); curl -fsSL https://get.docker.com -o "$t"; sh "$t" >/dev/null; rm -f "$t" ;;
  esac
fi
if ! docker info >/dev/null 2>&1; then
  systemctl enable --now docker 2>/dev/null || service docker start 2>/dev/null || true
  for _ in $(seq 30); do docker info >/dev/null 2>&1 && break; sleep 1; done
  docker info >/dev/null 2>&1 || die 'Docker da cai nhung chua chay. Xem: journalctl -u docker'
fi
ok "Docker $(docker version --format '{{.Server.Version}}')"

# ---------- Bung ma nguon ----------
say "Dat chuong trinh vao $DIR"
mkdir -p "$DIR"
rm -rf "$DIR/server" "$DIR/public"
sed '1,/^__GOI_CAI_DAT__$/d' "$0" | base64 -d | tar -xz --no-same-owner -C "$DIR"
chmod -R a+rX "$DIR/server" "$DIR/public" "$DIR/deploy"
cd "$DIR"
if [ $NEW = 1 ]; then
  (umask 077; cp .env.example .env)
  put MINIO_ROOT_PASSWORD "$(rnd 40)"; put ADMIN_PASSWORD "$(rnd 16)"; put ADMIN_EMAIL "$EMAIL"
fi
chmod 600 .env
if [ $TUNNEL = 1 ]; then
  put APP_DOMAIN "$DOMAIN"; put S3_DOMAIN "$S3_DOMAIN"; put APP_URL "https://$DOMAIN"; put S3_PUBLIC_URL "https://$S3_DOMAIN"; put TRUST_PROXY 1
  # Chi tunnel vao duoc; khong mo cong ra ngoai.
  put APP_BIND 127.0.0.1; put S3_BIND 127.0.0.1; put CLOUDFLARED_IMAGE "$CF_IMAGE"
fi
# Quet virus: theo --scan/--no-scan, roi theo lua chon lan truoc, con lai thi bat khi may du bo nho.
if [ -z "$SCAN" ]; then
  if [ $NEW = 0 ] && grep -q '^CLAMAV_HOST=' .env; then [ -n "$(get CLAMAV_HOST)" ] && SCAN=1 || SCAN=0
  else
    ram=$(awk '/^MemTotal/{print int($2/1024)}' /proc/meminfo)
    if [ "$ram" -ge 3400 ]; then SCAN=1; else SCAN=0; warn "May co $ram MB RAM nen chua bat quet virus (can tu 4 GB). File gui qua Gui file va Nhan file se KHONG duoc kiem tra. Van muon bat: chay lai voi --scan"; fi
  fi
fi
profiles() { # profiles [tunnel] -> ghi COMPOSE_PROFILES
  local p=$1; [ $SCAN = 0 ] || p=${p:+$p,}scan; put COMPOSE_PROFILES "$p"
}
if [ $SCAN = 1 ]; then
  put CLAMAV_HOST clamav
  # Anh Docker goc cua ClamAV khong co ban cho chip ARM.
  case "$(uname -m)" in aarch64|arm64) put CLAMAV_IMAGE clamav/clamav-debian:stable ;; esac
else put CLAMAV_HOST ''; fi
case ",$(get COMPOSE_PROFILES)," in *,tunnel,*) profiles tunnel ;; *) profiles '' ;; esac
ok 'Xong'

# ---------- Dung va chay ----------
clean_swap() { [ -f $SWAP ] && { swapoff $SWAP 2>/dev/null || true; rm -f $SWAP; }; true; }
trap clean_swap EXIT
if ! docker image inspect fixnhanh-minio:2025-10-15 >/dev/null 2>&1; then
  say 'Dung may chu luu tru MinIO tu ma nguon (lan dau, vai phut)'
  mem=$(awk '/^(MemTotal|SwapTotal)/{s+=$2} END{print int(s/1024)}' /proc/meminfo)
  free=$(df -Pm / | awk 'NR==2{print $4}')
  [ "$(df -Pm "$DIR" | awk 'NR==2{print $4}')" -gt 5000 ] || warn 'O dia con duoi 5 GB, co the khong du de dung.'
  if [ "$mem" -lt 2800 ] && [ "$free" -gt 8000 ]; then
    echo "May co $mem MB bo nho, them 3 GB swap tam va go khi xong."
    clean_swap; (umask 077; dd if=/dev/zero of=$SWAP bs=1M count=3072 status=none); mkswap $SWAP >/dev/null && swapon $SWAP || warn 'Khong bat duoc swap, van thu tiep.'
  fi
  docker compose build minio
fi
say 'Dung va chay trang web'
docker compose build app
docker compose up -d minio app
for _ in $(seq 60); do curl -fsS -m 5 "http://127.0.0.1:$(get PORT)/healthz" >/dev/null 2>&1 && break; sleep 2; done
curl -fsS -m 5 "http://127.0.0.1:$(get PORT)/healthz" >/dev/null || { docker compose logs --tail 30 app; die 'Trang web chua chay duoc. Xem nhat ky phia tren.'; }
clean_swap
ok 'Trang web va MinIO dang chay'
if [ $SCAN = 1 ]; then
  say 'Bat quet virus (ClamAV)'
  docker compose pull -q clamav || warn 'Chua tai duoc ban ClamAV moi, dung ban da co.'
  docker compose up -d clamav
  for _ in $(seq 90); do docker compose exec -T clamav clamdcheck.sh >/dev/null 2>&1 && break; sleep 2; done
  if docker compose exec -T clamav clamdcheck.sh >/dev/null 2>&1; then ok 'ClamAV san sang'; else warn 'ClamAV chua san sang. File gui len se cho toi khi quet duoc. Xem: fixnhanh logs clamav'; fi
else docker compose --profile scan rm -sf clamav >/dev/null 2>&1 || true; fi

# ---------- Cloudflare Tunnel ----------
CFD="$DIR/deploy/cloudflared"
cf() { docker run --rm -v "$CFD:/home/nonroot/.cloudflared:z" "$CF_IMAGE" "$@"; }
route() { # route TEN_MIEN
  local out force=()
  [ $OVERWRITE = 0 ] || force=(--overwrite-dns)
  if ! out=$(cf tunnel route dns ${force[@]+"${force[@]}"} "$ID_T" "$1" 2>&1); then
    if [[ $out == *'already exists'* ]]; then
      warn "$1 dang tro toi noi khac tren Cloudflare."
      ask "Chuyen $1 sang may chu nay? Noi cu se khong nhan khach qua ten nay nua (co/khong)" khong
      case ${REPLY,,} in co|$'c\xc3\xb3'|c|y|yes) ;; *) die "Giu nguyen $1. Chay lai voi ten khac: --domain hoac --s3-domain." ;; esac
      out=$(cf tunnel route dns --overwrite-dns "$ID_T" "$1" 2>&1) || { echo "$out"; die "Khong doi duoc DNS cua $1."; }
    else echo "$out"; die "Khong tao duoc DNS cho $1."; fi
  fi
  # Chon nham ten mien luc dang nhap thi Cloudflare tao ban ghi sai kieu a.b.c.tenmienkhac
  if [[ $out == *"$1."* ]]; then echo "$out"; die "Luc dang nhap ban da chon ten mien khac. Xoa $CFD/cert.pem, chay lai va chon dung ten mien cua $1."; fi
  ok "$1 da tro ve may chu nay"
}
if [ $TUNNEL = 1 ]; then
  say 'Noi voi Cloudflare'
  mkdir -p "$CFD"; chown -R 65532:65532 "$CFD"; chmod 700 "$CFD"
  cfg="$CFD/config.yml"
  if [ ! -s "$CFD/credentials.json" ] || ! grep -qx "  - hostname: $DOMAIN" "$cfg" 2>/dev/null || ! grep -qx "  - hostname: $S3_DOMAIN" "$cfg" 2>/dev/null; then
    if [ ! -s "$CFD/cert.pem" ]; then
      printf '\nMo duong dan sap hien ra bang trinh duyet tren may nao cung duoc,\ndang nhap Cloudflare roi chon ten mien \033[1m%s\033[0m va bam Authorize.\n\n' "$(echo "$DOMAIN" | awk -F. '{print $(NF-1)"."$NF}')"
      cf tunnel login
      [ -s "$CFD/cert.pem" ] || die 'Chua dang nhap duoc Cloudflare. Chay lai de thu lan nua.'
    fi
    [ -s "$CFD/credentials.json" ] || cf tunnel create --credentials-file /home/nonroot/.cloudflared/credentials.json "fixnhanh-s3-$(rnd 6)"
    ID_T=$(sed -n 's/.*"TunnelID" *: *"\([0-9a-f-]\{36\}\)".*/\1/p' "$CFD/credentials.json")
    [ -n "$ID_T" ] || die 'Khong doc duoc ma tunnel.'
    route "$DOMAIN"; route "$S3_DOMAIN"
    MORE=$(sed -n '/^  # vps-dau/,/^  # vps-cuoi/p;/^  # them-dau/,/^  # them-cuoi/p' "$cfg" 2>/dev/null) # ten mien them bang: fixnhanh vps domain, fixnhanh tunnel add
    cat >"$cfg" <<CFG
tunnel: $ID_T
credentials-file: /etc/cloudflared/credentials.json
ingress:
  - hostname: $DOMAIN
    service: http://app:8088
  - hostname: $S3_DOMAIN
    service: http://proxy:8080
${MORE:+$MORE
}  - service: http_status:404
CFG
    # Chung nhan dang nhap sua duoc DNS cua ca ten mien. Tunnel khong can no de chay nen xoa di.
    rm -f "$CFD/cert.pem"
    chown -R 65532:65532 "$CFD"
  fi
  profiles tunnel
  docker compose up -d
  docker compose restart proxy tunnel >/dev/null 2>&1
  echo "Dang cho https://$DOMAIN ..."
  LIVE=0
  for _ in $(seq "${FIXNHANH_WAIT:-45}"); do [[ $(curl -fsS -m 6 "https://$DOMAIN/healthz" 2>/dev/null || true) == *'"ok":true'* ]] && { LIVE=1; break; }; sleep 2; done
  [ $LIVE = 1 ] && ok 'Da vao duoc tu Internet' || warn "Chua vao duoc https://$DOMAIN. DNS co the can them vai phut. Neu van chua duoc, xem: fixnhanh logs tunnel"
fi

# ---------- Lenh quan ly ----------
sed "s|@DIR@|$DIR|" >/usr/local/bin/fixnhanh <<'CLI'
#!/usr/bin/env bash
set -uo pipefail
cd "@DIR@" || exit 1
[ -r .env ] && [ -w .env ] || { echo 'Chay voi sudo: sudo fixnhanh'; exit 1; }
die() { echo "[LOI] $*" >&2; exit 1; }
vol() { docker volume inspect -f '{{.Mountpoint}}' "s3-fixnhanh_$1" 2>/dev/null; }
healthy() { local p; p=$(sed -n 's/^PORT=//p' .env | tail -1); for _ in $(seq 60); do curl -fsS -m 5 "http://127.0.0.1:${p:-8088}/healthz" >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }

chep_dung() { docker ps -q --filter label=com.docker.compose.project=s3-fixnhanh --filter label=com.docker.compose.service=chep | xargs -r docker stop -t 5 >/dev/null 2>&1; }
one() { # Lan chep file ra ngoai dang chay thi dung lai, de du lieu dung yen luc sao luu. Lan sau no chep tiep.
  exec 9>/run/fixnhanh.lock; flock -w 5 9 || die 'Dang co lan sao luu hoac khoi phuc khac chay.'
  exec 8>/run/fixnhanh-chep.lock; for _ in $(seq 30); do chep_dung; flock -n 8 && return; sleep 1; done; die 'Chua dung duoc viec chep file ra ngoai.'
}
files() { # files THU_MUC gui,khach
  case "${1:-}" in
    stop) chep_dung; return 0 ;;
    off) chep_dung; docker compose exec -T app node server/tro-ly.js thoigiu >/dev/null; return ;;
    /*) ;;
    *) die 'Dung: sudo fixnhanh files /mnt/d/thu-muc gui,khach | files stop | files off' ;;
  esac
  [[ ${2:-} =~ ^(gui|khach|gui,khach)$ ]] || die 'Chon loai can chep: gui, khach hoac gui,khach'
  [[ $1 != *:* ]] && [ -d "$1" ] || die 'Khong thay thu muc nay. O vua cam thi khoi dong lai WSL.'
  [[ $1 != /mnt/* ]] || [ "$(stat -c %d "$1")" != "$(stat -c %d /)" ] || die 'WSL chua thay o nay. O vua cam thi khoi dong lai WSL.'
  exec 8>/run/fixnhanh-chep.lock; flock -n 8 || die 'Dang chep roi.'
  flock -n /run/fixnhanh.lock true || die 'Dang sao luu, chep sau.'
  chep_dung; docker compose run --rm --no-deps -T -v "$1:/ra" chep node server/chep-ra.js "$2"
}

backup() { # Dung web trong luc chep de file va danh sach tai khoan khop nhau.
  local to=${1:-/var/backups/fixnhanh} a m root need free extra=()
  one; a=$(vol app); m=$(vol minio); [ -n "$a" ] && [ -n "$m" ] || die 'Khong tim thay du lieu.'
  root=$(dirname "$(dirname "$a")")
  mkdir -p "$to" && to=$(cd "$to" && pwd) || die "Khong ghi duoc vao $to"
  need=$(du -sm "$a" "$m" | awk '{s+=$1} END{print s+50}'); free=$(df -Pm "$to" | awk 'NR==2{print $4}')
  [ "$free" -gt "$need" ] || die "$to con $free MB, can khoang $need MB."
  [ -d deploy/cloudflared ] && extra=(deploy/cloudflared)
  out="$to/fixnhanh-$(date +%Y%m%d-%H%M%S).tar.gz"
  echo "Tam dung web de sao luu khoang $need MB..."
  trap 'rm -f "$out.dang-chep"; docker compose start minio app >/dev/null 2>&1' EXIT
  trap 'exit 1' INT TERM
  docker compose stop app minio >/dev/null 2>&1 || die 'Khong dung duoc web.'
  (umask 077; tar --numeric-owner -cf - -C "$root" "$(basename "$(dirname "$a")")" "$(basename "$(dirname "$m")")" -C "$PWD" .env ${extra[@]+"${extra[@]}"} | gzip -1 >"$out.dang-chep") || die 'Sao luu loi, web duoc bat lai.'
  mv "$out.dang-chep" "$out"
  trap - EXIT INT TERM
  docker compose start minio app >/dev/null 2>&1; healthy || die "Da sao luu $out nhung web chua chay lai. Xem: fixnhanh logs app"
  echo "[OK] Da sao luu: $out ($(du -h "$out" | cut -f1)). Web da chay lai."
  echo 'File nay chua mat khau va du lieu khach. Hay chep sang noi khac an toan, dung de chung mot may.'
}

restore() {
  local f=${1:-} a m root v
  [ -n "$f" ] && [ -f "$f" ] || die 'Dung: sudo fixnhanh restore /duong/dan/fixnhanh-....tar.gz'
  one; f=$(realpath "$f"); a=$(vol app); m=$(vol minio); [ -n "$a" ] && [ -n "$m" ] || die 'Hay cai FixNhanh S3 truoc.'
  root=$(dirname "$(dirname "$a")"); t="$root/s3-fixnhanh-khoi-phuc"
  echo 'Dang kiem tra ban sao luu...'
  rm -rf "$t"; mkdir -m 700 "$t" || exit 1
  trap 'rm -rf "$t"' EXIT
  trap 'exit 1' INT TERM
  tar --numeric-owner -xpzf "$f" -C "$t" || die 'File sao luu hong hoac khong du cho. Du lieu hien tai chua bi dung toi.'
  [ -s "$t/.env" ] && [ -d "$t/s3-fixnhanh_app/_data" ] && [ -d "$t/s3-fixnhanh_minio/_data" ] || die 'Day khong phai ban sao luu cua FixNhanh S3.'
  if [ "${2:-}" != --yes ]; then
    printf 'Du lieu hien tai se bi THAY bang ban nay. Go "khoi phuc" de tiep tuc: '; read -r r || true; [ "${r:-}" = 'khoi phuc' ] || die 'Da huy, khong co gi thay doi.'
  fi
  docker compose stop >/dev/null 2>&1 || die 'Khong dung duoc web.'
  trap '' INT TERM
  for v in app minio; do mv "$root/s3-fixnhanh_$v/_data" "$root/s3-fixnhanh_$v/_data.cu" && mv "$t/s3-fixnhanh_$v/_data" "$root/s3-fixnhanh_$v/_data"; done
  cp -p .env .env.cu; cp "$t/.env" .env; chmod 600 .env
  if [ -d "$t/deploy/cloudflared" ]; then rm -rf deploy/cloudflared.cu; [ -d deploy/cloudflared ] && mv deploy/cloudflared deploy/cloudflared.cu; cp -a "$t/deploy/cloudflared" deploy/cloudflared; fi
  docker compose up -d --force-recreate >/dev/null 2>&1
  if healthy; then
    rm -rf "$root"/s3-fixnhanh_{app,minio}/_data.cu deploy/cloudflared.cu .env.cu
    echo '[OK] Da khoi phuc. Tai khoan, mat khau va file tro ve luc sao luu.'
  else
    docker compose stop >/dev/null 2>&1
    for v in app minio; do [ -d "$root/s3-fixnhanh_$v/_data.cu" ] && { rm -rf "$root/s3-fixnhanh_$v/_data"; mv "$root/s3-fixnhanh_$v/_data.cu" "$root/s3-fixnhanh_$v/_data"; }; done
    mv .env.cu .env; [ -d deploy/cloudflared.cu ] && { rm -rf deploy/cloudflared; mv deploy/cloudflared.cu deploy/cloudflared; }
    docker compose up -d --force-recreate >/dev/null 2>&1
    die 'Ban sao luu khong chay duoc. Da tra lai du lieu cu.'
  fi
}

# Ban tu dong nam rieng trong tu-dong/, nen don ban cu khong dung toi ban ban tu luu.
AUTO=/var/backups/fixnhanh/tu-dong
auto_run() {
  local out rc; out=$( (backup "$AUTO") 2>&1 ); rc=$?; echo "$out"
  if [ $rc != 0 ]; then # Bao ra chuong va dien thoai cua quan tri vien.
    healthy; docker compose exec -T app node server/alert.js backup "$(grep -F '[LOI]' <<<"$out" | tail -1)" || echo 'Khong gui duoc tin bao loi.'
    exit 1
  fi
  find "$AUTO" -maxdepth 1 -name 'fixnhanh-*.tar.gz' -printf '%f\n' | sort -r | tail -n +$(( $1 + 1 )) | while read -r x; do rm -f "$AUTO/$x"; done
  # Web Nhip VPS neu co: chep kem, giu cung so ban.
  if vps_find && vok 3; then
    out=$( (vps_backup) 2>&1 ) || { docker compose exec -T app node server/alert.js backup "Nhip VPS: $(grep -F '[LOI]' <<<"$out" | tail -1)"; echo "$out"; exit 1; }
    echo "$out"; find /var/backups/fixnhanh/vps -maxdepth 1 -name 'nhip-vps-*.tar.gz' -printf '%f\n' | sort -r | tail -n +$(( $1 + 1 )) | while read -r x; do rm -f "/var/backups/fixnhanh/vps/${x:?}"; done
  fi
}
auto() {
  local at=${2:-03:00} keep=${3:-7} u=/etc/systemd/system/fixnhanh-backup
  case ${1:-} in
    on)
      [[ $at =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || die 'Gio viet dang 03:00.'
      [[ $keep =~ ^[1-9][0-9]{0,2}$ ]] || die 'So ban giu lai phai tu 1 toi 999.'
      command -v systemctl >/dev/null || die 'May nay khong co systemd.'
      # Gio nhap la gio Viet Nam (UTC+7), vi may chu thue thuong de gio UTC.
      local utc; utc=$(printf '%02d:%s' $(( (10#${at%:*} + 17) % 24 )) "${at#*:}")
      printf '[Unit]\nDescription=Sao luu FixNhanh S3\nAfter=docker.service\n[Service]\nType=oneshot\nTimeoutStartSec=infinity\nExecStart=/usr/local/bin/fixnhanh auto-run %s\n' "$keep" >$u.service
      printf '[Unit]\nDescription=Sao luu FixNhanh S3 hang ngay\n[Timer]\nOnCalendar=*-*-* %s:00 UTC\nPersistent=true\n[Install]\nWantedBy=timers.target\n' "$utc" >$u.timer
      systemctl daemon-reload && systemctl enable fixnhanh-backup.timer >/dev/null 2>&1 && systemctl restart fixnhanh-backup.timer || die 'Khong bat duoc lich.'
      echo "[OK] Sao luu luc $at gio Viet Nam moi ngay, giu $keep ban moi nhat trong $AUTO. Web dung trong luc chep." ;;
    off) systemctl disable --now fixnhanh-backup.timer >/dev/null 2>&1; rm -f $u.timer $u.service; systemctl daemon-reload; echo '[OK] Da tat sao luu tu dong. Cac ban da luu van con.' ;;
    '') if systemctl is-active -q fixnhanh-backup.timer; then echo 'Dang bat.'; systemctl list-timers fixnhanh-backup.timer --no-pager | head -2; systemctl is-failed -q fixnhanh-backup.service && echo '[LOI] Lan gan nhat bi loi. Xem: journalctl -u fixnhanh-backup'; ls -lh "$AUTO" 2>/dev/null; true; else echo 'Dang tat. Bat: sudo fixnhanh auto on 03:00 7'; fi ;;
    *) die 'Dung: sudo fixnhanh auto [on [gio] [so ban giu] | off]' ;;
  esac
}

# ---------- Cloudflare Tunnel: xem, tat bat, them ten mien cho web khac ----------
cg() { sed -n "s/^$1=//p" .env | tail -1 | tr -d '\r' | sed "s/^'\(.*\)'\$/\1/"; }
eput() { # eput KHOA GIA_TRI: gia tri di qua bien moi truong, khong lo trong danh sach tien trinh
  local t; t=$(mktemp) || return 1
  K=$1 V=$2 awk 'BEGIN{k=ENVIRON["K"];v=ENVIRON["V"]} index($0,k"=")==1{if(!d)print k"="v;d=1;next} {print} END{if(!d)print k"="v}' .env >"$t" && cat "$t" >.env; rm -f "${t:?}"
}
tun_on() { case ",$(cg COMPOSE_PROFILES)," in *,tunnel,*) return 0 ;; esac; return 1; }
CFD="$PWD/deploy/cloudflared"
cft() { local i; i=$(cg CLOUDFLARED_IMAGE); docker run --rm -v "$CFD:/home/nonroot/.cloudflared:z" "${i:-cloudflare/cloudflared:2026.12.2}" "$@"; }
cf_name() { # Doi chu nguoi dung go thanh ten mien, sai thi dung.
  H=${1,,}; H=${H#https://}; H=${H%/}; [[ $H =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || die 'Ten mien khong hop le.'
}
cf_ready() { [ -s "$CFD/credentials.json" ] && [ -s "$CFD/config.yml" ] || die 'Trang S3 chua noi ten mien qua Cloudflare. Hay lam viec do truoc.'; }
cf_dns() { # Tro ten mien ve tunnel nay. Can nguoi dung dang nhap Cloudflare bang trinh duyet.
  local h=$1 id out
  id=$(sed -n 's/.*"TunnelID" *: *"\([0-9a-f-]\{36\}\)".*/\1/p' "$CFD/credentials.json"); [ -n "$id" ] || die 'Khong doc duoc ma tunnel.'
  # Chung nhan dang nhap sua duoc DNS cua ca ten mien, xong viec thi bo di.
  trap 'rm -f "${CFD:?}/cert.pem"' EXIT; trap 'exit 1' INT TERM
  if [ ! -s "$CFD/cert.pem" ]; then
    printf '\nMo duong dan sap hien ra bang trinh duyet, dang nhap Cloudflare,\nchon ten mien %s va bam Authorize.\n\n' "$(awk -F. '{print $(NF-1)"."$NF}' <<<"$h")"; cft tunnel login; [ -s "$CFD/cert.pem" ] || die 'Chua dang nhap duoc Cloudflare.'
  fi
  if ! out=$(cft tunnel route dns "$id" "$h" 2>&1); then echo "$out"; [[ $out != *'already exists'* ]] || die "$h dang tro toi noi khac. Xoa ban ghi do trong Cloudflare hoac chon ten khac."; die "Khong tao duoc DNS cho $h."; fi
  [[ $out != *"$h."* ]] || die "Luc dang nhap ban da chon ten mien khac. Hay chay lai va chon dung ten mien cua $h."
}
cf_save() { # cf_save <cau hinh moi>: hong thi tra lai ban cu
  local old out; old=$(cat "$CFD/config.yml"); printf '%s\n' "$1" >"$CFD/config.yml"
  if ! out=$(cft tunnel --config /home/nonroot/.cloudflared/config.yml ingress validate 2>&1); then printf '%s\n' "$old" >"$CFD/config.yml"; echo "$out" | tail -3; die 'Cau hinh moi khong hop le. Da giu cau hinh cu.'; fi
  docker compose restart tunnel >/dev/null 2>&1 || die 'Da luu nhung tunnel chua chay lai. Xem: fixnhanh logs tunnel'
}
cf_wait() { # cf_wait <ten mien> <duong dan>: co web nao tra loi la duoc, tru loi cua Cloudflare
  local c; echo "Dang cho https://$1 ..."
  for _ in $(seq "${FIXNHANH_WAIT:-45}"); do c=$(curl -s -o /dev/null -m 6 -w '%{http_code}' "https://$1$2" 2>/dev/null); [[ $c =~ ^[1-4][0-9][0-9]$ ]] && { echo "[OK] Khach vao duoc https://$1"; return; }; sleep 2; done
  echo "Da noi xong nhung chua vao duoc https://$1. DNS co the can them vai phut."
}
tunnel_status() {
  local c ip s
  tun_on || { echo on=0; return; }
  echo on=1; echo "id=$(sed -n 's/.*"TunnelID" *: *"\([0-9a-f-]\{36\}\)".*/\1/p' "$CFD/credentials.json" 2>/dev/null)"
  c=$(docker compose ps -aq tunnel 2>/dev/null | head -1); s=
  [ -z "$c" ] || IFS='|' read -r s ip START < <(docker inspect -f '{{.State.Status}}|{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}|{{.State.StartedAt}}' "$c" 2>/dev/null)
  echo "state=${s:-exited}"
  if [ "$s" = running ]; then
    echo "since=$(date -d "$START" +%s 2>/dev/null)"; ip=${ip%% *}
    [ -z "$ip" ] || echo "links=$(curl -s -m 4 "http://$ip:20241/ready" 2>/dev/null | sed -n 's/.*"readyConnections" *: *\([0-9]*\).*/\1/p')"
    echo "where=$(docker logs --tail 400 "$c" 2>&1 | grep -F 'Registered tunnel connection' | grep -o 'location=[a-z0-9]*' | tail -4 | cut -d= -f2 | sort -u | tr '\n' ' ')"
    echo "ver=$(docker compose exec -T tunnel cloudflared --version 2>/dev/null | grep -o '[0-9]\{4\}\.[0-9.]*[0-9]' | head -1)"
  fi
  tr -d '\r' <"$CFD/config.yml" 2>/dev/null | awk '/^  - hostname:/{h=$3} /^    service:/&&h{k="khac"; if($2=="http://app:8088")k="web"; if($2=="http://proxy:8080")k="s3"; if($2=="http://nhip-vps:3000")k="vps"; print "host=" h "|" $2 "|" k; h=""}'
}
tunnel_add() { # tunnel_add <ten mien> <http://may:cong>
  local h u=${2:-} t new
  tun_on || die 'Trang S3 chua noi ten mien qua Cloudflare. Hay lam viec do truoc.'; cf_ready; cf_name "${1:-}"; h=$H
  [[ $u =~ ^https?://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$ ]] || die 'Dia chi web viet dang http://192.168.1.10:8080, khong kem duong dan.'
  ! grep -qx "  - hostname: $h" "$CFD/config.yml" || die "$h da co trong tunnel. Bo ten cu truoc roi them lai."
  # Trong container thi localhost la chinh no, nen doi sang may dang chay Docker.
  t=$(sed -E 's#^(https?://)(localhost|127\.0\.0\.1)(:|$)#\1host.docker.internal\3#' <<<"$u")
  docker compose up -d proxy tunnel >/dev/null 2>&1
  docker compose exec -T proxy wget -S --no-check-certificate -O /dev/null -T 6 "$t" 2>&1 | grep -q 'HTTP/' || die "Tunnel khong toi duoc $u. Web do co dang chay khong? Neu web nam tren Windows hoac may khac, hay dung dia chi mang nha, vi du http://192.168.1.10:8080."
  cf_dns "$h"
  new="  # them-dau $h"$'\n'"  - hostname: $h"$'\n'"    service: $t"; [[ $t != https://* ]] || new+=$'\n''    originRequest:'$'\n''      noTLSVerify: true'; new+=$'\n''  # them-cuoi'
  cf_save "$(N=$new awk '/^  - service: http_status:404/&&!d{print ENVIRON["N"];d=1} {print}' "$CFD/config.yml")"
  cf_wait "$h" /
}
tunnel_remove() {
  local h; cf_ready; cf_name "${1:-}"; h=$H
  grep -qx "  # them-dau $h" "$CFD/config.yml" || die "$h khong phai ten mien them o day nen khong bo duoc."
  cf_save "$(A="  # them-dau $h" awk '$0==ENVIRON["A"]{s=1} !s{print} s&&/^  # them-cuoi/{s=0}' "$CFD/config.yml")"
  echo "[OK] Da bo $h khoi tunnel. Ban ghi DNS van con trong Cloudflare, vao do xoa neu khong dung nua."
}
tunnel() {
  case "${1:-status}" in
    status) tunnel_status ;;
    start|restart) tun_on || die 'Trang S3 chua noi ten mien qua Cloudflare.'; docker compose up -d proxy tunnel && docker compose restart proxy tunnel ;;
    stop) tun_on || die 'Trang S3 chua noi ten mien qua Cloudflare.'; docker compose stop tunnel ;;
    add) tunnel_add "${2:-}" "${3:-}" ;;
    remove) tunnel_remove "${2:-}" ;;
    *) die 'Dung: sudo fixnhanh tunnel status | start | stop | restart | add <ten mien> <http://may:cong> | remove <ten mien>' ;;
  esac
}

# ---------- Cai dat cua trang nam trong .env ----------
conf_try() { # Bat lai web voi .env moi; khong len duoc thi tra lai .env cu.
  docker compose up -d app >/dev/null 2>&1 && healthy && return 0
  printf '%s\n' "$1" >.env; docker compose up -d app >/dev/null 2>&1; die 'Trang khong chay voi cai dat moi. Da tra lai nhu cu.'
}
conf_mail() { # Doc KHOA=GIA_TRI tu ong vao. SMTP_PASS trong thi giu mat khau cu.
  local l k v old; local -A n=()
  while IFS= read -r l || [ -n "$l" ]; do l=${l%$'\r'}; k=${l%%=*}; v=${l#*=}
    case $k in SMTP_HOST|SMTP_PORT|SMTP_USER|SMTP_PASS|SMTP_FROM) ;; *) die 'Cai dat khong hop le.' ;; esac
    [[ $v != *"'"* && $v != *\\* ]] || die "$k khong duoc chua dau nhay don hoac dau \\."; n[$k]=$v
  done
  v=${n[SMTP_HOST]:-}; [ -z "$v" ] || [[ $v =~ ^[A-Za-z0-9.-]+$ && ${n[SMTP_PORT]:-} =~ ^[0-9]{1,5}$ ]] || die 'May chu hoac cong email khong hop le.'
  old=$(cat .env)
  if [ -z "$v" ]; then for k in SMTP_HOST SMTP_USER SMTP_PASS SMTP_FROM; do eput $k ''; done
  else
    eput SMTP_HOST "$v"; eput SMTP_PORT "${n[SMTP_PORT]}"; [ "${n[SMTP_PORT]}" = 465 ] && eput SMTP_SECURE true || eput SMTP_SECURE false
    eput SMTP_USER "'${n[SMTP_USER]:-}'"; eput SMTP_FROM "'${n[SMTP_FROM]:-}'"; [ -z "${n[SMTP_PASS]:-}" ] || eput SMTP_PASS "'${n[SMTP_PASS]}'"
  fi
  conf_try "$old"; echo '[OK] Da luu.'
}
conf_scan() {
  local old p; old=$(cat .env); p=$(cg COMPOSE_PROFILES | tr ',' '\n' | grep -vx scan | grep . | paste -sd, -)
  if [ "$1" = on ]; then
    case "$(uname -m)" in aarch64|arm64) eput CLAMAV_IMAGE clamav/clamav-debian:stable ;; esac
    eput COMPOSE_PROFILES "${p:+$p,}scan"; echo 'Dang tai bo quet virus...'
    docker compose up -d clamav || { printf '%s\n' "$old" >.env; die 'Khong tai hoac khong chay duoc bo quet virus. Da giu nhu cu.'; }
    eput CLAMAV_HOST clamav; conf_try "$old"; echo '[OK] Da bat quet virus. Lan dau can vai phut de tai mau virus, file gui len se cho toi luc do.'
  else eput CLAMAV_HOST ''; eput COMPOSE_PROFILES "$p"; conf_try "$old"; docker compose --profile scan rm -sf clamav >/dev/null 2>&1; echo '[OK] Da tat quet virus.'; fi
}
conf() {
  case "${1:-}" in
    '') for k in PORT APP_URL S3_PUBLIC_URL SMTP_HOST SMTP_PORT SMTP_USER SMTP_FROM CLAMAV_HOST; do echo "$k=$(cg $k)"; done; [ -z "$(cg SMTP_PASS)" ] || echo pass=1; echo "ram=$(free -m | awk '/^Mem/{print $2}')" ;;
    mail) conf_mail ;;
    scan) case "${2:-}" in on|off) conf_scan "$2" ;; *) die 'Dung: sudo fixnhanh conf scan on | off' ;; esac ;;
    *) die 'Dung: sudo fixnhanh conf | conf scan on | conf scan off' ;;
  esac
}

# ---------- Web Nhip VPS chay canh trang nay (thu muc rieng, docker compose rieng) ----------
# Moi lenh xoa deu viet ${bien:?}: bien trong thi dung lai, khong xoa nham.
VD=
vps_find() {
  local c d
  while read -r c; do
    d=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$c" 2>/dev/null)
    [ -n "$d" ] && grep -q '"name": *"proxmox-web"' "$d/package.json" 2>/dev/null && { VD=$d; return 0; }
  done < <(docker ps -aq --filter label=com.docker.compose.service=web)
  return 1
}
vc() { (cd "$VD" && docker compose "$@"); }
vget() { sed -n "s/^$1=//p" "$VD/.env" | tail -1 | tr -d '\r"'; }
vput() { local t; t=$(mktemp) || return 1; { tr -d '\r' <"$VD/.env" | grep -v "^$1="; echo "$1=$2"; } >"$t" && cat "$t" >"$VD/.env"; rm -f "${t:?}"; }
vok() { local i p; p=$(vget PORT); for i in $(seq "${1:-60}"); do curl -fsS -m 5 "http://127.0.0.1:${p:-3000}/healthz" >/dev/null 2>&1 && return 0; [ "$i" = "${1:-60}" ] || sleep 1; done; return 1; }
vnode() { vc exec -T web node --no-warnings --input-type=module -e "$1"; }
vps_status() {
  local st
  st=$(vc ps -a --format '{{.State}}' web 2>/dev/null | head -1); echo "dir=$VD"; echo "state=${st:-exited}"; echo "url=$(vget APP_URL)"; vok 1 && echo ok=1
  [ "${1:-}" = ngan ] || [ "$st" != running ] || vnode "const {db}=await import('./src/db.js'); const n=(k,q)=>{try{console.log(k+'='+db.get(q).n)}catch{}}; n('users',\"SELECT COUNT(*) n FROM users WHERE role<>'admin'\"); n('vps',\"SELECT COUNT(*) n FROM vps WHERE status<>'deleted'\"); n('error',\"SELECT COUNT(*) n FROM vps WHERE status='error'\"); n('topups',\"SELECT COUNT(*) n FROM topups WHERE status='pending'\"); n('tickets',\"SELECT COUNT(*) n FROM tickets WHERE status='open'\"); try{const {setting}=await import('./src/services/settings.js'); if(setting('s3_url')&&setting('s3_token'))console.log('s3='+setting('s3_url'))}catch{}" 2>/dev/null
  st=$(find /var/backups/fixnhanh/vps -maxdepth 1 -name 'nhip-vps-*.tar.gz' -printf '%T@\n' 2>/dev/null | sort -n | tail -1); echo "backup=${st%.*}"
}
vps_backup() { # Khong phai dung web: CSDL tu chep ra ban nhat quan.
  local to=${1:-/var/backups/fixnhanh/vps} f out
  mkdir -p "$to" && to=$(cd "$to" && pwd) || die "Khong ghi duoc vao $to"
  f=$(vc exec -T web node --no-warnings scripts/backup.js | tr -d '\r' | sed -n 's/^[^:]*: *\(\/.*\.db\)$/\1/p' | head -1); [ -n "$f" ] || die 'Web Nhip VPS khong tao duoc ban sao du lieu. Web co dang chay khong?'
  VT=$(mktemp -d) || exit 1; trap 'rm -rf "${VT:?}"' EXIT
  vc cp "web:$f" "$VT/app.db" >/dev/null 2>&1 && [ -s "$VT/app.db" ] || die 'Khong lay duoc ban sao ra ngoai.'
  vc exec -T web rm "${f:?}" >/dev/null 2>&1; cp "$VD/.env" "$VT/.env"; out="$to/nhip-vps-$(date +%Y%m%d-%H%M%S).tar.gz"
  (umask 077; tar -czf "$out.dang-chep" -C "$VT" app.db .env) && mv "$out.dang-chep" "$out" || die "Khong ghi duoc $out"
  echo "[OK] Da sao luu Nhip VPS: $out ($(du -h "$out" | cut -f1)). File nay chua khoa va du lieu khach, hay cat ky."
}
vps_restore() { # Du lieu cu duoc doi ten chu khong xoa.
  local f=${1:-} d key r old
  [ -n "$f" ] && [ -f "$f" ] || die 'Dung: sudo fixnhanh vps restore /duong/dan/nhip-vps-....tar.gz'
  VT=$(mktemp -d) || exit 1; trap 'rm -rf "${VT:?}"' EXIT; tar -xzf "$f" -C "$VT" app.db .env 2>/dev/null && [ "$(head -c 15 "$VT/app.db")" = 'SQLite format 3' ] || die 'Day khong phai ban sao luu Nhip VPS. Chua co gi thay doi.'
  key=$(sed -n 's/^APP_KEY=//p' "$VT/.env" | tail -1 | tr -d '\r'); [ -n "$key" ] || die 'Ban sao luu thieu khoa APP_KEY.'
  d=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Source}}{{end}}{{end}}' "$(vc ps -aq web | head -1)"); [ -n "$d" ] && [ -f "$d/app.db" ] || die 'Khong tim thay du lieu hien tai.'
  if [ "${2:-}" != --yes ]; then printf 'Du lieu Nhip VPS hien tai se bi THAY bang ban nay. Go "khoi phuc" de tiep tuc: '; read -r r || true; [ "${r:-}" = 'khoi phuc' ] || die 'Da huy, khong co gi thay doi.'; fi
  vc stop web >/dev/null 2>&1 || die 'Khong dung duoc web Nhip VPS.'
  old="$d/truoc-khoi-phuc-$(date +%Y%m%d-%H%M%S)"; mkdir -m 700 "$old" || die 'Khong cat duoc du lieu cu.'
  for r in app.db app.db-wal app.db-shm; do [ ! -e "$d/$r" ] || mv "$d/$r" "$old/$r"; done
  cp -p "$VD/.env" "$old/env"; cp "$VT/app.db" "$d/app.db"; chown --reference="$d" "$d/app.db"; chmod 600 "$d/app.db"; vput APP_KEY "$key"
  vc up -d >/dev/null 2>&1
  if vok 90; then echo "[OK] Da khoi phuc Nhip VPS. Du lieu cu con giu o $old"; return; fi
  vc stop web >/dev/null 2>&1; mkdir -m 700 "$old/ban-hong"; for r in app.db app.db-wal app.db-shm; do [ ! -e "$d/$r" ] || mv "$d/$r" "$old/ban-hong/$r"; [ ! -e "$old/$r" ] || mv "$old/$r" "$d/$r"; done; cat "$old/env" >"$VD/.env"; vc up -d >/dev/null 2>&1
  die 'Ban sao luu khong chay duoc. Da tra lai du lieu cu.'
}
vps_link() { # Cho khach thue kho S3 ngay trong web VPS. Khoa ket noi chi di qua ong, khong hien ra man hinh.
  local u k out
  u=$(sed -n 's/^APP_URL=//p' .env | tail -1 | tr -d '\r'); [[ $u == https://* ]] || die 'Trang S3 can co ten mien https truoc. Bam Ten mien o muc Trang S3.'
  vok 3 || die 'Web Nhip VPS chua chay.'
  k=$(sed -n 's/^PARTNER_TOKEN=//p' .env | tail -1 | tr -d '\r')
  if [ ${#k} -lt 32 ]; then
    k=$(od -An -tx1 -N32 /dev/urandom | tr -d ' \n'); sed -i '/^PARTNER_TOKEN=/d' .env; [ -z "$(tail -c1 .env)" ] || echo >>.env; echo "PARTNER_TOKEN=$k" >>.env
    echo 'Dang mo cong ket noi ben trang S3...'; docker compose up -d app >/dev/null 2>&1; healthy || die 'Trang S3 chua chay lai. Xem: fixnhanh logs app'
  fi
  out=$(printf '%s\n%s\n' "$u" "$k" | vnode "const t=(await import('node:fs')).readFileSync(0,'utf8').split('\n'); const {setting,saveSetting}=await import('./src/services/settings.js'); const s3=await import('./src/services/s3.js'); const old=[setting('s3_url'),setting('s3_token')]; try{ saveSetting('s3_url',s3.checkS3Url(t[0].trim())); saveSetting('s3_token',t[1].trim()); await s3.remotePlans(); console.log('NOI-XONG'); }catch(e){ saveSetting('s3_url',old[0]); saveSetting('s3_token',old[1]); console.log('NOI-LOI '+(e.detail||e.message)); }" 2>&1)
  [[ $out == *NOI-XONG* ]] || { out=${out##*NOI-LOI }; die "Chua noi duoc: ${out:0:200}"; }
  echo '[OK] Da noi kho S3 vao web Nhip VPS. Vao Quan tri > Luu tru S3 cua web VPS, bam Them goi de dat gia.'
}
vps_domain() { # Them mot ten mien nua vao Cloudflare Tunnel dang co cua trang S3.
  local h=${1:-} out o="$VD/docker-compose.override.yml" net keep
  cf_ready
  [ ! -e "$o" ] || grep -q '^# fixnhanh-ten-mien' "$o" || die "Da co san $o do ban tu viet. Hay them mang cua trang S3 vao do bang tay."
  if [ -z "$h" ]; then printf 'Ten mien cho web Nhip VPS (vi du vps.fixcham.cloud): '; read -r h || true; fi
  cf_name "$h"; h=$H
  ! sed '/^  # vps-dau/,/^  # vps-cuoi/d' "$CFD/config.yml" | grep -qx "  - hostname: $h" || die "$h da co trong tunnel. Hay chon ten khac."
  cf_dns "$h"
  net=$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$(docker compose ps -q app)" | awk '{print $1}'); net=${net:-s3-fixnhanh_default}
  keep=$(cat "$VD/.env"); [ -e "$o" ] || touch "$o.moi"
  printf '# fixnhanh-ten-mien: cho Cloudflare Tunnel cua trang S3 goi toi web nay\nservices:\n  web:\n    networks:\n      default: {}\n      s3:\n        aliases: [nhip-vps]\nnetworks:\n  s3:\n    external: true\n    name: %s\n' "$net" >"$o"
  vput APP_URL "https://$h"; vput TRUST_PROXY 1; vc up -d >/dev/null 2>&1
  if ! vok 90; then printf '%s\n' "$keep" >"$VD/.env"; [ ! -e "$o.moi" ] || mv "$o" "$o.hong"; rm -f "${o:?}.moi"; vc up -d >/dev/null 2>&1; die 'Web Nhip VPS khong chay voi ten mien moi. Da tra lai nhu cu.'; fi
  rm -f "${o:?}.moi"
  out=$(sed '/^  # vps-dau/,/^  # vps-cuoi/d' "$CFD/config.yml" | sed "/^  - service: http_status:404/i\\  # vps-dau\n  - hostname: $h\n    service: http://nhip-vps:3000\n  # vps-cuoi"); [[ $out == *"hostname: $h"* ]] || die 'Khong sua duoc cau hinh tunnel.'
  cf_save "$out"
  cf_wait "$h" /healthz
}
vps() {
  vps_find || die 'Chua thay web Nhip VPS tren may nay.'
  case "${1:-status}" in
    status) vps_status "${2:-}" ;;
    start) vc up -d && vok 90 || die 'Web Nhip VPS chua tra loi. Xem: sudo fixnhanh vps logs' ;;
    stop) vc stop ;;
    restart) vc up -d && vc restart && vok 90 || die 'Web Nhip VPS chua tra loi. Xem: sudo fixnhanh vps logs' ;;
    logs) vc logs --no-color --no-log-prefix -t --tail 300 web ;;
    backup) vps_backup "${2:-}" ;;
    restore) vps_restore "${2:-}" "${3:-}" ;;
    link) vps_link ;;
    domain) vps_domain "${2:-}" ;;
    *) die 'Dung: sudo fixnhanh vps status | start | stop | restart | logs | backup [thu muc] | restore <file> | link | domain [ten mien]' ;;
  esac
}

case "${1:-}" in
  status) docker compose ps ;;
  logs) shift; docker compose logs --tail 100 -f "$@" ;;
  restart) docker compose up -d && docker compose restart ;;
  stop) docker compose stop ;;
  start) docker compose up -d ;;
  backup) backup "${2:-}" ;;
  restore) restore "${2:-}" "${3:-}" ;;
  auto) auto "${2:-}" "${3:-}" "${4:-}" ;;
  auto-run) auto_run "${2:-7}" ;;
  vps) shift; vps "$@" ;;
  tunnel) shift; tunnel "$@" ;;
  conf) shift; conf "$@" ;;
  files) shift; files "$@" ;;
  *) echo 'Dung: sudo fixnhanh status | logs [app|minio|proxy|tunnel] | restart | stop | start
      sudo fixnhanh backup [thu muc]      sao luu tat ca (web dung trong luc chep)
      sudo fixnhanh auto on 03:00 7       tu sao luu moi ngay, giu 7 ban moi nhat (tat: auto off)
      sudo fixnhanh restore <file>        khoi phuc tu ban sao luu
      sudo fixnhanh vps status            web Nhip VPS chay cung may (start, stop, restart, logs, backup, restore, link, domain)
      sudo fixnhanh tunnel status         Cloudflare Tunnel (start, stop, restart, add, remove)
      sudo fixnhanh conf                  cai dat email va quet virus (conf scan on | off)
      sudo fixnhanh files <thu muc> gui,khach   chep file gui nhanh, file cua khach ra thu muc thuong' ;;
esac
CLI
chmod 755 /usr/local/bin/fixnhanh

say 'Hoan tat'
[ $TUNNEL = 1 ] && URL="https://$DOMAIN" || URL="http://127.0.0.1:$(get PORT)"
echo "Trang khach hang : $URL"
echo "Trang quan tri   : $URL/login/admin"
[ $TUNNEL = 1 ] && echo "Dia chi S3       : https://$S3_DOMAIN"
if [ $NEW = 1 ]; then
  echo "Email quan tri   : $(get ADMIN_EMAIL)"
  echo "Mat khau         : $(get ADMIN_PASSWORD)"
  echo 'Hay dang nhap va doi mat khau ngay. Mat khau ban dau nam trong '"$DIR/.env"
else echo 'Da cap nhat. Tai khoan va du lieu giu nguyen.'; fi
echo 'Quan ly          : sudo fixnhanh'
systemctl is-active -q fixnhanh-backup.timer 2>/dev/null || echo 'Nen bat sao luu  : sudo fixnhanh auto on 03:00 7'
exit 0
__GOI_CAI_DAT__
