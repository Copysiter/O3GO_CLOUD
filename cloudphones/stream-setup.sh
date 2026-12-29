#!/usr/bin/env bash
# Install/update the ws-scrcpy-web stream behind the panel's "Поток" button.
# The caller is cloudphones/setup.sh (root) or a manual sudo bash.
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "Run as root: sudo bash stream-setup.sh"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
STREAM=${APP:-/opt/cloudphones}/stream
DATA=/var/lib/cloudphones-stream
PORT=18000
NODE_VERSION=24.24.0

case "$(dpkg --print-architecture)" in
  arm64) NODE_ARCH=arm64; NODE_SHA=1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31 ;;
  amd64) NODE_ARCH=x64;   NODE_SHA=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17 ;;
  *) echo "Unsupported CPU"; exit 1 ;;
esac

[ -f "$HERE/stream-runtime.tar.xz" ] || { echo "Missing $HERE/stream-runtime.tar.xz"; exit 1; }
[ -f "$HERE/bind-loopback.cjs" ] || { echo "Missing $HERE/bind-loopback.cjs"; exit 1; }

install -d -m 755 "$STREAM" "$STREAM/dependencies"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# Node 24 is required by ws-scrcpy-web. It lives inside the app tree so the
# server's own dependency manager sees it and never tries to fetch another one.
if [ ! -x "$STREAM/node/bin/node" ]; then
  echo "Downloading Node.js $NODE_VERSION ($NODE_ARCH)"
  curl -fL --retry 3 -o "$TMP/node.tar.xz" \
    "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-$NODE_ARCH.tar.xz"
  echo "$NODE_SHA  $TMP/node.tar.xz" | sha256sum -c
  rm -rf "$STREAM/node"
  install -d -m 755 "$STREAM/node"
  tar -xJf "$TMP/node.tar.xz" -C "$STREAM/node" --strip-components=1 --no-same-owner
fi

tar -xJf "$HERE/stream-runtime.tar.xz" -C "$STREAM" --no-same-owner
install -m 644 "$HERE/bind-loopback.cjs" "$STREAM/app/bind-loopback.cjs"
install -m 644 "$HERE/phone.html" "$HERE/phone.js" "$STREAM/app/dist/public/"
install -m 644 "$HERE/stream_health.py" "$STREAM/health.py"

# ws-scrcpy-web deliberately ignores PATH: these are the absolute paths it uses.
install -d -m 755 "$STREAM/dependencies/adb" "$STREAM/dependencies/scrcpy-server"
ln -sfn /usr/bin/adb "$STREAM/dependencies/adb/adb"
install -m 755 "$STREAM/app/assets/scrcpy-server" "$STREAM/dependencies/scrcpy-server/scrcpy-server"
printf '5.0\n' > "$STREAM/dependencies/scrcpy-server/.version"
ln -sfn "$STREAM/node" "$STREAM/dependencies/node"

install -d -m 700 "$DATA"

# Docker publishes each Redroid adbd on 127.0.0.1:<cloudphone.port>.
# ws-scrcpy-web has no Docker discovery, so turn those labels into ADB connections.
cat > "$STREAM/connect-adb.sh" <<'EOF'
#!/bin/sh
for port in $(/usr/bin/docker ps --filter label=cloudphone.port --format '{{.Label "cloudphone.port"}}'); do
  /usr/bin/adb connect "127.0.0.1:$port" >/dev/null 2>&1 || true
done
EOF
chmod 755 "$STREAM/connect-adb.sh"

cat > /etc/systemd/system/ws-scrcpy-web.service <<EOF
[Unit]
Description=Cloud phones video stream (ws-scrcpy-web)
After=network-online.target docker.service cloudphones.service
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=root
WorkingDirectory=$STREAM/app
Environment=HOME=/root
Environment=DATA_ROOT=$DATA
Environment=DEPS_PATH=$STREAM/dependencies
Environment=WS_SCRCPY_NO_BROWSER=1
Environment=WS_SCRCPY_SKIP_BOOT_LATEST=1
Environment=WS_SCRCPY_WEB_PORT=$PORT
ExecStartPre=/usr/bin/python3 $STREAM/health.py configure
ExecStartPre=-/usr/bin/timeout 10 $STREAM/connect-adb.sh
ExecStart=$STREAM/node/bin/node --disable-warning=ExperimentalWarning --require $STREAM/app/bind-loopback.cjs $STREAM/app/dist/index.js
ExecStartPost=/usr/bin/python3 $STREAM/health.py wait
TimeoutStartSec=45
TimeoutStopSec=12
Restart=on-failure
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/cloudphones-video-check.service <<EOF
[Unit]
Description=Check the Cloudphones player and recover a stalled stream
After=ws-scrcpy-web.service

[Service]
Type=oneshot
Environment=WS_SCRCPY_WEB_PORT=$PORT
ExecStart=/usr/bin/python3 $STREAM/health.py check
TimeoutStartSec=20
EOF
cat > /etc/systemd/system/cloudphones-video-check.timer <<EOF
[Unit]
Description=Monitor Cloudphones video

[Timer]
OnBootSec=45s
OnUnitInactiveSec=30s
AccuracySec=3s

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable ws-scrcpy-web.service
systemctl enable --now cloudphones-video-check.timer
if ! systemctl restart ws-scrcpy-web.service; then
  echo "ws-scrcpy-web failed to start:" >&2
  journalctl -u ws-scrcpy-web.service -n 25 --no-pager >&2 || true
  exit 1
fi
echo "Stream is ready on 127.0.0.1:$PORT. Sign in to the panel on port 8200 to start a session."
