#!/usr/bin/env bash
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/open-asl}"
BRANCH="${BRANCH:-main}"
SERVICE_NAME="${SERVICE_NAME:-open-asl}"

# Non-interactive systemd runs have no TTY; avoid pnpm modules-purge prompts.
export CI="${CI:-true}"

cd "$DEPLOY_DIR"
git fetch origin "$BRANCH" --quiet

LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse "origin/$BRANCH")"

if [ "$LOCAL" = "$REMOTE" ]; then
  exit 0
fi

echo "Deploying $LOCAL -> $REMOTE"
git reset --hard "$REMOTE"
pnpm install --frozen-lockfile
pnpm --filter @asl/functions build
sudo systemctl restart "$SERVICE_NAME"

for _ in $(seq 1 30); do
  if systemctl is-active --quiet "$SERVICE_NAME" && curl -fsS http://127.0.0.1:5173/ >/dev/null; then
    echo "Deployed $REMOTE: $SERVICE_NAME is active on :5173"
    exit 0
  fi
  sleep 2
done

echo "ERROR: $SERVICE_NAME did not become ready on :5173" >&2
sudo systemctl status "$SERVICE_NAME" --no-pager || true
exit 1
