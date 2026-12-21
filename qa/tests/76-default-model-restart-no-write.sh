#!/usr/bin/env bash
# Test: an ordinary dashboard restart never rewrites pi's settings.json for an
# alias (`@planning`) default model (test-plan #B6, task 5.13).
#
# The pi-default re-mirror seeds its baseline on the FIRST registration of the
# `@` alias provider (the roles plugin), not at server start before plugins
# load — an early seed would record `unresolved:@planning` and the first
# re-mirror after load would rewrite pi's file. So two consecutive starts with
# a matching pi default must leave settings.json byte-identical.
#
# Hermetic: throwaway HOME; PI_CODING_AGENT_DIR = $HOME/.pi/agent (providers.json
# with FP `planning:"a/x"`, pi settings.json `a`/`x`); dashboard config
# `defaultModel:"@planning"`. Ports 18876/19876. SKIPS when `pi-dashboard` is
# absent.
#
# See change: extract-roles-from-core (design D4; test-plan #B6).
set -euo pipefail

echo "=== Test: restart leaves pi settings.json untouched for an @alias default (B6) ==="

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

if ! command -v pi-dashboard >/dev/null 2>&1; then
  echo "SKIP: pi-dashboard not on PATH"; exit 0
fi
if ! command -v node >/dev/null 2>&1; then
  echo "SKIP: node not on PATH"; exit 0
fi

PORT=18876
GATEWAY=19876
QA_HOME=""
SRV_PID=""

stop_server() {
  [ -n "$QA_HOME" ] && HOME="$QA_HOME" PI_CODING_AGENT_DIR="$QA_HOME/.pi/agent" pi-dashboard stop >/dev/null 2>&1 || true
  [ -n "$SRV_PID" ] && kill -9 "$SRV_PID" 2>/dev/null || true
  SRV_PID=""
}
cleanup() {
  stop_server
  [ -n "$QA_HOME" ] && rm -rf "$QA_HOME" 2>/dev/null || true
}
trap cleanup EXIT

if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://localhost:$PORT/api/health" 2>/dev/null)" = "200" ]; then
  echo "FAIL: something is already serving on port $PORT"; exit 1
fi

QA_HOME="$(mktemp -d "${TMPDIR:-/tmp}/qa-default-alias-XXXXXX")"
AGENT_DIR="$QA_HOME/.pi/agent"
mkdir -p "$AGENT_DIR" "$QA_HOME/.pi/dashboard"
printf '%s\n' '{ "roles": { "planning": "a/x" } }' > "$AGENT_DIR/providers.json"
printf '%s\n' '{ "defaultModel": "@planning", "defaultThinkingLevel": "" }' > "$QA_HOME/.pi/dashboard/config.json"
printf '%s\n' '{' '  "defaultProvider": "a",' '  "defaultModel": "x",' '  "keep": 1' '}' > "$AGENT_DIR/settings.json"

sha() { node -e 'const c=require("crypto"),f=require("fs");console.log(c.createHash("sha256").update(f.readFileSync(process.argv[1])).digest("hex"))' "$1"; }

# Start, wait for health + the roles plugin (its route answers once plugins loaded), stop.
start_wait_stop() {
  local log="$QA_HOME/start-$1.log"
  HOME="$QA_HOME" PI_CODING_AGENT_DIR="$AGENT_DIR" pi-dashboard start --port "$PORT" --pi-port "$GATEWAY" --no-tunnel \
    > "$log" 2>&1 &
  SRV_PID=$!
  local waited=0
  while [ "$waited" -lt 90 ]; do
    [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://localhost:$PORT/api/health" 2>/dev/null)" = "200" ] &&
      [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://localhost:$PORT/api/roles" 2>/dev/null)" = "200" ] && break
    sleep 2; waited=$((waited + 2))
  done
  [ "$waited" -lt 90 ] || { echo "FAIL: start $1 never became ready (health + plugins)"; sed -n '1,40p' "$log"; exit 1; }
  stop_server
  local w=0
  while [ "$w" -lt 30 ] && [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://localhost:$PORT/api/health" 2>/dev/null)" = "200" ]; do
    sleep 1; w=$((w + 1))
  done
}

BEFORE="$(sha "$AGENT_DIR/settings.json")"
start_wait_stop 1
FIRST="$(sha "$AGENT_DIR/settings.json")"
start_wait_stop 2
SECOND="$(sha "$AGENT_DIR/settings.json")"

if [ "$BEFORE" != "$FIRST" ] || [ "$FIRST" != "$SECOND" ]; then
  echo "FAIL: pi settings.json changed across restarts ($BEFORE → $FIRST → $SECOND)"
  cat "$AGENT_DIR/settings.json"
  exit 1
fi

echo "PASS: pi settings.json sha256 identical across both starts ($SECOND)"
