#!/usr/bin/env bash
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/open-asl}"
BRANCH="${BRANCH:-main}"
SERVICE_NAME="${SERVICE_NAME:-open-asl}"

# Non-interactive systemd runs have no TTY; avoid pnpm modules-purge prompts.
export CI="${CI:-true}"

cd "$DEPLOY_DIR"
git fetch origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH" --quiet

LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse "origin/$BRANCH")"
DEPLOYED="$(cat "$DEPLOY_DIR/.deployed-sha" 2>/dev/null || true)"
CHANGED=0

if [ "$LOCAL" != "$REMOTE" ]; then
  echo "Deploying open-asl $LOCAL -> $REMOTE"
  git reset --hard "$REMOTE"
  CHANGED=1
elif [ "$DEPLOYED" != "$REMOTE" ]; then
  echo "Rebuilding open-asl $REMOTE (last deployed: ${DEPLOYED:-none})"
  CHANGED=1
fi

SCENARIOS_DIR="$DEPLOY_DIR/scenarios-local"
SCENARIOS_BRANCH="${SCENARIOS_BRANCH:-main}"
if [ -d "$SCENARIOS_DIR/.git" ]; then
  git -C "$SCENARIOS_DIR" fetch origin "+refs/heads/$SCENARIOS_BRANCH:refs/remotes/origin/$SCENARIOS_BRANCH" --quiet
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
pnpm --filter @asl/web build
touch "$DEPLOY_DIR/.serve-prebuilt"

# Snapshot live emulator state before restarting: systemd + concurrently -k sends
# multiple signals during stop, which aborts Firebase's --export-on-exit handler.
if systemctl is-active --quiet "$SERVICE_NAME"; then
  pnpm exec firebase emulators:export -f --project demo-asl-web "$DEPLOY_DIR/.emulator-data" || true
fi

sudo systemctl restart "$SERVICE_NAME"

for _ in $(seq 1 30); do
  if systemctl is-active --quiet "$SERVICE_NAME" && curl -fsS http://127.0.0.1:5173/ >/dev/null; then
    # Keep Firestore releases/rules in sync with runtime-archive/manifest.json so active
    # hotseat/computer matches from older runtimes can migrate cleanly without failing runtimeOk().
    RUNTIME_ID="$(node -e "console.log(JSON.parse(require('fs').readFileSync('$DEPLOY_DIR/runtime-archive/manifest.json','utf8')).currentId)")"
    for _ in $(seq 1 15); do
      if curl -fsS -X PATCH "http://127.0.0.1:8080/v1/projects/demo-asl-web/databases/(default)/documents/releases/rules" \
        -H "Authorization: Bearer owner" \
        -H "Content-Type: application/json" \
        -d "{\"fields\":{\"runtimeId\":{\"stringValue\":\"$RUNTIME_ID\"}}}" >/dev/null 2>&1; then
        break
      fi
      sleep 1
    done
    printf '%s\n' "$REMOTE" > "$DEPLOY_DIR/.deployed-sha"
    echo "Deployed $REMOTE: $SERVICE_NAME is active on :5173 (runtime $RUNTIME_ID)"
    exit 0
  fi
  sleep 2
done

echo "ERROR: $SERVICE_NAME did not become ready on :5173" >&2
sudo systemctl status "$SERVICE_NAME" --no-pager || true
exit 1
