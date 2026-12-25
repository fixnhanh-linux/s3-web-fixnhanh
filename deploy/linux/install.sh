#!/usr/bin/env bash
# FixNhanh S3: tự cài trên Linux và đưa ra Internet qua Cloudflare Tunnel.
# Không cần mở cổng, NAT hay IP tĩnh. Chạy lại file này để cập nhật; dữ liệu và .env được giữ nguyên.
#   sudo bash fixnhanh-install.sh [--domain web] [--s3-domain s3] [--email admin] [--no-tunnel] [--overwrite-dns] [--scan | --no-scan]
set -Eeuo pipefail
umask 022

DIR=${FIXNHANH_DIR:-/opt/fixnhanh-s3}
DOMAIN= S3_DOMAIN= EMAIL= TUNNEL=1 OVERWRITE=0 SCAN=
DEF_DOMAIN=cloud.fixcham.cloud DEF_S3=s3-cloud.fixcham.cloud
CF_IMAGE=${CLOUDFLARED_IMAGE:-cloudflare/cloudflared:2026.12.2}
SWAP=/swapfile-fixnhanh-tam

say() { printf '\n\033[1;34m▶ %s\033[0m\n' "$*"; }
ok() { printf '\033[32m✔ %s\033[0m\n' "$*"; }
warn() { printf '\033[33m! %s\033[0m\n' "$*" >&2; }
die() { printf '\033[31m✖ %s\033[0m\n' "$*" >&2; exit 1; }
trap 'die "Dừng ở dòng $LINENO. Sửa lỗi phía trên rồi chạy lại, phần đã xong sẽ được giữ."' ERR

while [ $# -gt 0 ]; do
  case $1 in
    --domain) DOMAIN=${2:?}; shift 2 ;;
    --s3-domain) S3_DOMAIN=${2:?}; shift 2 ;;
    --email) EMAIL=${2:?}; shift 2 ;;
    --no-tunnel) TUNNEL=0; shift ;;
    --overwrite-dns) OVERWRITE=1; shift ;;
    --scan) SCAN=1; shift ;;
    --no-scan) SCAN=0; shift ;;
    -h|--help) sed -n '2,5p' "$0" | cut -c3-; exit 0 ;;
    *) die "Không hiểu tuỳ chọn $1. Xem: bash $0 --help" ;;
  esac
done

[ "$(uname -s)" = Linux ] || die 'File này chỉ chạy trên Linux.'
[ -f "$0" ] || die 'Hãy lưu file về máy rồi chạy: sudo bash fixnhanh-install.sh'
if [ "$(id -u)" -ne 0 ]; then
  command -v sudo >/dev/null || die 'Cần quyền root. Đăng nhập root rồi chạy lại.'
  args=(); [ -n "$DOMAIN" ] && args+=(--domain "$DOMAIN"); [ -n "$S3_DOMAIN" ] && args+=(--s3-domain "$S3_DOMAIN"); [ -n "$EMAIL" ] && args+=(--email "$EMAIL")
  [ $TUNNEL = 1 ] || args+=(--no-tunnel); [ $OVERWRITE = 0 ] || args+=(--overwrite-dns)
  case $SCAN in 1) args+=(--scan) ;; 0) args+=(--no-scan) ;; esac
  exec sudo bash "$0" ${args[@]+"${args[@]}"}
fi

tty_ok() { { : </dev/tty; } 2>/dev/null; }
ask() { # ask "câu hỏi" mặc_định → REPLY
  REPLY=$2
  if tty_ok; then printf '%s [%s]: ' "$1" "$2" >/dev/tty; local a=; read -r a </dev/tty || true; [ -z "$a" ] || REPLY=$a; fi
}
get() { [ -f "$DIR/.env" ] && sed -n "s/^$1=//p" "$DIR/.env" | tail -1 | tr -d '\r' || true; }
put() { # put KHOÁ GIÁ_TRỊ
  local t; t=$(mktemp "$DIR/.env.XXXXXX")
  K=$1 V=$2 awk 'BEGIN{k=ENVIRON["K"];v=ENVIRON["V"]} index($0,k"=")==1{if(!d)print k"="v;d=1;next} {print} END{if(!d)print k"="v}' "$DIR/.env" >"$t"
  chmod 600 "$t"; mv "$t" "$DIR/.env"
}
rnd() { head -c 256 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | cut -c1-"$1"; }
is_domain() { [[ $1 =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]]; }

