#!/usr/bin/env bash
# Test: serve_mock_site lifecycle on a real OS — a cross-process start for ONE project root yields ONE site (start lock + proof file),
# a stale start.lock is reclaimed, and a busy port is reported with its real owner (lsof / ss).
# See change: harden-mock-site-lifecycle (test-plan #MX3, #MX6; design D3).
#
# Uses the package's own sources (type-stripped by node) against a REAL Vite fixture. SKIPs (first line `SKIP:` + exit 0) when node
# cannot strip types or the install of vite fails offline.
set -euo pipefail

echo "=== Test: mock-site lifecycle (start lock, owner lookup) ==="

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

if ! node --experimental-strip-types --no-warnings -e "0" >/dev/null 2>&1; then
  echo "SKIP: this node cannot strip TypeScript types (needs >= 22.6)"
  exit 0
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
WORK=$(mktemp -d -t pi-mock-site-XXXX)
PIDS_TO_KILL=""
cleanup() {
  for p in $PIDS_TO_KILL; do kill "$p" 2>/dev/null || true; done
  for f in "$PROJ"/node_modules/.vite-mock-site/*/site-*.json; do
    [ -f "$f" ] || continue
    P=$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' "$f" | head -1)
    [ -n "$P" ] && kill "$P" 2>/dev/null || true
  done
  rm -rf "$WORK"
}
PROJ="$WORK/proj"
trap cleanup EXIT

cd "$WORK"
cat > package.json <<EOF
{ "name": "mock-site-qa", "version": "0.0.0", "private": true, "type": "module" }
EOF
if ! npm install --no-audit --no-fund --silent vite@^6 react react-dom >/dev/null 2>&1; then
  echo "SKIP: cannot install vite (offline?)"
  exit 0
fi

# The package's own sources, copied OUT of node_modules (node never strips types under node_modules).
PKG="$REPO_ROOT/packages/mockup-loop"
[ -d "$PKG/src" ] || { echo "FAIL: no local workspace at $PKG"; exit 1; }
mkdir -p "$WORK/mockup-loop"
cp -R "$PKG/src" "$PKG/site" "$WORK/mockup-loop/"
cp "$PKG/package.json" "$WORK/mockup-loop/package.json"
ln -s "$WORK/node_modules" "$WORK/mockup-loop/node_modules"

mkdir -p "$PROJ/mockups/2026-11-03-a"
ln -s "$WORK/node_modules" "$PROJ/node_modules"
echo '{ "name": "fx", "private": true, "type": "module" }' > "$PROJ/package.json"
echo 'export default { define: { __FX__: "1" } };' > "$PROJ/vite.config.mjs"
echo 'export default {};' > "$PROJ/mockups/mock-site.config.ts"
echo 'export default { title: "T", category: "C", frames: [{ title: "F", proposed: "x" }] };' > "$PROJ/mockups/2026-11-03-a/mock.tsx"

cat > "$WORK/driver.mjs" <<'EOF'
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
const lib = pathToFileURL(path.join(process.env.MOCKUP_LOOP, "src", "mock-site-serve.ts")).href;
const rootId = pathToFileURL(path.join(process.env.MOCKUP_LOOP, "src", "mock-site", "root-id.mjs")).href;
const [, , cmd, a, b] = process.argv;
if (cmd === "start") {
  const { startMockSite } = await import(lib);
  const r = await startMockSite({ dir: a, ...(b ? { port: Number(b) } : {}) });
  console.log(JSON.stringify(r.ok ? { ok: true, port: r.port, owned: r.owned, reused: r.reused } : { ok: false, error: r.error }));
  process.exit(0);
}
if (cmd === "cachedir") { const m = await import(rootId); console.log(m.cacheDirOf(a)); process.exit(0); }
if (cmd === "listen") {
  const s = http.createServer((_q, r) => r.end("foreign"));
  for (let p = 5300; p <= 5319; p++) {
    const ok = await new Promise((res) => { s.once("error", () => res(false)); s.listen(p, "127.0.0.1", () => res(true)); });
    if (ok) { console.log(JSON.stringify({ pid: process.pid, port: p })); break; }
  }
  setInterval(() => {}, 1000);
}
EOF
export MOCKUP_LOOP="$WORK/mockup-loop"
DRIVER=(node --experimental-strip-types --no-warnings "$WORK/driver.mjs")
CACHE=$("${DRIVER[@]}" cachedir "$PROJ")
node_pid_dead() { node -e "" & local p=$!; wait "$p"; echo "$p"; }

# --- MX3: two processes, one root, one site ---------------------------------------------------------
"${DRIVER[@]}" start "$PROJ" > "$WORK/a.json" 2>&1 &
PA=$!
"${DRIVER[@]}" start "$PROJ" > "$WORK/b.json" 2>&1 &
PB=$!
RCA=0; RCB=0
wait "$PA" || RCA=$?
wait "$PB" || RCB=$?
echo "process A (exit $RCA): $(cat "$WORK/a.json")"
echo "process B (exit $RCB): $(cat "$WORK/b.json")"
# each starter must exit 0 and print exactly one JSON result: a crash with a stack trace is a failure, not "the loser"
for n in a b; do
  grep -q '^{"ok":' "$WORK/$n.json" || { echo "FAIL (#MX3): starter $n printed no JSON result"; exit 1; }
done
[ "$RCA" = "0" ] && [ "$RCB" = "0" ] || { echo "FAIL (#MX3): a starter exited non-zero (A=$RCA B=$RCB)"; exit 1; }
PROOFS=$(ls "$CACHE"/site-*.json 2>/dev/null | wc -l | tr -d ' ')
if [ "$PROOFS" != "1" ]; then echo "FAIL (#MX3): expected exactly one site-<port>.json, found $PROOFS"; exit 1; fi
OKS=$(cat "$WORK/a.json" "$WORK/b.json" | grep -c '"ok":true' || true)
if [ "$OKS" -lt 1 ]; then echo "FAIL (#MX3): neither process got a site"; exit 1; fi
PORTS=$(cat "$WORK/a.json" "$WORK/b.json" | sed -n 's/.*"ok":true,"port":\([0-9]*\).*/\1/p' | sort -u | wc -l | tr -d ' ')
if [ "$PORTS" != "1" ]; then echo "FAIL (#MX3): the two processes report different ports"; exit 1; fi
if cat "$WORK/a.json" "$WORK/b.json" | grep -q '"ok":false' && ! cat "$WORK/a.json" "$WORK/b.json" | grep -q 'start in progress'; then
  echo "FAIL (#MX3): the losing process failed with something other than 'start in progress, retry'"; exit 1
fi
echo "PASS (#MX3): one site, one proof file"

# stop the site, then a STALE lock left by a killed process must be reclaimed
for f in "$CACHE"/site-*.json; do P=$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' "$f" | head -1); kill "$P" 2>/dev/null || true; done
sleep 2
rm -f "$CACHE"/site-*.json
DEAD=$(node_pid_dead)
echo "{\"pid\":$DEAD,\"ts\":$(date +%s)000}" > "$CACHE/start.lock"
"${DRIVER[@]}" start "$PROJ" > "$WORK/c.json" 2>&1
echo "after a stale lock: $(cat "$WORK/c.json")"
grep -q '"ok":true' "$WORK/c.json" || { echo "FAIL (#MX3): a stale start.lock (dead pid) was not reclaimed"; exit 1; }
[ ! -e "$CACHE/start.lock" ] || { echo "FAIL (#MX3): start.lock still present after the start"; exit 1; }
echo "PASS (#MX3): stale lock reclaimed"
for f in "$CACHE"/site-*.json; do P=$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' "$f" | head -1); kill "$P" 2>/dev/null || true; done
sleep 2

# --- MX6: a real foreign listener is named, left untouched -------------------------------------------------------
"${DRIVER[@]}" listen > "$WORK/l.json" 2>&1 &
PIDS_TO_KILL="$PIDS_TO_KILL $!"
for _ in $(seq 1 50); do [ -s "$WORK/l.json" ] && break; sleep 0.2; done
LPORT=$(sed -n 's/.*"port":\([0-9]*\).*/\1/p' "$WORK/l.json")
LPID=$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' "$WORK/l.json")
[ -n "$LPORT" ] || { echo "FAIL (#MX6): no free port in 5300-5319 for the foreign listener"; exit 1; }
"${DRIVER[@]}" start "$PROJ" "$LPORT" > "$WORK/d.json" 2>&1 || true
echo "explicit busy port: $(cat "$WORK/d.json")"
grep -q '"ok":false' "$WORK/d.json" || { echo "FAIL (#MX6): a busy explicit port must fail"; exit 1; }
grep -q "pid $LPID" "$WORK/d.json" || { echo "FAIL (#MX6): the error does not name the listener's pid $LPID"; exit 1; }
grep -qi "node" "$WORK/d.json" || { echo "FAIL (#MX6): the error does not name the listener's command"; exit 1; }
BODY=$(curl -s "http://127.0.0.1:$LPORT/" || true)
[ "$BODY" = "foreign" ] || { echo "FAIL (#MX6): the foreign listener no longer serves (touched?)"; exit 1; }
echo "PASS (#MX6): busy port owner named, listener untouched"
