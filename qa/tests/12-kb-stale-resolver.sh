#!/usr/bin/env bash
# Test: KB stale-row resolver end to end on an isolated dashboard (L2, test-plan #X15).
# See change: redesign-kb-folder-page-and-stale-resolver (task 4.6).
#
# A fixture git repo has three stale DOX rows (a.ts / b.ts / c.ts, all with a recorded baseline). The dashboard under
# test runs with a temp HOME and non-default ports; the faux provider is the default model AND the `@fast` role, and
# the pi-dashboard-subagents extension is installed (the resolver route refuses with 412 otherwise). The REST
# `POST /api/kb/resolve-stale` spawns the resolver session; the faux scenario `kb-stale-resolver` stands in for the
# model's whole conversation: it runs the skill's `kb-resolve.mjs` (triage → plan → the "judges" answer through the
# planned result file: a.ts REWRITE, b.ts KEEP, c.ts a REWRITE with no purpose = malformed → collect → resolve), then
# the session settles. Asserted:
#   - exactly one row (a.ts) is rewritten; the KEEP row is untouched; the malformed row is left stale
#   - no new commit
#   - /api/kb/stats `staleCount` becomes 1 within 15 s of the settle
#   - a reindex ran for the folder (the index did not exist before: chunks > 0, jobStatus idle)
#   - the resolver frees the folder (`/stats` reports no `resolver` after the settle)
#
# Hermetic: own HOME, own ports (default 18870 / pi gateway 19870), no tunnel. SKIPs (`SKIP:` first line + exit 0)
# without pi, pi-dashboard, git or node on PATH, without the faux fixtures, or when the subagents extension cannot be
# installed (offline). Needs the checkout under test for `kb-resolve.mjs` (default: this repo; QA_KB_RESOLVE overrides).
#
#   QA_PORT        dashboard port (default 18870); QA_PI_PORT pi gateway port (default QA_PORT + 1000)
#   QA_KB_RESOLVE  absolute path of skills/dox-resolve-stale/kb-resolve.mjs
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"
FIXTURE_DIR="$REPO_ROOT/qa/fixtures"
KB_RESOLVE="${QA_KB_RESOLVE:-$REPO_ROOT/packages/kb-plugin/skills/dox-resolve-stale/kb-resolve.mjs}"

export NVM_DIR="$HOME/.nvm"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

for tool in pi pi-dashboard git node; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "SKIP: $tool not on PATH (KB stale-resolver smoke)"
    exit 0
  fi
done
if [ ! -f "$FIXTURE_DIR/faux-provider.ext.ts" ] || [ ! -f "$FIXTURE_DIR/faux-scenarios.ts" ]; then
  echo "SKIP: faux fixtures not found under $FIXTURE_DIR"
  exit 0
fi
if [ ! -f "$KB_RESOLVE" ]; then
  echo "FAIL: kb-resolve.mjs not found at $KB_RESOLVE"
  exit 1
fi

# Hermetic: a developer shell inside a pi session exports PI_DASHBOARD_SOCKET/URL/SESSION_ID..., which would make the
# faux pi sessions below register with THAT dashboard instead of the one under test.
for v in $(compgen -e | grep -E '^(PI_|DASHBOARD_STARTER$)' || true); do unset "$v"; done

echo "=== Test: KB stale-row resolver (X15) ==="

PORT="${QA_PORT:-18870}"
PI_PORT="${QA_PI_PORT:-$((PORT + 1000))}"
BASE="http://localhost:$PORT"
QA_HOME=""
SRV_PID=""

cleanup() {
  [ -n "$QA_HOME" ] && HOME="$QA_HOME" pi-dashboard stop >/dev/null 2>&1 || true
  [ -n "$SRV_PID" ] && kill -9 "$SRV_PID" 2>/dev/null || true
  [ -n "$QA_HOME" ] && rm -rf "$QA_HOME" 2>/dev/null || true
}
trap cleanup EXIT

fail() { echo "FAIL: $*"; exit 1; }

if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/api/health" 2>/dev/null || true)" = "200" ]; then
  fail "something is already serving on port $PORT"
fi

QA_HOME="$(mktemp -d "${TMPDIR:-/tmp}/qa-kb-resolve-XXXXXX")"
REPO="$QA_HOME/repo"
RUN_DIR="$QA_HOME/run"
mkdir -p "$QA_HOME/.pi/dashboard" "$QA_HOME/.pi/agent/extensions/faux-provider" "$REPO" "$RUN_DIR"
REPO="$(cd "$REPO" && pwd -P)" # canonical: macOS /var → /private/var

