#!/usr/bin/env bash
# Piで実行。前提: このフォルダーに .env があり、Node 22以上とtailscaleが入っている。
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=$PWD; UNIT=$HOME/.config/systemd/user/webproxy.service; PORT=8787; FUNNEL_PORT=${FUNNEL_PORT:-443}
NODE=${NODE:-$(command -v node)} || { echo 'Node 22以上を入れてください'; exit 1; }
[ "$("$NODE" -p 'process.versions.node.split(".")[0]')" -ge 22 ] || { echo "Nodeが古い: $("$NODE" -v)"; exit 1; }
[ -f .env ] || { echo '.env がない'; exit 1; }
chmod 600 .env
if [ -e "$UNIT" ]; then read -rp "$UNIT を上書きする? [y/N] " a; [ "$a" = y ] || exit 1; fi
mkdir -p "$(dirname "$UNIT")"
cat > "$UNIT" <<U
[Unit]
Description=webproxy
After=network-online.target
[Service]
WorkingDirectory=$DIR
Environment=ROLE=pi PORT=$PORT BIND=127.0.0.1 CACHE_MB=384
EnvironmentFile=$DIR/.env
ExecStart=$NODE src/main.js
Restart=always
RestartSec=3
MemoryMax=1200M
NoNewPrivileges=yes
[Install]
WantedBy=default.target
U
systemctl --user daemon-reload
systemctl --user enable webproxy
systemctl --user restart webproxy
loginctl enable-linger "$USER" 2>/dev/null || echo "再起動後も動かすには: sudo loginctl enable-linger $USER"
sleep 2; curl -fsS "http://127.0.0.1:$PORT/_/health"; echo
# 既存のFunnel/Serve設定は壊さない。使用中のポートなら中止する。
if tailscale serve status --json 2>/dev/null | grep -q "\"$FUNNEL_PORT\""; then
  echo "ポート$FUNNEL_PORT は使用中。FUNNEL_PORT=8443 か 10000 を指定する。"; tailscale serve status; exit 1
fi
sudo tailscale funnel --bg --https="$FUNNEL_PORT" "$PORT"
tailscale funnel status
