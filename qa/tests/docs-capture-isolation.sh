#!/usr/bin/env bash
# Test: docs frame capture never reads the host ~/.pi and never touches a
# shared e2e harness (test-plan #X6, #X8, #E40). See changes: add-end-user-docs,
# add-public-docs-animated-tutorials.
#
# Maintainer-run from a repo checkout (needs docker + git-lfs); NOT in the VM
# run-all.sh list. SKIP (exit 0) without docker.
set -euo pipefail
echo "=== Test: docs capture isolation ==="

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PKG="$REPO/packages/docs-site"
command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1 || { echo "SKIP: docker unavailable"; exit 0; }

# Capture promotes into the committed tree; put it back afterwards.
BACKUP="$(mktemp -d)"
[ -d "$PKG/frames" ] && cp -R "$PKG/frames" "$BACKUP/frames"
FAKE_HOME="$(mktemp -d)"
STARTED_E2E=0
START_MARK="$(mktemp)"
cleanup() {
  rm -rf "$PKG/frames"
  [ -d "$BACKUP/frames" ] && cp -R "$BACKUP/frames" "$PKG/frames"
  chmod -R u+rwx "$FAKE_HOME" 2>/dev/null || true
  if [ "$STARTED_E2E" = "1" ]; then (cd "$REPO" && docker/test-down.sh >/dev/null 2>&1 || true); fi
}
trap cleanup EXIT

# ── X8 precondition: an e2e harness running for this worktree ────────────
cd "$REPO"
if ! { [ -f .pi-test-harness.json ] && [ -n "$(docker ps -q --filter "publish=$(node -p 'require("./.pi-test-harness.json").dashboardPort')")" ]; }; then
  echo "starting the worktree e2e harness"
  PI_E2E_SEED=1 docker/test-up.sh -d --build >/dev/null
  STARTED_E2E=1
fi
E2E_PORT="$(node -p 'require("./.pi-test-harness.json").dashboardPort')"
for _ in $(seq 1 90); do curl -sf "http://127.0.0.1:$E2E_PORT/api/health" >/dev/null && break; sleep 2; done
E2E_C="$(docker ps --filter "publish=$E2E_PORT" --format '{{.Names}}' | head -1)"
snapshot() { docker exec "$E2E_C" sh -lc 'find /home/pi/.pi/agent/sessions -name "*.jsonl" -exec sha256sum {} \; | sort'; }
BEFORE="$(snapshot)"
[ -n "$BEFORE" ] || { echo "FAIL: e2e harness store is empty — cannot prove it stays unchanged"; exit 1; }

# ── X6: an unreadable host ~/.pi ──────────────────────────────────────────
mkdir -p "$FAKE_HOME/.pi/agent/sessions"
echo '{"type":"session","id":"HOST-SECRET"}' > "$FAKE_HOME/.pi/agent/sessions/secret.jsonl"
chmod 000 "$FAKE_HOME/.pi/agent/sessions" "$FAKE_HOME/.pi"
LOG="$(mktemp)"
set +e
REAL_HOME="$HOME"
HOME="$FAKE_HOME" DOCKER_CONFIG="${DOCKER_CONFIG:-$REAL_HOME/.docker}" \
  PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$REAL_HOME/Library/Caches/ms-playwright}" \
  node "$PKG/capture/run.mjs" >"$LOG" 2>&1
STATUS=$?
set -e
echo "capture exit: $STATUS"

if grep -qE "EACCES.*\.pi|permission denied.*\.pi" "$LOG"; then
  echo "FAIL (#X6): capture tried to read the host ~/.pi"; grep -E "EACCES|permission denied" "$LOG" | head -5; exit 1
fi
if grep -q "HOST-SECRET" "$LOG"; then echo "FAIL (#X6): host session content reached the run"; exit 1; fi
[ "$STATUS" = "0" ] || { echo "FAIL: capture failed for a non-~/.pi reason (see $LOG)"; tail -20 "$LOG"; exit 1; }
echo "PASS (#X6): no host ~/.pi access"

# ── E40: frames were written (the run promoted a manifest and at least one frame) ──
[ -f "$PKG/frames/manifest.json" ] && [ "$PKG/frames/manifest.json" -nt "$START_MARK" ] \
  || { echo "FAIL (#E40): capture wrote no frames/manifest.json"; exit 1; }
[ -n "$(find "$PKG/frames" -name '*.html' -newer "$START_MARK" | head -1)" ] \
  || { echo "FAIL (#E40): capture wrote no frame files"; exit 1; }
echo "PASS (#E40): frames written"

# ── X8: the shared e2e harness is untouched and still running ─────────────
AFTER="$(snapshot)"
[ "$BEFORE" = "$AFTER" ] || { echo "FAIL (#X8): e2e harness session store changed"; diff <(echo "$BEFORE") <(echo "$AFTER") | head; exit 1; }
docker ps --format '{{.Names}}' | grep -qx "$E2E_C" || { echo "FAIL (#X8): e2e harness container was torn down"; exit 1; }
echo "PASS (#X8): shared e2e harness unchanged and running"
