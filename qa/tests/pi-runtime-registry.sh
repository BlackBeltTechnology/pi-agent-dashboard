#!/usr/bin/env bash
# Test: pi install registry — one path derives both runtime entries (Linux/macOS)
# test-plan #X5. Real npm global (nvm-aware) and a symlinked bin: add each by
# folder and by bin path (both entries derived). A separate, undiscovered copy
# of pi is registered and selected; after a VERIFIED server restart (new PID)
# its registry row and both canonical pins survive. A folder with no pi is
# rejected. Control requests go through `pi-dashboard api` (mints local
# proof; a bare POST is refused by the strict `requireLocalProof` default).
# Needs the server from 02-server-start.sh.
# See change: pi-runtime-install-registry.
set -euo pipefail

echo "=== Test: pi install registry (Linux/macOS) ==="

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

PORT="${PI_DASHBOARD_PORT:-8000}"
PKG="@earendil-works/pi-coding-agent"
api() { pi-dashboard api "$@" --port "$PORT" 2>/dev/null || true; }
# One JSON field from stdin; empty on parse failure.
field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=process.argv[1].split(".").reduce((o,k)=>o?.[k],JSON.parse(s));process.stdout.write(v==null?"":String(v))}catch{}})' "$1"; }
realp() { node -e 'process.stdout.write(require("fs").realpathSync(process.argv[1]))' "$1"; }
add() { api POST /api/pi/installs --data "{\"path\":\"$1\"}"; }

PID_BEFORE=$(api GET /api/health | field pid)
[ -n "$PID_BEFORE" ] || { echo "FAIL: Server not running on :$PORT"; exit 1; }

npm install -g "$PKG" >/dev/null 2>&1
PKG_DIR="$(npm root -g)/$PKG"
BIN_PI="$(npm prefix -g)/bin/pi"
[ -f "$PKG_DIR/dist/cli.js" ] || { echo "FAIL: npm global pi not found at $PKG_DIR"; exit 1; }

WORK=$(mktemp -d)
trap 'api POST /api/pi/runtime --data "{\"spawn\":null,\"module\":null}" >/dev/null; rm -rf "$WORK"' EXIT
ln -s "$PKG_DIR/dist/cli.js" "$WORK/pi"           # hand-made symlinked bin

for INPUT in "$PKG_DIR" "$BIN_PI" "$WORK/pi"; do
  RES=$(add "$INPUT")
  SPAWN=$(printf '%s' "$RES" | field data.added.spawnEntry)
  MODULE=$(printf '%s' "$RES" | field data.added.moduleEntry)
  [ "$SPAWN" = "$(realp "$PKG_DIR")/dist/cli.js" ] || { echo "FAIL: $INPUT → spawnEntry '$SPAWN' ($RES)"; exit 1; }
  [ "$MODULE" = "$(realp "$PKG_DIR")/dist/index.js" ] || { echo "FAIL: $INPUT → moduleEntry '$MODULE'"; exit 1; }
  echo "  ok: $INPUT → $SPAWN"
done

mkdir "$WORK/empty"
# A refusal's body goes to stderr (`pi-dashboard api` exits 1 on non-2xx).
REFUSAL=$(pi-dashboard api POST /api/pi/installs --data "{\"path\":\"$WORK/empty\"}" --port "$PORT" 2>&1 || true)
printf '%s' "$REFUSAL" | grep -q "No pi found there" || { echo "FAIL: empty folder → '$REFUSAL'"; exit 1; }

# A copy no enumerated location probes: it must land in the registry itself.
cp -R "$PKG_DIR" "$WORK/pi-copy"
COPY=$(realp "$WORK/pi-copy")
ID=$(add "$COPY" | field data.added.id)
[ -n "$ID" ] || { echo "FAIL: the undiscovered copy was not registered"; exit 1; }
[ "$(api POST /api/pi/runtime --data "{\"spawn\":\"$ID\",\"module\":\"$ID\"}" | field success)" = "true" ] \
  || { echo "FAIL: selecting the registered copy was refused"; exit 1; }

api POST /api/restart >/dev/null
PID_AFTER=""
for _ in $(seq 1 60); do
  sleep 2
  PID_AFTER=$(api GET /api/health | field pid)
  [ -n "$PID_AFTER" ] && [ "$PID_AFTER" != "$PID_BEFORE" ] && break
done
[ -n "$PID_AFTER" ] && [ "$PID_AFTER" != "$PID_BEFORE" ] || { echo "FAIL: server did not restart (pid $PID_BEFORE → '$PID_AFTER')"; exit 1; }

STATE=$(api GET /api/pi/installs)
[ "$(printf '%s' "$STATE" | field data.spawn.path)" = "$COPY/dist/cli.js" ] || { echo "FAIL: spawn pin lost after restart"; exit 1; }
[ "$(printf '%s' "$STATE" | field data.module.path)" = "$COPY/dist/index.js" ] || { echo "FAIL: module pin lost after restart"; exit 1; }
printf '%s' "$STATE" | grep -q "\"id\":\"$ID\"" || { echo "FAIL: registry row $ID lost after restart"; exit 1; }
api DELETE "/api/pi/installs/$ID" >/dev/null

echo "PASS: pi install registry derives both entries and survives a restart"
