#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Plugin E2E lanes (change: externalize-flows-and-subagents, tasks 6.2–6.14; design D9).
#
#   scripts/e2e-plugin-lane.sh runtime [playwright args…]   # both plugin tarballs installed as pi-package, trusted
#   scripts/e2e-plugin-lane.sh absent  [playwright args…]   # removal-tree harness, neither plugin
#
# 1. (runtime) build + `npm pack` both plugins in THIS tree (prepack rewrites claim modules to dist/client).
# 2. make the REMOVAL TREE (scripts/make-removal-tree.mjs) under $PI_LANE_ROOT (default ~/.cache/pi-e2e-plugin-lane;
#    NOT /tmp — the docker daemon must be able to mount it).
# 3. boot the docker test harness FROM the removal tree (docker/test-up.sh, PI_E2E_PLUGIN_LANE=<lane>).
# 4. (runtime) grant server trust + client pin through the trust endpoints, then restart so groups apply.
# 5. run Playwright in attach mode with PW_E2E_LANE=<lane>; default args = the lane's own specs.
# 6. ALWAYS tear down (trap) and delete the removal tree + tarballs unless PI_LANE_KEEP=1.
#
# Env: PI_LANE_ROOT, PI_LANE_KEEP=1, PI_LANE_GLOBAL_TIMEOUT_MS (default 1500000), PI_HARNESS_ALLOW_OVERSUBSCRIBE=1,
#      PI_LANE_PIN="flows subagents" (runtime lane: which plugins get their client pinned; default both),
#      PI_LANE_KEEP_UP=1 (debug: leave the harness running; you tear it down),
#      PI_LANE_SKIP_BUILD=1 (reuse tarballs already in $PI_LANE_ROOT/tarballs).
# ---------------------------------------------------------------------------
set -euo pipefail

