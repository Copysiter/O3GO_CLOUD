#!/usr/bin/env bash
# Install or refresh the Android bootstrap on an already provisioned Ubuntu host.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
: "${APP:?Set APP to the Cloudphones runtime directory}"
HERE="$(cd "$(dirname "$0")" && pwd)"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l

# Ubuntu's linux-image-virtual omits linux-modules-extra. Track the same
# kernel ABI without forcing an unrelated upgrade during deployment.
if dpkg-query -W -f='${Status}' linux-image-virtual 2>/dev/null | grep -q 'install ok installed' &&
   ! dpkg-query -W -f='${Status}' linux-image-generic 2>/dev/null | grep -q 'install ok installed'; then
  version=$(dpkg-query -W -f='${Version}' linux-image-virtual)
  if apt-cache show "linux-image-generic=$version" >/dev/null 2>&1; then
    apt-get install -y --no-install-recommends --no-upgrade --no-remove "linux-image-generic=$version"
  else
    echo "No matching linux-image-generic=$version in APT. Will check Binder at boot." >&2
  fi
fi

install -d -m 700 "$APP"
install -m 644 "$HERE/host_health.py" "$APP/host_health.py"
echo 'options binder_linux devices=binder,hwbinder,vndbinder' > /etc/modprobe.d/cloudphones.conf
# The Wi-Fi layer creates mac80211_hwsim radios inside each container and
# uses legacy iptables inside the container netns.  The tables are kernel
# modules; without them netd cannot finish booting a newly created phone.
cat > /etc/modules-load.d/cloudphones.conf <<'EOF'
binder_linux
mac80211_hwsim
ccm
iptable_filter
iptable_nat
iptable_mangle
iptable_raw
iptable_security
ip6table_filter
ip6table_nat
ip6table_mangle
ip6table_raw
ip6table_security
EOF
systemctl restart systemd-modules-load.service 2>/dev/null || true
# hostapd/dnsmasq are started per phone in the container netns by wifi.py;
# their package default daemons must not run on the host.
systemctl disable --now dnsmasq.service hostapd.service 2>/dev/null || true
# Ubuntu 24.04 exposes binder through binderfs. The devices= module option
# alone does not create /dev/binder on this kernel.
cat > /etc/systemd/system/dev-binderfs.mount <<'EOF'
[Unit]
Description=Binder filesystem for Redroid
Before=docker.service
After=systemd-remount-fs.service systemd-modules-load.service

[Mount]
What=binder
Where=/dev/binderfs
Type=binder
Options=defaults

[Install]
WantedBy=multi-user.target docker.service
EOF

# ADB should outlive individual checks, video restarts and panel updates.
cat > /etc/systemd/system/cloudphones-adb.service <<'EOF'
[Unit]
Description=Cloudphones local Android Debug Bridge
Before=cloudphones.service ws-scrcpy-web.service

[Service]
Type=oneshot
RemainAfterExit=yes
Environment=HOME=/root
ExecStart=/usr/bin/adb start-server
TimeoutStartSec=20

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/cloudphones-host.service <<EOF
[Unit]
Description=Check and recover the Cloudphones Android host
After=docker.service cloudphones-adb.service dev-binderfs.mount network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=HOME=/root DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
ExecStart=/usr/bin/python3 $APP/host_health.py
EOF

cat > /etc/systemd/system/cloudphones-host.timer <<'EOF'
[Unit]
Description=Repeat Android host checks and retry recovery

[Timer]
OnBootSec=10s
OnUnitInactiveSec=60s
AccuracySec=3s

[Install]
WantedBy=timers.target
EOF

# Leave the panel and other Docker workloads available if Binder fails.
install -d -m 755 /etc/systemd/system/cloudphones.service.d
cat > /etc/systemd/system/cloudphones.service.d/host.conf <<'EOF'
[Unit]
Wants=cloudphones-host.service cloudphones-adb.service

[Service]
Environment=CP_HOST_STATUS=/run/cloudphones-host.status
EOF

systemctl daemon-reload
systemctl enable dev-binderfs.mount
systemctl enable --now cloudphones-adb.service cloudphones-host.timer
systemctl start cloudphones-host.service