# ---------- Hỏi thông tin ----------
say 'Thông tin cài đặt'
if [ $TUNNEL = 1 ]; then
  [ -n "$DOMAIN" ] || { d=$(get APP_DOMAIN); [ "$d" = kho.example.com ] && d=; ask 'Tên miền trang web' "${d:-$DEF_DOMAIN}"; DOMAIN=$REPLY; }
  if [ -z "$S3_DOMAIN" ]; then
    d=$(get S3_DOMAIN); [ "$d" = s3.example.com ] && d=
    # Chứng chỉ miễn phí của Cloudflare chỉ phủ một cấp, nên gợi ý s3-cloud.x.y chứ không phải s3.cloud.x.y.
    [ "$DOMAIN" = "$DEF_DOMAIN" ] && def=$DEF_S3 || def="s3-$DOMAIN"
    ask 'Tên miền S3 (chứa file)' "${d:-$def}"; S3_DOMAIN=$REPLY
  fi
  DOMAIN=${DOMAIN,,}; S3_DOMAIN=${S3_DOMAIN,,}
  is_domain "$DOMAIN" || die "Tên miền không hợp lệ: $DOMAIN"
  is_domain "$S3_DOMAIN" || die "Tên miền không hợp lệ: $S3_DOMAIN"
  [ "$DOMAIN" != "$S3_DOMAIN" ] || die 'Hai tên miền phải khác nhau: file của khách không được chạy chung với trang đăng nhập.'
fi
NEW=0; [ -f "$DIR/.env" ] || NEW=1
if [ $NEW = 1 ]; then
  [ -n "$EMAIL" ] || { ask 'Email quản trị viên' "admin@${DOMAIN:-example.com}"; EMAIL=$REPLY; }
  [[ $EMAIL =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || die "Email không hợp lệ: $EMAIL"
fi

# ---------- Docker ----------
say 'Kiểm tra Docker'
. /etc/os-release
pkg() { if command -v apt-get >/dev/null; then apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@" >/dev/null; elif command -v dnf >/dev/null; then dnf install -y -q "$@"; elif command -v yum >/dev/null; then yum install -y -q "$@"; else die "Hãy tự cài: $*"; fi; }
command -v curl >/dev/null || pkg curl ca-certificates
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  echo 'Chưa có Docker, đang cài bản chính thức...'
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
  docker info >/dev/null 2>&1 || die 'Docker đã cài nhưng chưa chạy. Xem: journalctl -u docker'
fi
ok "Docker $(docker version --format '{{.Server.Version}}')"

# ---------- Bung mã nguồn ----------
say "Đặt chương trình vào $DIR"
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
  # Chỉ tunnel vào được; không mở cổng ra ngoài.
  put APP_BIND 127.0.0.1; put S3_BIND 127.0.0.1; put CLOUDFLARED_IMAGE "$CF_IMAGE"
fi
# Quét virus: theo --scan/--no-scan, rồi theo lựa chọn lần trước, còn lại thì bật khi máy đủ bộ nhớ.
if [ -z "$SCAN" ]; then
  if [ $NEW = 0 ] && grep -q '^CLAMAV_HOST=' .env; then [ -n "$(get CLAMAV_HOST)" ] && SCAN=1 || SCAN=0
  else
    ram=$(awk '/^MemTotal/{print int($2/1024)}' /proc/meminfo)
    if [ "$ram" -ge 3400 ]; then SCAN=1; else SCAN=0; warn "Máy có $ram MB RAM nên chưa bật quét virus (cần từ 4 GB). File gửi qua Gửi file và Nhận file sẽ KHÔNG được kiểm tra. Vẫn muốn bật: chạy lại với --scan"; fi
  fi
fi
profiles() { # profiles [tunnel] → ghi COMPOSE_PROFILES
  local p=$1; [ $SCAN = 0 ] || p=${p:+$p,}scan; put COMPOSE_PROFILES "$p"
}
if [ $SCAN = 1 ]; then
  put CLAMAV_HOST clamav
  # Ảnh Docker gốc của ClamAV không có bản cho chip ARM.
  case "$(uname -m)" in aarch64|arm64) put CLAMAV_IMAGE clamav/clamav-debian:stable ;; esac
else put CLAMAV_HOST ''; fi
case ",$(get COMPOSE_PROFILES)," in *,tunnel,*) profiles tunnel ;; *) profiles '' ;; esac
ok 'Xong'

