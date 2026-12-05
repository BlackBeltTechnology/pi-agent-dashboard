#!/usr/bin/env bash
# L2 smoke: the default tier-3 port pool opens NOTHING until a mint needs it
# (change: enable-remote-preview-origins-by-default, task 7.2, test-plan #RE14).
#
# With no `liveServer.previewOrigins` block the pool defaults to 18600-18699, but
# listeners are lazy (one per live capability, bound to the configured host):
#   boot            zero listeners in 18600-18699, loopback bind AND wildcard bind
#   loopback bind   after a mint: still zero (a loopback bind exposes nothing)
#   wildcard bind   after a LAN-IP mint (network principal, tier 3): exactly one
#                   listener in the range, on the configured wildcard host;
#                   gone again once the capability ends
#
# The capability here ends by removing its target (`DELETE /api/live-server/<id>`
# revokes every capability of the target, closing the pool listener) — the same
# close path as idle expiry, without waiting 30 minutes.
#
# Needs a non-loopback IPv4 interface for the wildcard half (SKIP note otherwise;
# the boot + loopback halves still run) and lsof or ss to list sockets.
# Isolation: temp HOME, non-8000 ports. Override the launcher with PI_DASHBOARD_CMD
# and the ports with QA_PORT / QA_PI_PORT. Windows twin: 72-preview-pool-lazy-listeners.ps1.
#
# See change: enable-remote-preview-origins-by-default.
set -euo pipefail

echo "=== Test: lazy tier-3 pool listeners (RE14) ==="

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

PORT="${QA_PORT:-18331}"
PI_PORT="${QA_PI_PORT:-19331}"
POOL_FROM=18600
POOL_TO=18699
read -r -a DASH <<<"${PI_DASHBOARD_CMD:-pi-dashboard}"

# Socket lister: lsof, else ss. Neither → nothing to assert against.
if command -v lsof >/dev/null 2>&1; then
  LISTER=lsof
elif command -v ss >/dev/null 2>&1; then
  LISTER=ss
else
  echo "SKIP: neither lsof nor ss available, cannot list listening sockets"
  exit 0
fi

# "<addr>:<port>" per listening socket in the pool range, deduplicated.
pool_listeners() {
  if [ "$LISTER" = lsof ]; then
    lsof -nP -iTCP:"${POOL_FROM}-${POOL_TO}" -sTCP:LISTEN -Fn 2>/dev/null | sed -n 's/^n//p' | sort -u
  else
    ss -Hltn 2>/dev/null | awk '{print $4}' | awk -F: -v lo="$POOL_FROM" -v hi="$POOL_TO" '$NF >= lo && $NF <= hi' | sort -u
  fi
}

# First non-loopback, non-link-local IPv4 address (empty when none).
lan_ip() {
  node -e '
    const os = require("os");
    for (const list of Object.values(os.networkInterfaces()))
      for (const a of list || [])
        if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) { console.log(a.address); process.exit(0); }
  '
}

WORKDIR="$(mktemp -d)"
QA_HOME="$WORKDIR/home"
UP_PID=""
fail() { echo "FAIL: $*" >&2; exit 1; }
stop_dash() { HOME="$QA_HOME" "${DASH[@]}" stop >/dev/null 2>&1 || true; }
cleanup() {
  stop_dash
  [ -n "$UP_PID" ] && kill "$UP_PID" 2>/dev/null || true
  rm -rf "$WORKDIR"
}
trap cleanup EXIT

# `jq` is not guaranteed on every QA image; node always is.
jnode() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{let j;try{j=JSON.parse(s)}catch{process.exit(2)}process.stdout.write(String($1))})"; }

# boot <config-json>
boot() {
  stop_dash
  sleep 1
  rm -rf "$QA_HOME"
  mkdir -p "$QA_HOME/.pi/dashboard"
  printf '%s' "$1" >"$QA_HOME/.pi/dashboard/config.json"
  env HOME="$QA_HOME" "${DASH[@]}" start --port "$PORT" --pi-port "$PI_PORT" --no-tunnel >"$WORKDIR/start.log" 2>&1 &
  local waited=0
  while [ $waited -lt 60 ]; do
    curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1 && return 0
    sleep 1
    waited=$((waited + 1))
  done
  cat "$WORKDIR/start.log" >&2
  fail "server did not become healthy on :$PORT"
}

expect_none() { # <label>
  local got
  got="$(pool_listeners)"
  [ -z "$got" ] || fail "$1: expected zero listeners in ${POOL_FROM}-${POOL_TO}, got: $got"
  echo "OK: $1 — zero listeners in ${POOL_FROM}-${POOL_TO}"
}

