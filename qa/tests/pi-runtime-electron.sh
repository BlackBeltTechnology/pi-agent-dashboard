#!/usr/bin/env bash
# Test: Built-in default under Electron (macOS packaged app)
# test-plan #X6. Packaged app with the bundled pi plus a user-added npm global
# pi: select the added pi → the bundled-app server resolves it; select
# Built-in → resolution returns to the bundled pi inside the .app Resources.
# Usage: pi-runtime-electron.sh [path/to/PI-Dashboard.app]
# Launch pattern mirrors 09-electron-mac-launch.sh (direct exec, never `open`).
# See change: pi-runtime-install-registry.
set -euo pipefail

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

APP="${1:-}"
if [ -z "$APP" ]; then
  for cand in "$(pwd)/packages/electron/out/PI-Dashboard-darwin-"*/PI-Dashboard.app; do
    if [ -d "$cand" ]; then APP="$cand"; break; fi
  done
fi
if [ -z "$APP" ] || [ ! -d "$APP" ]; then
  echo "SKIP: .app missing — run 'npm run make' first or pass path as \$1"
  exit 0
fi
BIN="$APP/Contents/MacOS/pi-dashboard"
[ -f "$BIN" ] || { echo "FAIL: no executable at $BIN"; exit 1; }

echo "=== Test: pi runtime selection under Electron ==="
BASE="http://localhost:8000"
PKG="@earendil-works/pi-coding-agent"
# Control requests need local proof (strict `requireLocalProof` default): use the CLI.
command -v pi-dashboard >/dev/null 2>&1 || { echo "SKIP: pi-dashboard CLI not on PATH (needed to mint local proof)"; exit 0; }
api() { pi-dashboard api "$@" --port 8000 2>/dev/null || true; }

npm install -g "$PKG" >/dev/null 2>&1
GLOBAL_PKG="$(npm root -g)/$PKG"
[ -f "$GLOBAL_PKG/dist/cli.js" ] || { echo "FAIL: npm global pi missing at $GLOBAL_PKG"; exit 1; }

LOG="/tmp/pi-runtime-electron-$$.log"
"$BIN" --disable-gpu >"$LOG" 2>&1 &
PID=$!
cleanup() {
  api POST /api/pi/runtime --data '{"spawn":null,"module":null}' >/dev/null
  pkill -P "$PID" 2>/dev/null || true
  kill "$PID" 2>/dev/null || true
}
trap cleanup EXIT

DEADLINE=$((SECONDS + 300))
until curl -sf --connect-timeout 2 --max-time 5 "$BASE/api/health" >/dev/null 2>&1; do
  kill -0 "$PID" 2>/dev/null || { echo "FAIL: Electron exited early"; tail -60 "$LOG"; exit 1; }
  [ $SECONDS -lt $DEADLINE ] || { echo "FAIL: /api/health not up within 300s"; tail -60 "$LOG"; exit 1; }
  sleep 2
done

field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=process.argv[1].split(".").reduce((o,k)=>o?.[k],JSON.parse(s));process.stdout.write(v==null?"":String(v))}catch{}})' "$1"; }
post() { api POST "$1" --data "$2"; }

ID=$(post /api/pi/installs "{\"path\":\"$GLOBAL_PKG\"}" | field data.added.id)
[ -n "$ID" ] || ID="$GLOBAL_PKG"   # already found on this computer → select by path
[ "$(post /api/pi/runtime "{\"spawn\":\"$ID\",\"module\":\"$ID\"}" | field success)" = "true" ] \
  || { echo "FAIL: selecting the added pi was refused"; exit 1; }
SPAWN=$(api GET /api/pi/installs | field data.spawn.path)
case "$SPAWN" in "$GLOBAL_PKG"/*|*/node_modules/$PKG/dist/cli.js) ;; *) echo "FAIL: added pi not resolved (spawn=$SPAWN)"; exit 1 ;; esac
case "$SPAWN" in "$APP"/*) echo "FAIL: still resolving inside the bundle ($SPAWN)"; exit 1 ;; esac
echo "  ✓ added pi resolved: $SPAWN"

[ "$(post /api/pi/runtime '{"spawn":null,"module":null}' | field success)" = "true" ] \
  || { echo "FAIL: selecting Built-in was refused"; exit 1; }
SPAWN=$(api GET /api/pi/installs | field data.spawn.path)
case "$SPAWN" in "$APP/Contents/Resources/"*) ;; *) echo "FAIL: Built-in did not return to the bundled pi (spawn=$SPAWN)"; exit 1 ;; esac
echo "  ✓ Built-in resolves inside Resources: $SPAWN"

echo "PASS: pi runtime selection under Electron"
