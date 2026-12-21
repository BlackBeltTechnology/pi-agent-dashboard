#!/usr/bin/env bash
# Test: `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1` end to end (test-plan #A36).
#
# The escape hatch keeps every plugin bridge (the roles bridge included) out of
# pi's `packages[]`, so a pi session has NO `@` alias provider: an `@planning`
# dashboard default cannot resolve session-side. The bridge logs ONE line naming
# `@planning` and leaves pi on its own default — never the assignment
# (`planning -> faux/faux-1`).
#
# Hermetic: throwaway HOME; PI_CODING_AGENT_DIR = $HOME/.pi/agent (providers.json
# `planning:"faux/faux-1"`); dashboard config `defaultModel:"@planning"`; server
# started WITH env=1 (ports 18878/19878) so its bridge sync honours the hatch;
# pi `--mode rpc -e qa/fixtures/faux-provider.ext.ts` WITHOUT `--model`; one RPC
# `get_state`. SKIPS when `pi` / `pi-dashboard` / `node` are absent.
#
# See change: extract-roles-from-core (task 8.11; test-plan #A36).
set -euo pipefail

echo "=== Test: env escape hatch disables session-side @alias defaults (A36) ==="

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

for bin in pi pi-dashboard node; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "SKIP: $bin not on PATH"; exit 0
  fi
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
FIXTURE="$REPO_ROOT/qa/fixtures/faux-provider.ext.ts"
[ -f "$FIXTURE" ] || { echo "FAIL: fixture not found at $FIXTURE"; exit 1; }

PORT=18878
GATEWAY=19878
QA_HOME=""
SRV_PID=""

cleanup() {
  [ -n "$QA_HOME" ] && HOME="$QA_HOME" PI_CODING_AGENT_DIR="$QA_HOME/.pi/agent" pi-dashboard stop >/dev/null 2>&1 || true
  [ -n "$SRV_PID" ] && kill -9 "$SRV_PID" 2>/dev/null || true
  [ -n "$QA_HOME" ] && rm -rf "$QA_HOME" 2>/dev/null || true
}
trap cleanup EXIT

if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://localhost:$PORT/api/health" 2>/dev/null)" = "200" ]; then
  echo "FAIL: something is already serving on port $PORT"; exit 1
fi

QA_HOME="$(mktemp -d "${TMPDIR:-/tmp}/qa-alias-env-XXXXXX")"
AGENT_DIR="$QA_HOME/.pi/agent"
mkdir -p "$AGENT_DIR" "$QA_HOME/.pi/dashboard"
printf '%s\n' '{ "roles": { "planning": "faux/faux-1" } }' > "$AGENT_DIR/providers.json"
printf '%s\n' '{ "defaultModel": "@planning", "defaultThinkingLevel": "" }' > "$QA_HOME/.pi/dashboard/config.json"

export PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1
HOME="$QA_HOME" PI_CODING_AGENT_DIR="$AGENT_DIR" pi-dashboard start --port "$PORT" --pi-port "$GATEWAY" --no-tunnel \
  > "$QA_HOME/server.log" 2>&1 &
SRV_PID=$!

# Ready = health + plugins loaded (the roles plugin's read route answers).
waited=0
while [ "$waited" -lt 90 ]; do
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://localhost:$PORT/api/health" 2>/dev/null)" = "200" ] &&
    [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://localhost:$PORT/api/roles" 2>/dev/null)" = "200" ] && break
  sleep 2; waited=$((waited + 2))
done
[ "$waited" -lt 90 ] || { echo "FAIL: server never became ready (health + plugins)"; sed -n '1,40p' "$QA_HOME/server.log"; exit 1; }

# Precondition: the hatch kept the roles bridge out of pi's packages[] (dashboardPluginBridges may still name it).
if node -e '
  const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const pkgs = (s.packages ?? []).map((p) => (typeof p === "string" ? p : p?.source ?? ""));
  process.exit(pkgs.some((p) => p.includes("roles-plugin")) ? 0 : 1);
' "$AGENT_DIR/settings.json" 2>/dev/null; then
  echo "FAIL: roles bridge path is in packages[] despite env=1"; cat "$AGENT_DIR/settings.json"; exit 1
fi

# pi --mode rpc without --model; one get_state; the bridge's default-model line lands on stdout/stderr.
cd "$REPO_ROOT"
HOME="$QA_HOME" PI_CODING_AGENT_DIR="$AGENT_DIR" FIXTURE="$FIXTURE" node -e '
const { spawn } = require("node:child_process");
const child = spawn("pi", ["--mode", "rpc", "-e", process.env.FIXTURE], { env: process.env, stdio: ["pipe", "pipe", "pipe"] });
let out = "";
let err = "";
let state;
const finish = (code, msg) => {
  if (msg) console.log(msg);
  try { child.kill("SIGTERM"); } catch {}
  process.exit(code);
};
const timer = setTimeout(() => finish(1, "FAIL: no get_state response within 60s\n" + err.slice(-2000)), 60_000);
let asked = false;
const ask = () => {
  if (asked) return;
  asked = true;
  child.stdin.write(JSON.stringify({ id: "s1", type: "get_state" }) + "\n");
};
// Ask once the bridge has logged its default-model decision (session_start ran); fallback after 20s.
const logged = () => (out + err).includes("[default-model]");
const fallback = setTimeout(ask, 20_000);
child.stderr.on("data", (d) => { err += d; if (logged()) ask(); });
child.stdout.on("data", (d) => {
  out += d;
  if (logged()) ask();
  for (const line of out.split("\n")) {
    if (state || !line.trim().startsWith("{")) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.type === "response" && msg.command === "get_state") state = msg.data ?? {};
    } catch {}
  }
  if (!state) return;
  clearTimeout(timer);
  clearTimeout(fallback);
  const model = state.model ? `${state.model.provider}/${state.model.id}` : "";
  const lines = (out + "\n" + err).split("\n").filter((l) => l.includes("[default-model]") && l.includes("@planning"));
  if (model === "faux/faux-1") return finish(1, `FAIL: session runs the assignment-derived ${model} (alias resolved session-side)`);
  if (lines.length !== 1) return finish(1, `FAIL: expected 1 log line naming @planning, got ${lines.length}:\n${lines.join("\n")}`);
  finish(0, `PASS: session model ${model || "(pi default: none)"} != faux/faux-1; one log line: ${lines[0].trim()}`);
});
child.on("exit", (code) => { if (!state) finish(1, `FAIL: pi exited (${code}) before get_state\n` + err.slice(-2000)); });
'
