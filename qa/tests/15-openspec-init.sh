#!/usr/bin/env bash
# Test: POST /api/openspec/init — resolver + `--tools pi` chain (VM smoke).
#
# X8  — a bare `openspec` 0.0.0 squatted stub placed EARLIER on PATH must NOT
#       be used: the endpoint resolves the binary through the tool-registry
#       (bundled `@fission-ai/openspec` wins before PATH). Proven by marker:
#       the stub writes a marker file if it is ever invoked; after a
#       successful init the marker is absent and the REAL skills exist.
# X12 — end-to-end skills chain: init via the endpoint writes
#       `.agents/skills/openspec-explore/SKILL.md`, proving `--tools pi`
#       survived argv construction (omitting it reproduces the dead-buttons
#       defect), leaves the user's `~/.agents/skills` as it was, and the cwd's
#       update status converges to `up-to-date` (signature recorded on init).
#
# See changes: add-openspec-init-affordances (test-plan X8, X12),
# upgrade-openspec-cli-2.
set -euo pipefail

echo "=== Test: openspec init endpoint (X8 + X12) ==="

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

PORT="${DASHBOARD_PORT:-8000}"
BASE="http://localhost:${PORT}"

WORK="$(mktemp -d)"
TARGET="$WORK/target"
mkdir -p "$TARGET"

# ── X8 setup: squatted 0.0.0 stub earlier on PATH ────────────────────────────
STUB_BIN="$WORK/stub-bin"
mkdir -p "$STUB_BIN"
cat > "$STUB_BIN/openspec" << 'EOF'
#!/usr/bin/env bash
echo "stub invoked: $*" >> "${OPENSPEC_STUB_MARKER:-/tmp/openspec-stub-marker}"
exit 42
EOF
chmod +x "$STUB_BIN/openspec"
STUB_MARKER="$WORK/stub-marker"
export OPENSPEC_STUB_MARKER="$STUB_MARKER"

# ── Seed the preferences store so TARGET is a pinned (known) directory ──────
# The init endpoint validates against union(session cwds, pinned dirs); a
# freshly-started server with an empty store has neither.
PI_DIR="$HOME/.pi/dashboard"
mkdir -p "$PI_DIR"
# MERGE into an existing preferences file — never truncate a user's store
# (CodeRabbit round: `cat >` would clobber every other key).
node -e '
const fs = require("fs");
const p = process.argv[1] + "/preferences.json";
const target = process.argv[2];
let d = {};
try { d = JSON.parse(fs.readFileSync(p, "utf8")); } catch { /* fresh store */ }
const pins = Array.isArray(d.pinnedDirectories) ? d.pinnedDirectories : [];
if (!pins.includes(target)) pins.push(target);
d.pinnedDirectories = pins;
fs.writeFileSync(p, JSON.stringify(d, null, 2));
console.log("seeded pin:", target);
' "$PI_DIR" "$TARGET"

PATH="$STUB_BIN:$PATH" pi-dashboard start &
SERVER_PID=$!
cleanup() {
  pi-dashboard stop 2>/dev/null || true
  kill $SERVER_PID 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT

# Wait for the server.
ELAPSED=0
while [ $ELAPSED -lt 30 ]; do
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/health" 2>/dev/null || echo 000)" = "200" ] && break
  sleep 1
  ELAPSED=$((ELAPSED + 1))
done
if [ $ELAPSED -ge 30 ]; then
  echo "FAIL: server did not come up on $BASE"
  exit 1
fi


# The real $HOME is used, so compare its global skills before and after.
home_skills() { ls -lR "$HOME/.agents/skills" 2>/dev/null || echo absent; }
HOME_SKILLS_BEFORE="$(home_skills)"

# ── POST /api/openspec/init ──────────────────────────────────────────────────
# `pi-dashboard api` mints local proof; a bare curl is refused by the strict `requireLocalProof` default.
INIT_RESP="$(pi-dashboard api POST /api/openspec/init --port "$PORT" --data "{\"cwd\": \"$TARGET\"}" 2>&1 || true)"
if ! echo "$INIT_RESP" | grep -Eq '"success": *true'; then
  echo "FAIL: POST /api/openspec/init failed:"
  echo "$INIT_RESP"
  exit 1
fi

# X8: the stub must never have been invoked…
if [ -f "$STUB_MARKER" ]; then
  echo "FAIL: squatted PATH stub was invoked instead of the tool-registry binary"
  cat "$STUB_MARKER"
  exit 1
fi

# X12: `--tools pi` survived — the REAL CLI wrote the skills into the project…
if [ ! -f "$TARGET/.agents/skills/openspec-explore/SKILL.md" ]; then
  echo "FAIL: .agents/skills/openspec-explore/SKILL.md missing after init (--tools pi lost?)"
  ls -laR "$TARGET/.agents" "$TARGET/.pi" 2>/dev/null || true
  exit 1
fi
# …and not into the user's home.
if [ "$(home_skills)" != "$HOME_SKILLS_BEFORE" ]; then
  echo "FAIL: init changed $HOME/.agents/skills (--scope project lost?)"
  exit 1
fi
# …and the project side of init exists too.
if [ ! -d "$TARGET/openspec/changes" ]; then
  echo "FAIL: $TARGET/openspec/changes missing after init"
  exit 1
fi

# X12b/E27: signature recorded on init → update status is `up-to-date`
# (a freshly initialized project must not report `unknown` forever, and
# `unknown` must never present as stale).
sleep 1
STATUS="$(pi-dashboard api GET /api/openspec/update-status --port "$PORT" 2>/dev/null || true)"
if ! echo "$STATUS" | TARGET="$TARGET" node -e '
const rows = JSON.parse(require("fs").readFileSync(0, "utf8")).data.statuses;
const mine = rows.filter((r) => r.cwd === process.env.TARGET).map((r) => r.status);
process.exit(mine.length === 1 && mine[0] === "up-to-date" ? 0 : 1)'; then
  echo "FAIL: update-status for target is not up-to-date after init:"
  echo "$STATUS"
  exit 1
fi

echo "PASS: openspec init endpoint (X8 stub avoided, X12 skills chain intact, status up-to-date)"