LANE="${1:-}"
case "$LANE" in runtime|absent) shift ;; *) echo "usage: $0 runtime|absent [playwright args…]" >&2; exit 2 ;; esac

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LANE_ROOT="${PI_LANE_ROOT:-$HOME/.cache/pi-e2e-plugin-lane}"
case "$LANE_ROOT" in /tmp/*|/private/tmp/*) echo "PI_LANE_ROOT must not be under /tmp (docker cannot mount it)" >&2; exit 2 ;; esac
TREE="$LANE_ROOT/tree"
TARBALLS="$LANE_ROOT/tarballs"
GLOBAL_TIMEOUT="${PI_LANE_GLOBAL_TIMEOUT_MS:-1500000}"

TORN_DOWN=0
cleanup() {
  [ "$TORN_DOWN" = "1" ] && return
  if [ "${PI_LANE_KEEP_UP:-}" = "1" ]; then
    echo "e2e-plugin-lane: PI_LANE_KEEP_UP=1 — harness left running; tear down with: (cd $TREE && ./docker/test-down.sh)" >&2
    return
  fi
  TORN_DOWN=1
  if [ -f "$TREE/.pi-test-harness.json" ]; then
    (cd "$TREE" && ./docker/test-down.sh) || echo "e2e-plugin-lane: test-down failed" >&2
  fi
  if [ "${PI_LANE_KEEP:-}" != "1" ]; then rm -rf "$TREE" "$TARBALLS"; rmdir "$LANE_ROOT" 2>/dev/null || true; fi
  # prepack interrupted? restore the manifests.
  for p in flows-plugin subagents-plugin; do
    (cd "$REPO_ROOT/packages/$p" && node ../../scripts/build-plugin-client.mjs postpack . >/dev/null 2>&1) || true
  done
}
trap cleanup EXIT INT TERM

mkdir -p "$LANE_ROOT"
if [ "$LANE" = "runtime" ] && [ "${PI_LANE_SKIP_BUILD:-}" != "1" ]; then
  rm -rf "$TARBALLS"; mkdir -p "$TARBALLS"
  for p in flows-plugin subagents-plugin; do
    (cd "$REPO_ROOT/packages/$p" && npm run build:dashboard >/dev/null && npm pack --pack-destination "$TARBALLS" >/dev/null)
  done
fi

rm -rf "$TREE"
node "$REPO_ROOT/scripts/make-removal-tree.mjs" --out "$TREE" >/dev/null

(
  cd "$TREE"
  export PI_E2E_SEED=1 PI_TEST_PEERS=both PI_E2E_OAUTH=1 PI_E2E_CANARY=off PI_E2E_PLUGIN_LANE="$LANE" PI_E2E_PLUGIN_TARBALLS="$TARBALLS"
  ./docker/test-up.sh -d --build
)

PORT="$(node -p 'require(process.argv[1]).dashboardPort' "$TREE/.pi-test-harness.json")"
GWPORT="$(node -p 'require(process.argv[1]).gatewayPort' "$TREE/.pi-test-harness.json")"
PROJECT="$(node -p 'require(process.argv[1]).project' "$TREE/.pi-test-harness.json")"
CONTAINER="$(docker ps --filter "publish=$PORT" --format '{{.Names}}' | head -1)"

for _ in $(seq 1 120); do curl -sf "http://localhost:$PORT/api/health" >/dev/null && break; sleep 2; done
curl -sf "http://localhost:$PORT/api/health" >/dev/null || { echo "e2e-plugin-lane: harness never became healthy" >&2; exit 1; }

if [ "$LANE" = "runtime" ]; then
  # Grant through the trust endpoints from INSIDE the container (local-only, see tests/e2e/helpers/runtime-canary.ts).
  # The strict requireLocalProof default also needs the same-host operator token (read inside the container).
  in_ct() { docker exec "$CONTAINER" sh -c 'curl -s -X "$1" -H "x-pi-local-token: $(cat /home/pi/.pi/dashboard/local/token)" ${3:+-H "content-type: application/json" --data-binary "$3"} "http://127.0.0.1:$0$2"' "$PORT" "$1" "$2" "${3:-}"; }
  wait_health() { for _ in $(seq 1 90); do curl -sf "http://localhost:$PORT/api/health" >/dev/null && return 0; sleep 2; done; return 1; }
  # A pi-package server entry that registers HTTP routes cannot be added to a running server: grant server trust,
  # restart (the entry loads, its event groups merge), THEN pin the client hash (it only exists once the entry runs).
  for id in flows subagents; do in_ct POST "/api/plugins/$id/trust" '{"server":true}' >/dev/null; done
  in_ct POST /api/restart >/dev/null || true
  sleep 3
  wait_health || { echo "e2e-plugin-lane: server did not come back after the trust restart" >&2; exit 1; }
  for id in ${PI_LANE_PIN:-flows subagents}; do
    # Poll: /api/health can still answer from the old process right after the restart request, and the hash only
    # exists once the restarted server has loaded the plugin's server entry.
    sha=""
    for _ in $(seq 1 60); do
      sha="$(in_ct GET /api/plugins 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const r=JSON.parse(s).plugins.find(p=>p.id===process.argv[1]);process.stdout.write(r?.status?.client?.sha256??"")}catch{}})' "$id")"
      [ -n "$sha" ] && break
      sleep 2
    done
    [ -n "$sha" ] || { echo "e2e-plugin-lane: no client hash for $id — plugin not discovered or its server entry not loaded" >&2; exit 1; }
    in_ct POST "/api/plugins/$id/trust" "{\"sha256\":\"$sha\"}" >/dev/null
  done
  in_ct GET /api/plugins | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const p of JSON.parse(s).plugins.filter(p=>["flows","subagents"].includes(p.id)))console.log("[lane]",p.id,"source="+(p.source??p.status?.source),"delivery="+p.status?.client?.delivery,"refused="+(p.status?.client?.refusedReason??""))})'
fi

if [ "$#" -eq 0 ]; then
  if [ "$LANE" = "runtime" ]; then set -- flows-host-state-primitives plugin-lane-runtime; else set -- plugin-lane-absent; fi
fi

cd "$REPO_ROOT"
set +e
PW_E2E_USE_RUNNING=1 PW_E2E_PORT="$PORT" PW_GATEWAY_PORT="$GWPORT" PW_E2E_PROJECT="$PROJECT" PW_E2E_LANE="$LANE" \
  npx playwright test --global-timeout="$GLOBAL_TIMEOUT" "$@"
STATUS=$?
exit "$STATUS"
