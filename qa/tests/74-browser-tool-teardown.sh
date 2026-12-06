#!/usr/bin/env bash
# Test: closing one pi session never closes another session's browser
# (test-plan #BX8). Two real pi sessions (faux model) drive a stub agent-browser.
# Session B pauses mid-task while session A runs to completion and shuts down.
# Expect: exactly one `--session pi-<hashA> close`; none for pi-<hashB>, none for
# `default`, none with `--all`; B's later `snapshot -i` still runs on pi-<hashB>.
# Reload behaviour is covered in L1 (browser-teardown.test.ts), not here.
# See change: add-dashboard-browser-tool.
set -euo pipefail

if ! command -v pi >/dev/null 2>&1; then
  echo "SKIP: pi not on PATH (browser-tool teardown smoke requires pi installed)"
  exit 0
fi

echo "=== Test: browser tool teardown isolation ==="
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
# A slow `snapshot` keeps B mid-task while A runs and shuts down.
if [[ " $* " == *" snapshot "* ]]; then sleep 4; fi
echo "$(date +%s) $*" >> "$QA_TMP/cli.log"
echo "ok"
STUB
chmod +x "$QA_TMP/bin/agent-browser"
export PATH="$QA_TMP/bin:$PATH"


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

run_two() { # $1 first cmd, $2 second cmd
  BROWSER_QA_CMD="$1" BROWSER_QA_CMD2="$2" FAUX_SCRIPT=browser-two-cmds run_pi "browser steps done"
}

# B: open, then a slow snapshot (A runs and quits meanwhile).
run_two "open https://example.com" "snapshot -i" &
B_PID=$!
sleep 1
# A: open, then a second call, then quits (session_shutdown -> own close only).
run_two "open https://example.org" "get title"
wait "$B_PID" || { echo "FAIL: session B exited non-zero"; cat "$QA_TMP/pi.err"; exit 1; }

cd "$REPO_ROOT"
QA_TMP="$QA_TMP" node -e '
const fs = require("node:fs");
const lines = fs.readFileSync(process.env.QA_TMP + "/cli.log", "utf8").split("\n").filter(Boolean);
const fail = (m) => { console.log("FAIL: " + m + "\n" + lines.join("\n")); process.exit(1); };
const closes = lines.filter((l) => /\bclose\b/.test(l));
if (closes.length !== 2) fail("expected one close per quitting session, got " + closes.length);
if (lines.some((l) => /--all|--session default|\bdefault\b/.test(l))) fail("a shared/--all invocation reached the CLI");
const sessions = new Set(lines.map((l) => (l.match(/--session (pi-[0-9a-f]{10})/) || [])[1]).filter(Boolean));
if (sessions.size !== 2) fail("expected two distinct pi-<hash> sessions, got " + [...sessions]);
const snap = lines.filter((l) => /snapshot -i/.test(l));
if (snap.length !== 1) fail("B snapshot did not run");
const snapSession = snap[0].match(/--session (pi-[0-9a-f]{10})/)[1];
const closedBeforeSnap = lines.slice(0, lines.indexOf(snap[0])).filter((l) => /\bclose\b/.test(l) && l.includes(snapSession));
if (closedBeforeSnap.length) fail("B browser was closed before its snapshot");
console.log("OK: each session closed only its own browser; B kept working");
'
echo "PASS: browser tool teardown isolation"