# A loopback upstream for the preview target (the live-server gate only accepts loopback targets).
UP_PORT="${QA_UPSTREAM_PORT:-18332}"
node -e 'require("http").createServer((q,r)=>{r.setHeader("content-type","text/html");r.end("<h1>up</h1>")}).listen(+process.argv[1],"127.0.0.1")' "$UP_PORT" &
UP_PID=$!
sleep 1

# ---------------------------------------------------------------- loopback bind
echo "--- loopback bind: boot, then a mint ---"
boot '{"bindHost":"127.0.0.1"}'
expect_none "loopback bind, boot"

api() { # <method> <path> [json]  — `pi-dashboard api` mints local proof
  if [ $# -ge 3 ]; then
    env HOME="$QA_HOME" "${DASH[@]}" api "$1" "$2" --port "$PORT" --data "$3"
  else
    env HOME="$QA_HOME" "${DASH[@]}" api "$1" "$2" --port "$PORT"
  fi
}
TARGET="$(api POST /api/live-server/start "{\"host\":\"127.0.0.1\",\"port\":${UP_PORT},\"label\":\"re14-lo\"}" | jnode 'j.data.id')" || fail "could not register the loopback target"
[ -n "$TARGET" ] || fail "empty target id"
TIER="$(api POST "/api/live-server/${TARGET}/capability" '{"accept":["origin","preview"]}' | jnode 'j.tier')" || fail "loopback mint failed"
echo "loopback mint answered tier ${TIER}"
[ "$TIER" != "3" ] || fail "a loopback bind minted tier 3"
expect_none "loopback bind, after a mint"

# ---------------------------------------------------------------- wildcard bind
LAN="$(lan_ip)"
if [ -z "$LAN" ]; then
  echo "NOTE: no non-loopback IPv4 interface — wildcard half skipped"
  echo "PASS: (partial) lazy listeners: boot + loopback bind expose nothing"
  exit 0
fi

echo "--- wildcard bind (0.0.0.0, LAN ${LAN}): boot, LAN-IP mint, end of capability ---"
# The LAN address is a trusted network (legacy mode) so its requests are network-trust principals, which tier 3 admits.
boot "{\"bindHost\":\"0.0.0.0\",\"trustedNetworks\":[\"${LAN}/32\"],\"network\":{\"trustMode\":\"legacy\",\"trustModeOrigin\":\"operator\"}}"
expect_none "wildcard bind, boot"

LAN_BASE="http://${LAN}:${PORT}"
TARGET="$(curl -fsS -X POST -H 'content-type: application/json' -d "{\"host\":\"127.0.0.1\",\"port\":${UP_PORT},\"label\":\"re14-lan\"}" "${LAN_BASE}/api/live-server/start" | jnode 'j.data.id')" || fail "could not register the target as the LAN peer"
MINT="$(curl -fsS -X POST -H 'content-type: application/json' -d '{"accept":["origin","preview"]}' "${LAN_BASE}/api/live-server/${TARGET}/capability")" || fail "LAN-IP mint failed"
TIER="$(printf '%s' "$MINT" | jnode 'j.tier')"
ORIGIN="$(printf '%s' "$MINT" | jnode 'j.origin')"
[ "$TIER" = "3" ] || fail "LAN-IP mint was tier ${TIER} (expected 3): $MINT"
ORIGIN_PORT="${ORIGIN##*:}"
[ "$ORIGIN_PORT" -ge "$POOL_FROM" ] && [ "$ORIGIN_PORT" -le "$POOL_TO" ] || fail "tier-3 origin ${ORIGIN} is outside ${POOL_FROM}-${POOL_TO}"

GOT="$(pool_listeners)"
[ "$(printf '%s\n' "$GOT" | grep -c .)" = "1" ] || fail "after a LAN-IP mint expected exactly one listener in the range, got: ${GOT:-none}"
# Bound to the configured host: the wildcard, not just the LAN address or loopback.
case "$GOT" in
  "*:${ORIGIN_PORT}" | "0.0.0.0:${ORIGIN_PORT}") ;;
  *) fail "the pool listener is not on the configured wildcard host: $GOT (origin port ${ORIGIN_PORT})" ;;
esac
echo "OK: wildcard bind, after a mint — exactly one listener: $GOT"

curl -fsS -X DELETE "${LAN_BASE}/api/live-server/${TARGET}" >/dev/null || fail "could not remove the target"
WAITED=0
while [ $WAITED -lt 30 ]; do
  [ -z "$(pool_listeners)" ] && break
  sleep 1
  WAITED=$((WAITED + 1))
done
expect_none "wildcard bind, after the capability ended"

echo "PASS: tier-3 pool listeners are lazy; loopback bind exposes nothing; wildcard bind opens exactly one per live capability and closes it"
exit 0
