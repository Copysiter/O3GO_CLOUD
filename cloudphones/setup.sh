#!/usr/bin/env bash
# Usage: sudo bash setup.sh   (clean, dedicated Ubuntu server)
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "Run as root: sudo bash setup.sh"; exit 1; }
. /etc/os-release
[ "$ID" = ubuntu ] || { echo "Ubuntu is required, found: $ID"; exit 1; }

APP=/opt/cloudphones
case "${1:-}" in
  --existing-docker)
    APP=/opt/o3go_cloud/.runtime
    docker info >/dev/null
    export NEEDRESTART_MODE=l
    ;;
  "") ;;
  *) echo "Usage: sudo bash setup.sh [--existing-docker]"; exit 1 ;;
esac
export APP

# Phone containers are privileged, so they must not share a host with other services.
if [ "${FORCE:-0}" != 1 ] && [ ! -d "$APP" ] && ss -Hltn | awk '{print $4}' | grep -qE ':(80|443|3306|5432)$'; then
  echo "A web server or database is already running here. Use a separate empty server."
  exit 1
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
export DEBIAN_FRONTEND=noninteractive
if [ "${1:-}" = --existing-docker ]; then
  apt-get install -y --no-install-recommends --no-remove --no-upgrade adb python3 python3-pil python3-boto3 zstd acl tar iptables curl iproute2 xz-utils tcpdump hostapd dnsmasq iw
else
  apt-get update -q
  apt-get install -y -q docker.io adb python3 python3-pil python3-boto3 zstd acl tar iptables curl iproute2 xz-utils tcpdump hostapd dnsmasq iw
  systemctl enable --now docker
fi

bash "$HERE/host-setup.sh"
modprobe tun >/dev/null 2>&1 || true
[ -c /dev/net/tun ] || echo "No /dev/net/tun: deep PCAPdroid mode will not start" >&2

install -d -m 700 "$APP" "$APP"/data
rm -rf "$APP/wifi_assets"
cp -a "$HERE/wifi_assets" "$APP/wifi_assets"
install -m 644 "$HERE"/*.py "$HERE/magisk.rc" "$HERE/index.html" "$HERE/flags.zip" "$HERE/home.apk" "$APP"/
install -m 755 "$HERE/resetprop" "$APP/resetprop"
install -d -m 755 "$APP/vtouch"
install -m 644 "$HERE/vtouch/vtouch.c" "$APP/vtouch/vtouch.c"
for bin in "$HERE"/vtouch/vtouch-*; do
  [ -f "$bin" ] && install -m 755 "$bin" "$APP/vtouch/"
done
python3 "$APP/accounts.py" bootstrap
if [ -d "$HERE/../docs" ]; then
  rm -rf "$APP/knowledge"
  install -d -m 700 "$APP/knowledge"
  while IFS= read -r -d '' doc; do
    rel="${doc#"$HERE/../docs/"}"
    install -d -m 700 "$APP/knowledge/$(dirname "$rel")"
    install -p -m 600 "$doc" "$APP/knowledge/$rel"
  done < <(find "$HERE/../docs" -type f -name '*.md' -print0)
fi
install -d -m 700 "$APP"/proxy

SB=1.14.11
case "$(dpkg --print-architecture)" in
  arm64) SUM=ec4d676f4f92b6f75065eb9b8e5ea9a3f4181d0624ba1517b5bebd4409bf4182 ;;
  amd64) SUM=4ee312005becc6cdb9315508f42238d2908eac62cde895d2000aa278ec7feeec ;;
  *) echo "Unsupported CPU"; exit 1 ;;
esac
FILE="sing-box-$SB-linux-$(dpkg --print-architecture)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fL --retry 3 -o "$TMP/sb.tgz" "https://github.com/SagerNet/sing-box/releases/download/v$SB/$FILE.tar.gz"
echo "$SUM  $TMP/sb.tgz" | sha256sum -c
tar -xzf "$TMP/sb.tgz" -C "$TMP" --no-same-owner "$FILE/sing-box"
install -m 755 "$TMP/$FILE/sing-box" "$APP"/sing-box

if [ "${1:-}" != --existing-docker ]; then
  # systemd-networkd removes routing rules it did not create, which would disable the proxies.
  install -d /etc/systemd/networkd.conf.d
  printf '[Network]\nManageForeignRoutes=no\nManageForeignRoutingPolicyRules=no\n' > /etc/systemd/networkd.conf.d/cloudphones.conf
  if systemctl is-active -q systemd-networkd; then systemctl restart systemd-networkd; fi
fi

# On an existing Docker host a failed phone guard must not block other services.
guard_dependency=RequiredBy=docker.service
if [ "${1:-}" = --existing-docker ]; then guard_dependency=; fi

cat > /etc/systemd/system/cloudphones.service <<EOF
[Unit]
Description=Cloud phones panel
After=docker.service cloudphones-guard.service
Requires=docker.service cloudphones-guard.service

[Service]
Environment=HOME=/root
UMask=0077
EnvironmentFile=-/etc/cloudphones/storage.env
ExecStart=/usr/bin/python3 $APP/panel.py
Restart=on-failure
KillMode=process

[Install]
WantedBy=multi-user.target
EOF

# Block proxied phones before Docker starts them, otherwise they leak the server IP at boot.
cat > /etc/systemd/system/cloudphones-guard.service <<EOF
[Unit]
Description=Cloud phones leak protection
Before=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/bin/python3 $APP/proxies.py boot

[Install]
WantedBy=multi-user.target
$guard_dependency
EOF
cat > /etc/systemd/system/cloudphone-proxy@.service <<EOF
[Unit]
Description=Cloud phone proxy %i
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
ExecStart=$APP/sing-box run -c $APP/proxy/%i.json
ExecStartPost=/usr/bin/python3 $APP/proxies.py attach %i
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now cloudphones-guard
systemctl enable cloudphones
systemctl restart cloudphones
bash "$HERE/stream-setup.sh"

echo "Done. On your PC run:  ssh -L 8200:127.0.0.1:8200 -L 8000:127.0.0.1:18000 root@SERVER_IP"
echo "Then open:             http://127.0.0.1:8200  (button «Поток» uses the 8000 tunnel)"