# ── fixture repo: three stale rows with a recorded baseline ────────────────────────────────────────────────────────
(
  cd "$REPO"
  git -c init.defaultBranch=main init -q
  node -e '
    const fs = require("fs"), crypto = require("crypto");
    const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
    const v1 = (n) => `export const v = "${n}-1";\n`;
    const names = ["a.ts", "b.ts", "c.ts"];
    fs.writeFileSync("AGENTS.md", "# DOX\n\n| File | Purpose |\n|------|---------|\n" + names.map((n) => `| \`${n}\` | Purpose of ${n}. |\n`).join(""));
    fs.writeFileSync(".gitignore", ".pi/\n");
    for (const n of names) fs.writeFileSync(n, v1(n));
    fs.mkdirSync(".pi/dashboard/kb", { recursive: true });
    fs.writeFileSync(".pi/dashboard/knowledge_base.json", JSON.stringify({ sources: [{ kind: "filesystem", ref: "." }] }));
    const files = Object.fromEntries(names.map((n) => [n, { sha256: sha(v1(n)) }]));
    fs.writeFileSync(".pi/dashboard/kb/dox-staleness.json", JSON.stringify({ version: 2, files }));
  '
  git add -A
  git -c user.name=qa -c user.email=qa@localhost commit -q -m "baseline"
  # the code drifts after the acknowledgement: every row is now stale
  for n in a.ts b.ts c.ts; do printf 'export const v = "%s-2";\n' "$n" > "$n"; done
)
COMMITS_BEFORE="$(git -C "$REPO" rev-list --count HEAD)"
AGENTS_BEFORE="$(cat "$REPO/AGENTS.md")"

# ── isolated dashboard config: pi gateway port, the repo pinned (a known folder), faux default model + @fast ───────
HOME_DIR="$QA_HOME" PI_PORT="$PI_PORT" REPO="$REPO" FIXTURE_DIR="$FIXTURE_DIR" node -e '
  const fs = require("fs"), path = require("path");
  const h = process.env.HOME_DIR;
  const merge = (file, patch) => {
    let c = {}; try { c = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ ...c, ...patch }, null, 2) + "\n");
  };
  merge(path.join(h, ".pi/dashboard/config.json"), { piPort: Number(process.env.PI_PORT), defaultModel: "faux/faux-1" });
  merge(path.join(h, ".pi/dashboard/preferences.json"), { pinnedDirectories: [process.env.REPO] });
  merge(path.join(h, ".pi/agent/settings.json"), { defaultProvider: "faux", defaultModel: "faux-1" });
  const roles = JSON.parse(fs.readFileSync(path.join(process.env.FIXTURE_DIR, "faux-roles.json"), "utf8"));
  delete roles._comment;
  merge(path.join(h, ".pi/agent/providers.json"), roles);'
cp "$FIXTURE_DIR/faux-provider.ext.ts" "$QA_HOME/.pi/agent/extensions/faux-provider/index.ts"
cp "$FIXTURE_DIR/faux-scenarios.ts" "$QA_HOME/.pi/agent/extensions/faux-provider/faux-scenarios.ts"

# The resolver route refuses (412) without the subagents extension: install it into the temp HOME.
if ! HOME="$QA_HOME" pi install npm:@blackbelt-technology/pi-dashboard-subagents >"$QA_HOME/install.log" 2>&1; then
  echo "SKIP: could not install @blackbelt-technology/pi-dashboard-subagents (offline?)"
  sed -n '1,10p' "$QA_HOME/install.log"
  exit 0
fi

# ── start the dashboard. FAUX_* travel through the server to every pi it spawns (the resolver session) ─────────────
HOME="$QA_HOME" FAUX_SCRIPT=kb-stale-resolver FAUX_KB_RESOLVE="$KB_RESOLVE" FAUX_KB_RUN="$RUN_DIR" \
  pi-dashboard start --port "$PORT" --pi-port "$PI_PORT" --no-tunnel >"$QA_HOME/start.log" 2>&1 &
SRV_PID=$!

WAITED=0
while [ "$WAITED" -lt 90 ]; do
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$BASE/api/health" 2>/dev/null || true)" = "200" ] && break
  sleep 2; WAITED=$((WAITED + 2))
done
[ "$WAITED" -lt 90 ] || { sed -n '1,40p' "$QA_HOME/start.log"; fail "dashboard never started on :$PORT"; }

