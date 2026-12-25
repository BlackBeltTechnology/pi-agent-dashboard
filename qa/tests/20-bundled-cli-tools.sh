#!/usr/bin/env bash
# Test: pi sessions of the packaged desktop app find the bundled rg, fd, jq, uv.
#
# Covers test-plan E30 (headless + tmux session, tmux server older than the app),
# E31 (pane opened by hand), E33 (standard commands unchanged) and X8 (uv without
# Python and network). Needs a machine WITHOUT its own rg, fd, jq and uv.
#
# Boots the packaged server the way the app does (bundled Node + launcher env) in a
# throwaway HOME, ports and tmux socket. A probe extension runs a script through
# pi's own bash operations at session start, so no model is needed.
#
# Usage: 20-bundled-cli-tools.sh [<app resources dir>]
# See change: bundle-agent-cli-tools.
set -euo pipefail

# run-all.sh reports SKIP only when "SKIP:" is the first line, so the title comes later.
TITLE="=== Test: bundled CLI tools in sessions ==="

RES="${1:-${APP_RESOURCES:-}}"
if [ -z "$RES" ]; then
  for cand in /usr/lib/pi-dashboard/resources "/opt/PI Dashboard/resources" /opt/PI-Dashboard/resources; do
    if [ -d "$cand/server" ]; then RES="$cand"; break; fi
  done
fi
[ -n "$RES" ] && [ -d "$RES/server" ] || { echo "SKIP: packaged app resources not found (pass the path as \$1)"; exit 0; }
command -v tmux >/dev/null 2>&1 || { echo "SKIP: tmux not installed"; exit 0; }

TOOLS="$RES/tools/bin"
NODE="$RES/node/bin/node"
MODULES="$RES/server/node_modules/@blackbelt-technology"
CLI=("$NODE" --import "file://$MODULES/pi-dashboard-shared/src/platform/native-ts-register.mjs" "$MODULES/pi-dashboard-server/src/cli.ts")
PORT=8117
PI_PORT=9917

fail() { echo "FAIL: $1"; [ -z "${WORK:-}" ] || tail -40 "$WORK/server.log" 2>/dev/null || true; exit 1; }
[ -d "$TOOLS" ] || fail "no tools folder at $TOOLS"

