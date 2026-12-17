#!/usr/bin/env sh
# Installs/updates the AI bridge on the VPS host. Idempotent.
#   sudo sh ai-bridge/install.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p /opt/homehold-ai-bridge /run/homehold-ai /var/lib/homehold-ai
install -m 0755 "$here/bridge.mjs" /opt/homehold-ai-bridge/bridge.mjs
# node may live outside systemd's PATH (nvm): pin its absolute path. Re-run
# this script after switching Node versions.
node_bin=$(command -v node) || { echo "node not found in PATH" >&2; exit 1; }
node_bin=$(readlink -f "$node_bin")
sed -e "s#@NODE@#$node_bin#" -e "s#@NODE_DIR@#$(dirname "$node_bin")#" \
  "$here/homehold-ai-bridge.service" > /etc/systemd/system/homehold-ai-bridge.service
# /run is tmpfs: recreate the socket dir on boot before Docker starts.
echo 'd /run/homehold-ai 0750 root root -' > /etc/tmpfiles.d/homehold-ai.conf
systemctl daemon-reload
systemctl enable --now homehold-ai-bridge
systemctl restart homehold-ai-bridge
sleep 1
curl -s --unix-socket /run/homehold-ai/bridge.sock http://x/health && echo