# ---------- Dựng và chạy ----------
clean_swap() { [ -f $SWAP ] && { swapoff $SWAP 2>/dev/null || true; rm -f $SWAP; }; true; }
trap clean_swap EXIT
if ! docker image inspect fixnhanh-minio:2025-10-15 >/dev/null 2>&1; then
  say 'Dựng máy chủ lưu trữ MinIO từ mã nguồn (lần đầu, vài phút)'
  mem=$(awk '/^(MemTotal|SwapTotal)/{s+=$2} END{print int(s/1024)}' /proc/meminfo)
  free=$(df -Pm / | awk 'NR==2{print $4}')
  [ "$(df -Pm "$DIR" | awk 'NR==2{print $4}')" -gt 5000 ] || warn 'Ổ đĩa còn dưới 5 GB, có thể không đủ để dựng.'
  if [ "$mem" -lt 2800 ] && [ "$free" -gt 8000 ]; then
    echo "Máy có $mem MB bộ nhớ, thêm 3 GB swap tạm và gỡ khi xong."
    clean_swap; (umask 077; dd if=/dev/zero of=$SWAP bs=1M count=3072 status=none); mkswap $SWAP >/dev/null && swapon $SWAP || warn 'Không bật được swap, vẫn thử tiếp.'
  fi
  docker compose build minio
fi
say 'Dựng và chạy trang web'
docker compose build app
docker compose up -d minio app
for _ in $(seq 60); do curl -fsS -m 5 "http://127.0.0.1:$(get PORT)/healthz" >/dev/null 2>&1 && break; sleep 2; done
curl -fsS -m 5 "http://127.0.0.1:$(get PORT)/healthz" >/dev/null || { docker compose logs --tail 30 app; die 'Trang web chưa chạy được. Xem nhật ký phía trên.'; }
clean_swap
ok 'Trang web và MinIO đang chạy'
if [ $SCAN = 1 ]; then
  say 'Bật quét virus (ClamAV)'
  docker compose pull -q clamav || warn 'Chưa tải được bản ClamAV mới, dùng bản đã có.'
  docker compose up -d clamav
  for _ in $(seq 90); do docker compose exec -T clamav clamdcheck.sh >/dev/null 2>&1 && break; sleep 2; done
  if docker compose exec -T clamav clamdcheck.sh >/dev/null 2>&1; then ok 'ClamAV sẵn sàng'; else warn 'ClamAV chưa sẵn sàng. File gửi lên sẽ chờ tới khi quét được. Xem: fixnhanh logs clamav'; fi
else docker compose --profile scan rm -sf clamav >/dev/null 2>&1 || true; fi