# Short on purpose: the session sockets under HOME must fit in a socket path.
WORK="$(cd "$(mktemp -d /tmp/qa-tools.XXXXXX)" && pwd -P)"
export HOME="$WORK/home" TMUX_TMPDIR="$WORK/tmux" NO_UPDATE_NOTIFIER=1
unset TMUX PI_DASHBOARD_TOOLS_DIR PI_DASHBOARD_URL PI_DASHBOARD_SOCKET PI_CODING_AGENT_DIR
export PATH="$PATH:$WORK/marker" # must survive in every session
mkdir -p "$HOME/.pi/agent/extensions" "$HOME/.pi/dashboard" "$TMUX_TMPDIR" "$WORK/marker"
SERVER_PID=""
cleanup() {
  tmux kill-server 2>/dev/null || true
  "${CLI[@]}" api POST /api/shutdown --port "$PORT" >/dev/null 2>&1 || true
  [ -z "$SERVER_PID" ] || kill "$SERVER_PID" 2>/dev/null || true
  # Sessions outlive the server; the probe left their pids.
  cat "$WORK"/*/session.pid 2>/dev/null | xargs kill 2>/dev/null || true
  pkill -f "$HOME" 2>/dev/null || true
  rm -rf "$WORK" 2>/dev/null || true
}
trap cleanup EXIT

printf '{"packages":["%s"]}\n' "$MODULES/pi-dashboard-extension" >"$HOME/.pi/agent/settings.json"
cat >"$HOME/.pi/agent/extensions/probe.ts" <<'TS'
import { writeFileSync } from "node:fs";
import { createLocalBashOperations } from "@earendil-works/pi-coding-agent";
export default function (pi: any) {
  pi.on("session_start", async () => {
    writeFileSync("session.pid", `${process.pid}\n`);
    await createLocalBashOperations().exec(`bash "$HOME/probe.sh"`, process.cwd(), { onData() {} });
  });
}
TS
cat >"$HOME/probe.sh" <<'SH'
{
  for t in rg fd jq uv uvx; do echo "$t-version=$("$t" --version 2>&1 | head -1)"; done
  for c in grep find sed python3 pip3; do echo "which-$c=$(command -v "$c")"; done
  echo "PATH=$PATH"
  # Every download attempt goes to a closed port.
  export HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 ALL_PROXY=http://127.0.0.1:9
  # A machine that does have Python must not hide the failure.
  if command -v python3 >/dev/null; then export UV_PYTHON_PREFERENCE=only-managed; fi
  out="$(uv run python -c 'print(1)' 2>&1)"; echo "uv-exit=$?"
  echo "uv-message=$(echo "$out" | tr '\n' ' ')"
  echo ok
} >probe.tmp 2>&1
mv probe.tmp probe.txt
SH

config() { printf '{"port":%s,"piPort":%s,"spawnStrategy":"%s","tunnel":{"enabled":false}}\n' "$PORT" "$PI_PORT" "$1" >"$HOME/.pi/dashboard/config.json"; }

start_server() {
  config "$1"
  PI_DASHBOARD_ELECTRON=1 PI_DASHBOARD_RESOURCES_PATH="$RES" \
    "${CLI[@]}" --port "$PORT" --pi-port "$PI_PORT" >>"$WORK/server.log" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 120); do
    if curl -sf "http://localhost:$PORT/api/health" >/dev/null 2>&1; then return; fi
    kill -0 "$SERVER_PID" 2>/dev/null || fail "server exited at start"
    sleep 1
  done
  fail "server not healthy within 120s"
}

stop_server() {
  "${CLI[@]}" api POST /api/shutdown --port "$PORT" >/dev/null 2>&1 || true
  for _ in $(seq 1 20); do kill -0 "$SERVER_PID" 2>/dev/null || break; sleep 1; done
  kill "$SERVER_PID" 2>/dev/null || true
  SERVER_PID=""
}

# probe <name>: start a session in its own folder and wait for its report.
probe() {
  local dir="$WORK/$1"
  mkdir -p "$dir"
  "${CLI[@]}" api POST /api/session/spawn --port "$PORT" --data "{\"cwd\":\"$dir\"}" >"$WORK/$1.json" 2>&1 \
    || fail "$1: spawn refused: $(cat "$WORK/$1.json")"
  for _ in $(seq 1 120); do
    if [ -f "$dir/probe.txt" ]; then return; fi
    sleep 1
  done
  fail "$1: the session did not report within 120s"
}
value() { sed -n "s/^$2=//p" "$WORK/$1/probe.txt" | head -1; }
pinned() { "$NODE" -p "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).tools[process.argv[2]].version" "$RES/tools/manifest.json" "$1"; }

check_session() {
  local name="$1" path tool pin rest
  path="$(value "$name" PATH)"
  [ "${path##*:}" = "$TOOLS" ] || fail "$name: tools folder is not last on PATH: $path"
  rest="${path%:*}"
  case ":$rest:" in *":$TOOLS:"*) fail "$name: tools folder is on PATH twice: $path" ;; esac
  case ":$rest:" in *":$WORK/marker:"*) ;; *) fail "$name: PATH lost an entry: $path" ;; esac
  for tool in rg fd jq uv uvx; do
    if (PATH="$rest" command -v "$tool" >/dev/null 2>&1); then echo "SKIP: this machine has its own $tool"; exit 0; fi
    pin="$(pinned "${tool%x}")"
    case "$(value "$name" "$tool-version")" in *"$pin"*) ;; *) fail "$name: $tool reports '$(value "$name" "$tool-version")', expected $pin" ;; esac
  done
  for tool in grep find sed python3 pip3; do
    [ "$(value "$name" "which-$tool")" = "$(PATH="$rest" command -v "$tool" || true)" ] || fail "$name: $tool changed to '$(value "$name" "which-$tool")'"
  done
  if [ -n "$TITLE" ]; then echo "$TITLE"; TITLE=""; fi
  echo "  ok E30/E33 $name: 5 pinned versions, folder last on PATH, standard commands unchanged"
}

# ── headless ────────────────────────────────────────────────────────────────
start_server headless
probe headless
check_session headless
[ "$(value headless uv-exit)" != 0 ] || fail "X8: uv run succeeded without Python and network"
[ -n "$(value headless uv-message)" ] || fail "X8: uv printed no message"
[ "$(tail -1 "$WORK/headless/probe.txt")" = ok ] || fail "X8: the session did not continue"
echo "  ok X8: $(value headless uv-message | cut -c1-120)"
stop_server

# ── tmux, with a tmux server that is older than the app ─────────────────────
tmux new-session -d -s older "sleep 600"
start_server tmux
probe tmux-older
check_session tmux-older
stop_server
tmux kill-server

# ── tmux server started by the app, then a pane opened by hand ──────────────
start_server tmux
probe tmux-own
check_session tmux-own
tmux new-window -t pi-dashboard "env >'$WORK/pane.tmp'; mv '$WORK/pane.tmp' '$WORK/pane.txt'"
for _ in $(seq 1 20); do [ -f "$WORK/pane.txt" ] && break; sleep 1; done
[ -f "$WORK/pane.txt" ] || fail "E31: the pane did not report"
if grep -q '^PI_DASHBOARD_TOOLS_DIR=.' "$WORK/pane.txt"; then fail "E31: a pane opened by hand has PI_DASHBOARD_TOOLS_DIR"; fi
if grep '^PATH=' "$WORK/pane.txt" | grep -qF "$TOOLS"; then fail "E31: a pane opened by hand has the tools folder on PATH"; fi
echo "  ok E31: a pane opened by hand has neither the variable nor the folder"

echo "PASS: bundled CLI tools in sessions"