# REST through `pi-dashboard api` (mints local proof; the strict default refuses a bare loopback request). Prints the
# response body; exit 0 on 2xx, 1 otherwise (body then goes to stdout too so the caller can show it).
api() {
  local method="$1" path="$2" out
  if out="$(HOME="$QA_HOME" pi-dashboard api "$method" "$path" --port "$PORT" 2>&1)"; then
    printf '%s' "$out"
  else
    printf '%s' "$out"
    return 1
  fi
}
# jq-free JSON field read: json_get '<json>' 'a.b.c' → value ('' when absent).
json_get() {
  JSON="$1" FIELD="$2" node -e '
    let v; try { v = JSON.parse(process.env.JSON); } catch { process.exit(0); }
    // `pi-dashboard api` wraps bodies as { success, data }; plugin routes answer bare JSON.
    if (v && typeof v === "object" && "success" in v && "data" in v) v = v.data;
    for (const k of process.env.FIELD.split(".")) { if (v == null) break; v = v[k]; }
    if (v !== undefined && v !== null) process.stdout.write(typeof v === "object" ? JSON.stringify(v) : String(v));'
}
CWD_Q="$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$REPO")"

# ── preconditions the route checks ────────────────────────────────────────────────────────────────────────────────
SUMMARY="$(api GET "/api/kb/stale-summary?cwd=$CWD_Q")" || fail "stale-summary failed: $SUMMARY"
[ "$(json_get "$SUMMARY" withDiff)" = "3" ] || fail "expected withDiff 3, got: $SUMMARY"
[ "$(json_get "$SUMMARY" subagentsInstalled)" = "true" ] || fail "subagents extension not detected as installed: $SUMMARY"
[ -n "$(json_get "$SUMMARY" fastModel)" ] || fail "no @fast model resolved: $SUMMARY"

# ── start the resolver ────────────────────────────────────────────────────────────────────────────────────────────
START="$(api POST "/api/kb/resolve-stale?cwd=$CWD_Q")" || fail "POST resolve-stale failed: $START"
[ "$(json_get "$START" status)" = "started" ] || fail "resolve-stale did not start: $START"
[ "$(json_get "$START" name)" = "KB: resolve 3 stale rows" ] || fail "unexpected session name: $START"
echo "resolver started: $(json_get "$START" name)"

# The session settles when its run is over: its status goes idle and /stats drops `resolver`. Wait for both, bounded.
settled() {
  local stats
  stats="$(api GET "/api/kb/stats?cwd=$CWD_Q" || true)"
  [ -z "$(json_get "$stats" resolver)" ] || return 1
  grep -q "Faux judge: a.ts now exports the answer." "$REPO/AGENTS.md"
}
WAITED=0
until settled; do
  [ "$WAITED" -lt 120 ] || fail "the resolver never settled (AGENTS.md unchanged or /stats still reports a resolver)"
  sleep 1; WAITED=$((WAITED + 1))
done
SETTLED_AT="$(date +%s)"

# ── the outcome ───────────────────────────────────────────────────────────────────────────────────────────────────
AGENTS_AFTER="$(cat "$REPO/AGENTS.md")"
REWRITTEN="$(grep -c "Faux judge: a.ts now exports the answer." "$REPO/AGENTS.md" || true)"
[ "$REWRITTEN" = "1" ] || fail "expected exactly one rewritten row, found $REWRITTEN"
grep -q '| `b.ts` | Purpose of b.ts. |' "$REPO/AGENTS.md" || fail "the KEEP row b.ts changed"
grep -q '| `c.ts` | Purpose of c.ts. |' "$REPO/AGENTS.md" || fail "the malformed row c.ts changed"
[ "$AGENTS_BEFORE" != "$AGENTS_AFTER" ] || fail "AGENTS.md is unchanged"
[ "$(git -C "$REPO" rev-list --count HEAD)" = "$COMMITS_BEFORE" ] || fail "the resolver made a commit"

# stats: staleCount 1 (only c.ts is left stale) within 15 s of the settle; the reindex built the index (chunks > 0)
STATS=""
converged() {
  STATS="$(api GET "/api/kb/stats?cwd=$CWD_Q" || true)"
  [ "$(json_get "$STATS" staleCount)" = "1" ] || return 1
  [ "$(json_get "$STATS" jobStatus)" = "idle" ] || return 1
  local chunks
  chunks="$(json_get "$STATS" chunks)"
  [ -n "$chunks" ] && [ "$chunks" != "0" ]
}
until converged; do
  [ $(($(date +%s) - SETTLED_AT)) -lt 15 ] || fail "stats did not converge within 15 s (want staleCount 1, idle, chunks > 0): $STATS"
  sleep 1
done
echo "stats after settle: $STATS"
[ -z "$(json_get "$STATS" resolver)" ] || fail "stats still report a resolver after the settle: $STATS"

echo "PASS: KB stale-row resolver rewrote 1 row, committed nothing, converged staleCount to 1 and reindexed"