# ---------- Cloudflare Tunnel ----------
CFD="$DIR/deploy/cloudflared"
cf() { docker run --rm -v "$CFD:/home/nonroot/.cloudflared:z" "$CF_IMAGE" "$@"; }
route() { # route TÊN_MIỀN
  local out force=()
  [ $OVERWRITE = 0 ] || force=(--overwrite-dns)
  if ! out=$(cf tunnel route dns ${force[@]+"${force[@]}"} "$ID_T" "$1" 2>&1); then
    if [[ $out == *'already exists'* ]]; then
      warn "$1 đang trỏ tới nơi khác trên Cloudflare."
      ask "Chuyển $1 sang máy chủ này? Nơi cũ sẽ không nhận khách qua tên này nữa (co/khong)" khong
      case ${REPLY,,} in co|có|c|y|yes) ;; *) die "Giữ nguyên $1. Chạy lại với tên khác: --domain hoặc --s3-domain." ;; esac
      out=$(cf tunnel route dns --overwrite-dns "$ID_T" "$1" 2>&1) || { echo "$out"; die "Không đổi được DNS của $1."; }
    else echo "$out"; die "Không tạo được DNS cho $1."; fi
  fi
  # Chọn nhầm tên miền lúc đăng nhập thì Cloudflare tạo bản ghi sai kiểu a.b.c.tenmienkhac
  if [[ $out == *"$1."* ]]; then echo "$out"; die "Lúc đăng nhập bạn đã chọn tên miền khác. Xoá $CFD/cert.pem, chạy lại và chọn đúng tên miền của $1."; fi
  ok "$1 đã trỏ về máy chủ này"
}
if [ $TUNNEL = 1 ]; then
  say 'Nối với Cloudflare'
  mkdir -p "$CFD"; chown -R 65532:65532 "$CFD"; chmod 700 "$CFD"
  cfg="$CFD/config.yml"
  if [ ! -s "$CFD/credentials.json" ] || ! grep -qx "  - hostname: $DOMAIN" "$cfg" 2>/dev/null || ! grep -qx "  - hostname: $S3_DOMAIN" "$cfg" 2>/dev/null; then
    if [ ! -s "$CFD/cert.pem" ]; then
      printf '\nMở đường dẫn sắp hiện ra bằng trình duyệt trên máy nào cũng được,\nđăng nhập Cloudflare rồi chọn tên miền \033[1m%s\033[0m và bấm Authorize.\n\n' "$(echo "$DOMAIN" | awk -F. '{print $(NF-1)"."$NF}')"
      cf tunnel login
      [ -s "$CFD/cert.pem" ] || die 'Chưa đăng nhập được Cloudflare. Chạy lại để thử lần nữa.'
    fi
    [ -s "$CFD/credentials.json" ] || cf tunnel create --credentials-file /home/nonroot/.cloudflared/credentials.json "fixnhanh-s3-$(rnd 6)"
    ID_T=$(sed -n 's/.*"TunnelID" *: *"\([0-9a-f-]\{36\}\)".*/\1/p' "$CFD/credentials.json")
    [ -n "$ID_T" ] || die 'Không đọc được mã tunnel.'
    route "$DOMAIN"; route "$S3_DOMAIN"
    cat >"$cfg" <<CFG
tunnel: $ID_T
credentials-file: /etc/cloudflared/credentials.json
ingress:
  - hostname: $DOMAIN
    service: http://app:8088
  - hostname: $S3_DOMAIN
    service: http://proxy:8080
  - service: http_status:404
CFG
    # Chứng nhận đăng nhập sửa được DNS của cả tên miền. Tunnel không cần nó để chạy nên xoá đi.
    rm -f "$CFD/cert.pem"
    chown -R 65532:65532 "$CFD"
  fi
  profiles tunnel
  docker compose up -d
  docker compose restart proxy tunnel >/dev/null 2>&1
  echo "Đang chờ https://$DOMAIN ..."
  LIVE=0
  for _ in $(seq "${FIXNHANH_WAIT:-45}"); do [[ $(curl -fsS -m 6 "https://$DOMAIN/healthz" 2>/dev/null || true) == *'"ok":true'* ]] && { LIVE=1; break; }; sleep 2; done
  [ $LIVE = 1 ] && ok 'Đã vào được từ Internet' || warn "Chưa vào được https://$DOMAIN. DNS có thể cần thêm vài phút. Nếu vẫn chưa được, xem: fixnhanh logs tunnel"
