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
CHANGED=0

if [ "$LOCAL" != "$REMOTE" ]; then
  echo "Deploying open-asl $LOCAL -> $REMOTE"
  git reset --hard "$REMOTE"
  CHANGED=1
fi

SCENARIOS_DIR="$DEPLOY_DIR/scenarios-local"
SCENARIOS_BRANCH="${SCENARIOS_BRANCH:-main}"
if [ -d "$SCENARIOS_DIR/.git" ]; then
  git -C "$SCENARIOS_DIR" fetch origin "$SCENARIOS_BRANCH" --quiet
  SLOCAL="$(git -C "$SCENARIOS_DIR" rev-parse HEAD)"
  SREMOTE="$(git -C "$SCENARIOS_DIR" rev-parse "origin/$SCENARIOS_BRANCH")"
  if [ "$SLOCAL" != "$SREMOTE" ]; then
    echo "Deploying scenarios-local $SLOCAL -> $SREMOTE"
    git -C "$SCENARIOS_DIR" reset --hard "$SREMOTE"
    CHANGED=1
  fi
fi

if [ "$CHANGED" -eq 0 ]; then
  exit 0
fi

pnpm install --frozen-lockfile
pnpm --filter @asl/functions build

# Snapshot live emulator state before restarting: systemd + concurrently -k sends
# multiple signals during stop, which aborts Firebase's --export-on-exit handler.
if systemctl is-active --quiet "$SERVICE_NAME"; then
  pnpm exec firebase emulators:export -f --project demo-asl-web "$DEPLOY_DIR/.emulator-data" || true
fi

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
