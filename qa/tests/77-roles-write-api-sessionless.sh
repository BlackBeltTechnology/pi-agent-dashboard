#!/usr/bin/env bash
# Test: role writes work with ZERO pi sessions connected (test-plan #C19,
# task 6.24; divergence 2 — session-less write).
#
# The roles plugin's REST routes write providers.json themselves (host
# `providersFile` service), so a freshly started dashboard with no session must
# accept a batch write and a preset load, land both on disk with mode 0600, and
# reflect them in `GET /api/roles`. Before P6 these writes rode a WS verb
# through a live pi session.
#
# Hermetic: throwaway HOME with a providers.json holding a credential, two
# presets (Anthropic active, Proxy). Ports 18877/19877. SKIPS when
# `pi-dashboard` or `node` is absent.
#
# See change: extract-roles-from-core (design D6; test-plan #C19).
set -euo pipefail

echo "=== Test: role writes answerable session-less (C19) ==="

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

if ! command -v pi-dashboard >/dev/null 2>&1; then
  echo "SKIP: pi-dashboard not on PATH"; exit 0
fi
if ! command -v node >/dev/null 2>&1; then
  echo "SKIP: node not on PATH"; exit 0
fi

PORT=18877
GATEWAY=19877
QA_HOME=""
SRV_PID=""

cleanup() {
  [ -n "$QA_HOME" ] && HOME="$QA_HOME" pi-dashboard stop >/dev/null 2>&1 || true
  [ -n "$SRV_PID" ] && kill -9 "$SRV_PID" 2>/dev/null || true
  [ -n "$QA_HOME" ] && rm -rf "$QA_HOME" 2>/dev/null || true
}
trap cleanup EXIT

if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://localhost:$PORT/api/health" 2>/dev/null)" = "200" ]; then
  echo "FAIL: something is already serving on port $PORT"; exit 1
fi

QA_HOME="$(mktemp -d "${TMPDIR:-/tmp}/qa-roles-write-XXXXXX")"
mkdir -p "$QA_HOME/.pi/dashboard" "$QA_HOME/.pi/agent"
FP="$QA_HOME/.pi/agent/providers.json"
cat > "$FP" <<'JSON'
{
  "providers": { "anthropic": { "apiKey": "sk-QA-PLANT" } },
  "roles": { "fast": "anthropic/claude-haiku-4-5", "planning": "anthropic/claude-opus-4-5" },
  "rolePresets": [
    { "name": "Anthropic", "roles": { "fast": "anthropic/claude-haiku-4-5", "planning": "anthropic/claude-opus-4-5" } },
    { "name": "Proxy", "roles": { "fast": "proxy/haiku", "planning": "proxy/opus-5-5" } }
  ],
  "activePreset": "Anthropic"
}
JSON
chmod 0644 "$FP"

HOME="$QA_HOME" PI_CODING_AGENT_DIR="$QA_HOME/.pi/agent" pi-dashboard start --port "$PORT" --pi-port "$GATEWAY" --no-tunnel \
  > "$QA_HOME/start.log" 2>&1 &
SRV_PID=$!

WAITED=0
while [ "$WAITED" -lt 90 ]; do
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://localhost:$PORT/api/health" 2>/dev/null)" = "200" ] && break
  sleep 2; WAITED=$((WAITED + 2))
done
[ "$WAITED" -lt 90 ] || { echo "FAIL: dashboard never started"; sed -n '1,40p' "$QA_HOME/start.log"; exit 1; }

# Session-less on purpose: no pi session is spawned.
SESSIONS="$(curl -s --max-time 5 "http://localhost:$PORT/api/sessions" 2>/dev/null || true)"
if [ "$(printf '%s' "$SESSIONS" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const b=JSON.parse(s);const d=Array.isArray(b)?b:b.data;process.stdout.write(String(Array.isArray(d)?d.length:-1))}catch{process.stdout.write('-1')}})")" != "0" ]; then
  echo "FAIL: expected zero sessions, got: $(printf '%s' "$SESSIONS" | head -c 200)"; exit 1
fi

post() { # <path> <json> → HTTP status (body in $QA_HOME/resp.json)
  curl -s -o "$QA_HOME/resp.json" -w '%{http_code}' --max-time 10 -X POST \
    -H 'content-type: application/json' --data "$2" "http://localhost:$PORT$1" 2>/dev/null || true
}

STATUS="$(post /api/plugins/roles/batch '{"preset":"Anthropic","set":{"fast":"anthropic/claude-haiku-4-5:low"}}')"
case "$STATUS" in 2??) ;; *) echo "FAIL: batch write returned $STATUS"; head -c 400 "$QA_HOME/resp.json"; exit 1 ;; esac
if grep -q "sk-QA-PLANT" "$QA_HOME/resp.json"; then echo "FAIL: batch response echoes a credential"; exit 1; fi

STATUS="$(post /api/plugins/roles/preset '{"action":"load","name":"Proxy"}')"
case "$STATUS" in 2??) ;; *) echo "FAIL: preset load returned $STATUS"; head -c 400 "$QA_HOME/resp.json"; exit 1 ;; esac

# On disk: the Anthropic preset keeps the batch write, the live map is Proxy's, mode 0600, creds intact.
node -e '
const fs = require("fs");
const f = process.argv[1];
const j = JSON.parse(fs.readFileSync(f, "utf8"));
const fail = (m) => { console.log("FAIL: " + m); process.exit(1); };
const anth = (j.rolePresets || []).find((p) => p.name === "Anthropic");
if (!anth || anth.roles.fast !== "anthropic/claude-haiku-4-5:low") fail("Anthropic preset lost the batch write: " + JSON.stringify(anth));
if (j.activePreset !== "Proxy") fail("activePreset on disk = " + JSON.stringify(j.activePreset));
if (j.roles.fast !== "proxy/haiku") fail("live roles not loaded from Proxy: " + JSON.stringify(j.roles));
if (!j.providers || !j.providers.anthropic || j.providers.anthropic.apiKey !== "sk-QA-PLANT") fail("providers credentials changed");
if ((fs.statSync(f).mode & 0o777) !== 0o600) fail("file mode " + (fs.statSync(f).mode & 0o777).toString(8) + " (expected 600)");
' "$FP"

# GET /api/roles reflects both writes.
STATUS="$(curl -s -o "$QA_HOME/roles.json" -w '%{http_code}' --max-time 5 "http://localhost:$PORT/api/roles" 2>/dev/null || true)"
[ "$STATUS" = "200" ] || { echo "FAIL: GET /api/roles returned $STATUS"; exit 1; }
node -e '
const b = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const fail = (m) => { console.log("FAIL: " + m); process.exit(1); };
const active = (b.data || []).filter((g) => g.active);
if (active.length !== 1 || active[0].preset !== "Proxy") fail("active group is not Proxy: " + JSON.stringify(active.map((g) => g.preset)));
const anth = (b.data || []).find((g) => g.preset === "Anthropic");
const fast = anth && (anth.roles || anth.rows || []).find((r) => r.role === "fast");
if (!fast || fast.ref !== "anthropic/claude-haiku-4-5:low") fail("Anthropic fast row: " + JSON.stringify(fast));
' "$QA_HOME/roles.json"

echo "PASS: batch write + preset load landed session-less (0600, creds intact, GET /api/roles reflects both)"