fi

# ---------- Lệnh quản lý ----------
sed "s|@DIR@|$DIR|" >/usr/local/bin/fixnhanh <<'CLI'
#!/usr/bin/env bash
set -uo pipefail
cd "@DIR@" || exit 1
[ -r .env ] && [ -w .env ] || { echo 'Chạy với sudo: sudo fixnhanh'; exit 1; }
die() { echo "✖ $*" >&2; exit 1; }
vol() { docker volume inspect -f '{{.Mountpoint}}' "s3-fixnhanh_$1" 2>/dev/null; }
healthy() { local p; p=$(sed -n 's/^PORT=//p' .env | tail -1); for _ in $(seq 60); do curl -fsS -m 5 "http://127.0.0.1:${p:-8088}/healthz" >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }

one() { exec 9>/run/fixnhanh.lock; flock -n 9 || die 'Đang có lần sao lưu hoặc khôi phục khác chạy.'; }

backup() { # Dừng web trong lúc chép để file và danh sách tài khoản khớp nhau.
  local to=${1:-/var/backups/fixnhanh} a m root need free extra=()
  one; a=$(vol app); m=$(vol minio); [ -n "$a" ] && [ -n "$m" ] || die 'Không tìm thấy dữ liệu.'
  root=$(dirname "$(dirname "$a")")
  mkdir -p "$to" && to=$(cd "$to" && pwd) || die "Không ghi được vào $to"
  need=$(du -sm "$a" "$m" | awk '{s+=$1} END{print s+50}'); free=$(df -Pm "$to" | awk 'NR==2{print $4}')
  [ "$free" -gt "$need" ] || die "$to còn $free MB, cần khoảng $need MB."
  [ -d deploy/cloudflared ] && extra=(deploy/cloudflared)
  out="$to/fixnhanh-$(date +%Y%m%d-%H%M%S).tar.gz"
  echo "Tạm dừng web để sao lưu khoảng $need MB..."
  trap 'rm -f "$out.dang-chep"; docker compose start minio app >/dev/null 2>&1' EXIT
  trap 'exit 1' INT TERM
  docker compose stop app minio >/dev/null 2>&1 || die 'Không dừng được web.'
  (umask 077; tar --numeric-owner -cf - -C "$root" "$(basename "$(dirname "$a")")" "$(basename "$(dirname "$m")")" -C "$PWD" .env ${extra[@]+"${extra[@]}"} | gzip -1 >"$out.dang-chep") || die 'Sao lưu lỗi, web được bật lại.'
  mv "$out.dang-chep" "$out"
  trap - EXIT INT TERM
  docker compose start minio app >/dev/null 2>&1; healthy || die "Đã sao lưu $out nhưng web chưa chạy lại. Xem: fixnhanh logs app"
  echo "✔ Đã sao lưu: $out ($(du -h "$out" | cut -f1)). Web đã chạy lại."
  echo 'File này chứa mật khẩu và dữ liệu khách. Hãy chép sang nơi khác an toàn, đừng để chung một máy.'
}

