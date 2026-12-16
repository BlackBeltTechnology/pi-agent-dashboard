#!/usr/bin/env bash
# Test: pi install registry — one path derives both runtime entries (Linux/macOS)
# test-plan #X5. Real npm global, nvm and symlinked-bin installs: add each by
# folder and by bin path, select, restart the server; each resolves both
# entries and survives the restart; a folder with no pi is rejected.
# Needs the server from 02-server-start.sh on :8000.
# See change: pi-runtime-install-registry.
set -euo pipefail

echo "=== Test: pi install registry (Linux/macOS) ==="

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

BASE="${PI_DASHBOARD_URL:-http://localhost:8000}"
PKG="@earendil-works/pi-coding-agent"

HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/health" 2>/dev/null || echo "000")
if [ "$HTTP_CODE" != "200" ]; then
  echo "FAIL: Server not running (health returned $HTTP_CODE)"
  exit 1
fi

# Real npm-global install (under nvm when present, so the nvm layout is covered).
npm install -g "$PKG" >/dev/null 2>&1
GLOBAL_ROOT=$(npm root -g)
PKG_DIR="$GLOBAL_ROOT/$PKG"
BIN_PI="$(npm prefix -g)/bin/pi"
[ -f "$PKG_DIR/dist/cli.js" ] || { echo "FAIL: npm global pi not found at $PKG_DIR"; exit 1; }

# A symlinked bin outside npm's prefix (hand-made ~/bin/pi → cli.js).
LINK_DIR=$(mktemp -d)
ln -s "$PKG_DIR/dist/cli.js" "$LINK_DIR/pi"

# One JSON field from stdin; empty on parse failure.
field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=process.argv[1].split(".").reduce((o,k)=>o?.[k],JSON.parse(s));process.stdout.write(v==null?"":String(v))}catch{}})' "$1"; }

add() { curl -s -X POST "$BASE/api/pi/installs" -H 'Content-Type: application/json' -d "{\"path\":\"$1\"}"; }

for INPUT in "$PKG_DIR" "$BIN_PI" "$LINK_DIR/pi"; do
  RES=$(add "$INPUT")
  SPAWN=$(printf '%s' "$RES" | field data.added.spawnEntry)
  MODULE=$(printf '%s' "$RES" | field data.added.moduleEntry)
  case "$SPAWN" in */dist/cli.js) ;; *) echo "FAIL: $INPUT → spawnEntry '$SPAWN' ($RES)"; exit 1 ;; esac
  case "$MODULE" in */dist/index.js) ;; *) echo "FAIL: $INPUT → moduleEntry '$MODULE'"; exit 1 ;; esac
  echo "  ok: $INPUT → $SPAWN"
done

# A folder with no pi is rejected with the short reason.
EMPTY=$(mktemp -d)
REASON=$(add "$EMPTY" | field error)
[ "$REASON" = "No pi found there" ] || { echo "FAIL: empty folder → '$REASON'"; exit 1; }

# Select by folder (both lanes), restart, and read the pins back.
SEL=$(curl -s -X POST "$BASE/api/pi/runtime" -H 'Content-Type: application/json' \
  -d "{\"spawn\":\"$PKG_DIR\",\"module\":\"$PKG_DIR\"}" | field success)
[ "$SEL" = "true" ] || { echo "FAIL: selection was refused"; exit 1; }

curl -s -X POST "$BASE/api/restart" >/dev/null || true
for _ in $(seq 1 60); do
  sleep 2
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/health" 2>/dev/null || echo 000)" = "200" ] && break
done

STATE=$(curl -s "$BASE/api/pi/installs")
SPAWN_PATH=$(printf '%s' "$STATE" | field data.spawn.path)
MODULE_PATH=$(printf '%s' "$STATE" | field data.module.path)
case "$SPAWN_PATH" in */dist/cli.js) ;; *) echo "FAIL: after restart spawn='$SPAWN_PATH'"; exit 1 ;; esac
case "$MODULE_PATH" in */dist/index.js) ;; *) echo "FAIL: after restart module='$MODULE_PATH'"; exit 1 ;; esac

# Back to Built-in so later tests run on the bundled pi.
curl -s -X POST "$BASE/api/pi/runtime" -H 'Content-Type: application/json' -d '{"spawn":null,"module":null}' >/dev/null
rm -rf "$LINK_DIR" "$EMPTY"

echo "PASS: pi install registry derives both entries and survives a restart"
