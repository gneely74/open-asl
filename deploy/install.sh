#!/usr/bin/env bash
set -euo pipefail

# Run this once on the .210 server from inside your open-asl checkout:
#   ./deploy/install.sh

if [ "${EUID}" -eq 0 ]; then
  echo "Run as your normal user (not root); this script uses sudo only where needed." >&2
  exit 1
fi

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="$(id -un)"
RUNTIME_PATH="$PATH"

install_unit() {
  local src="$1"
  local dst="/etc/systemd/system/$(basename "$src")"
  sed \
    -e "s|^User=.*|User=${RUN_USER}|" \
    -e "s|/opt/open-asl|${REPO_DIR}|g" \
    -e "s|^Environment=PATH=.*|Environment=PATH=${RUNTIME_PATH}|" \
    "$src" | sudo tee "$dst" >/dev/null
}

chmod +x "$REPO_DIR/deploy/update.sh"
install_unit "$REPO_DIR/deploy/open-asl.service"
install_unit "$REPO_DIR/deploy/open-asl-deploy.service"
sudo cp "$REPO_DIR/deploy/open-asl-deploy.timer" /etc/systemd/system/open-asl-deploy.timer

printf '%s ALL=(root) NOPASSWD: /usr/bin/systemctl restart open-asl, /usr/bin/systemctl status open-asl *\n' "$RUN_USER" \
  | sudo tee /etc/sudoers.d/open-asl-deploy >/dev/null
sudo chmod 440 /etc/sudoers.d/open-asl-deploy

sudo systemctl daemon-reload
sudo systemctl enable --now open-asl.service open-asl-deploy.timer

echo "Installed open-asl.service and open-asl-deploy.timer for user '$RUN_USER' in '$REPO_DIR'."
echo "Check logs with: journalctl -u open-asl -u open-asl-deploy -f"