restore() {
  local f=${1:-} a m root v
  [ -n "$f" ] && [ -f "$f" ] || die 'Dùng: sudo fixnhanh restore /duong/dan/fixnhanh-....tar.gz'
  one; f=$(realpath "$f"); a=$(vol app); m=$(vol minio); [ -n "$a" ] && [ -n "$m" ] || die 'Hãy cài FixNhanh S3 trước.'
  root=$(dirname "$(dirname "$a")"); t="$root/s3-fixnhanh-khoi-phuc"
  echo 'Đang kiểm tra bản sao lưu...'
  rm -rf "$t"; mkdir -m 700 "$t" || exit 1
  trap 'rm -rf "$t"' EXIT
  trap 'exit 1' INT TERM
  tar --numeric-owner -xpzf "$f" -C "$t" || die 'File sao lưu hỏng hoặc không đủ chỗ. Dữ liệu hiện tại chưa bị đụng tới.'
  [ -s "$t/.env" ] && [ -d "$t/s3-fixnhanh_app/_data" ] && [ -d "$t/s3-fixnhanh_minio/_data" ] || die 'Đây không phải bản sao lưu của FixNhanh S3.'
  if [ "${2:-}" != --yes ]; then
    printf 'Dữ liệu hiện tại sẽ bị THAY bằng bản này. Gõ "khoi phuc" để tiếp tục: '; read -r r || true; [ "${r:-}" = 'khoi phuc' ] || die 'Đã huỷ, không có gì thay đổi.'
  fi
  docker compose stop >/dev/null 2>&1 || die 'Không dừng được web.'
  trap '' INT TERM
  for v in app minio; do mv "$root/s3-fixnhanh_$v/_data" "$root/s3-fixnhanh_$v/_data.cu" && mv "$t/s3-fixnhanh_$v/_data" "$root/s3-fixnhanh_$v/_data"; done
  cp -p .env .env.cu; cp "$t/.env" .env; chmod 600 .env
  if [ -d "$t/deploy/cloudflared" ]; then rm -rf deploy/cloudflared.cu; [ -d deploy/cloudflared ] && mv deploy/cloudflared deploy/cloudflared.cu; cp -a "$t/deploy/cloudflared" deploy/cloudflared; fi
  docker compose up -d --force-recreate >/dev/null 2>&1
  if healthy; then
    rm -rf "$root"/s3-fixnhanh_{app,minio}/_data.cu deploy/cloudflared.cu .env.cu
    echo '✔ Đã khôi phục. Tài khoản, mật khẩu và file trở về lúc sao lưu.'
  else
    docker compose stop >/dev/null 2>&1
    for v in app minio; do [ -d "$root/s3-fixnhanh_$v/_data.cu" ] && { rm -rf "$root/s3-fixnhanh_$v/_data"; mv "$root/s3-fixnhanh_$v/_data.cu" "$root/s3-fixnhanh_$v/_data"; }; done
    mv .env.cu .env; [ -d deploy/cloudflared.cu ] && { rm -rf deploy/cloudflared; mv deploy/cloudflared.cu deploy/cloudflared; }
    docker compose up -d --force-recreate >/dev/null 2>&1
    die 'Bản sao lưu không chạy được. Đã trả lại dữ liệu cũ.'
  fi
}

