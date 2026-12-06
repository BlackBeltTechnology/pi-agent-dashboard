#!/usr/bin/env bash
# Test: the `browser` tool passes quoted arguments to agent-browser as one argv
# element each, with no shell in between (test-plan #BE5).
#
# A real pi (faux model, no API key) calls the tool; a stub `agent-browser` on
# PATH records its argv NUL-separated. Shell metacharacters and a UTF-8 locator
# must arrive byte-for-byte; nothing may be expanded or executed.
# See change: add-dashboard-browser-tool.
set -euo pipefail

if ! command -v pi >/dev/null 2>&1; then
  echo "SKIP: pi not on PATH (browser-tool argv smoke requires pi installed)"
  exit 0
fi

echo "=== Test: browser tool argv passthrough ==="
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
FIXTURE="$REPO_ROOT/qa/fixtures/faux-provider.ext.ts"
BRIDGE="$REPO_ROOT/packages/extension/src/bridge.ts"

export QA_TMP="$(mktemp -d)"
trap 'rm -rf "$QA_TMP"' EXIT
mkdir -p "$QA_TMP/bin"
cat > "$QA_TMP/bin/agent-browser" <<'STUB'
#!/usr/bin/env bash
if [ "${1:-}" = "--version" ]; then echo "0.41.2"; exit 0; fi
for a in "$@"; do printf '%s\0' "$a"; done >> "$QA_TMP/argv.log"
printf '\n' >> "$QA_TMP/argv.log"
echo "ok"
STUB
chmod +x "$QA_TMP/bin/agent-browser"
export PATH="$QA_TMP/bin:$PATH"
export LC_ALL=C


# `pi -p` with the bridge loaded does not exit by itself, so run it in the
# background, wait for the scripted final text, then SIGTERM (pi emits
# session_shutdown{quit} on SIGTERM, which is what closes the own browser).
run_pi() { # $1 = final-text marker; env FAUX_SCRIPT / BROWSER_QA_CMD* are set by the caller
  local marker="$1" out; out="$(mktemp -p "$QA_TMP")"
  PI_DASHBOARD_BRIDGE=on pi -p "go" -ne -e "$FIXTURE" -e "$BRIDGE" --model faux/faux-1 >"$out" 2>>"$QA_TMP/pi.err" &
  local pid=$!
  for _ in $(seq 1 90); do grep -q "$marker" "$out" && break; kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  grep -q "$marker" "$out" || { echo "FAIL: pi never printed '$marker'"; cat "$QA_TMP/pi.err"; kill -9 "$pid" 2>/dev/null; exit 1; }
  kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 10); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  kill -9 "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
}

run_cmd() {
  BROWSER_QA_CMD="$1" FAUX_SCRIPT=browser-cmd run_pi "browser step done"
}

PAYLOAD="a; \$(touch $QA_TMP/pwn) 'x' \`id\` *"
run_cmd "eval \"$PAYLOAD\""
run_cmd 'click "text=Bejelentkezés"'

cd "$REPO_ROOT"
QA_TMP="$QA_TMP" PAYLOAD="$PAYLOAD" node -e '
const fs = require("node:fs");
const log = fs.readFileSync(process.env.QA_TMP + "/argv.log", "utf8").split("\n").filter(Boolean).map((l) => l.split("\0").filter((x) => x !== ""));
const ev = log.find((a) => a.includes("eval"));
const ck = log.find((a) => a.includes("click"));
const fail = (m) => { console.log("FAIL: " + m); process.exit(1); };
if (!ev || ev[0] !== "--session" || !/^pi-[0-9a-f]{10}$/.test(ev[1]) || ev[2] !== "eval") fail("eval argv shape: " + JSON.stringify(ev));
if (ev[3] !== process.env.PAYLOAD) fail("eval payload changed: " + JSON.stringify(ev[3]));
if (ev.length !== 4) fail("eval payload split into several args");
if (!ck || ck[ck.length - 1] !== "text=Bejelentkezés") fail("UTF-8 locator altered: " + JSON.stringify(ck));
if (fs.existsSync(process.env.QA_TMP + "/pwn")) fail("command substitution executed");
console.log("OK: argv intact, nothing executed");
'
echo "PASS: browser tool argv passthrough"