# Bản tự động nằm riêng trong tu-dong/, nên dọn bản cũ không đụng tới bản bạn tự lưu.
AUTO=/var/backups/fixnhanh/tu-dong
auto_run() {
  local out rc; out=$( (backup "$AUTO") 2>&1 ); rc=$?; echo "$out"
  if [ $rc != 0 ]; then # Báo ra chuông và điện thoại của quản trị viên.
    healthy; docker compose exec -T app node server/alert.js backup "$(grep '✖' <<<"$out" | tail -1)" || echo 'Không gửi được tin báo lỗi.'
    exit 1
  fi
  find "$AUTO" -maxdepth 1 -name 'fixnhanh-*.tar.gz' -printf '%f\n' | sort -r | tail -n +$(( $1 + 1 )) | while read -r x; do rm -f "$AUTO/$x"; done
}
auto() {
  local at=${2:-03:00} keep=${3:-7} u=/etc/systemd/system/fixnhanh-backup
  case ${1:-} in
    on)
      [[ $at =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || die 'Giờ viết dạng 03:00.'
      [[ $keep =~ ^[1-9][0-9]{0,2}$ ]] || die 'Số bản giữ lại phải từ 1 tới 999.'
      command -v systemctl >/dev/null || die 'Máy này không có systemd.'
      # Giờ nhập là giờ Việt Nam (UTC+7), vì máy chủ thuê thường để giờ UTC.
      local utc; utc=$(printf '%02d:%s' $(( (10#${at%:*} + 17) % 24 )) "${at#*:}")
      printf '[Unit]\nDescription=Sao luu FixNhanh S3\nAfter=docker.service\n[Service]\nType=oneshot\nTimeoutStartSec=infinity\nExecStart=/usr/local/bin/fixnhanh auto-run %s\n' "$keep" >$u.service
      printf '[Unit]\nDescription=Sao luu FixNhanh S3 hang ngay\n[Timer]\nOnCalendar=*-*-* %s:00 UTC\nPersistent=true\n[Install]\nWantedBy=timers.target\n' "$utc" >$u.timer
      systemctl daemon-reload && systemctl enable fixnhanh-backup.timer >/dev/null 2>&1 && systemctl restart fixnhanh-backup.timer || die 'Không bật được lịch.'
      echo "✔ Sao lưu lúc $at giờ Việt Nam mỗi ngày, giữ $keep bản mới nhất trong $AUTO. Web dừng trong lúc chép." ;;
    off) systemctl disable --now fixnhanh-backup.timer >/dev/null 2>&1; rm -f $u.timer $u.service; systemctl daemon-reload; echo '✔ Đã tắt sao lưu tự động. Các bản đã lưu vẫn còn.' ;;
    '') if systemctl is-active -q fixnhanh-backup.timer; then echo 'Đang bật.'; systemctl list-timers fixnhanh-backup.timer --no-pager | head -2; systemctl is-failed -q fixnhanh-backup.service && echo '✖ Lần gần nhất bị lỗi. Xem: journalctl -u fixnhanh-backup'; ls -lh "$AUTO" 2>/dev/null; true; else echo 'Đang tắt. Bật: sudo fixnhanh auto on 03:00 7'; fi ;;
    *) die 'Dùng: sudo fixnhanh auto [on [giờ] [số bản giữ] | off]' ;;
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
  *) echo 'Dùng: sudo fixnhanh status | logs [app|minio|proxy|tunnel] | restart | stop | start
      sudo fixnhanh backup [thư mục]      sao lưu tất cả (web dừng trong lúc chép)
      sudo fixnhanh auto on 03:00 7       tự sao lưu mỗi ngày, giữ 7 bản mới nhất (tắt: auto off)
      sudo fixnhanh restore <file>        khôi phục từ bản sao lưu' ;;
esac
CLI
chmod 755 /usr/local/bin/fixnhanh

say 'Hoàn tất'
[ $TUNNEL = 1 ] && URL="https://$DOMAIN" || URL="http://127.0.0.1:$(get PORT)"
echo "Trang khách hàng : $URL"
echo "Trang quản trị   : $URL/login/admin"
[ $TUNNEL = 1 ] && echo "Địa chỉ S3       : https://$S3_DOMAIN"
if [ $NEW = 1 ]; then
  echo "Email quản trị   : $(get ADMIN_EMAIL)"
  echo "Mật khẩu         : $(get ADMIN_PASSWORD)"
  echo 'Hãy đăng nhập và đổi mật khẩu ngay. Mật khẩu ban đầu nằm trong '"$DIR/.env"
else echo 'Đã cập nhật. Tài khoản và dữ liệu giữ nguyên.'; fi
echo 'Quản lý          : sudo fixnhanh'
systemctl is-active -q fixnhanh-backup.timer 2>/dev/null || echo 'Nên bật sao lưu   : sudo fixnhanh auto on 03:00 7'
exit 0
__GOI_CAI_DAT__
