#!/usr/bin/env bash
# scripts/test-standalone-npm-install.sh
#
# End-to-end smoke for the standalone npm install path:
#   1. npm pack every publishable workspace
#   2. install them into an isolated temp HOME with no pi installed
#   3. spawn pi-dashboard headless
#   4. poll /api/health until ok=true (or fail after 60s)
#   5. assert the web UI is reachable
#   6. tear down
#
# Probe rationale: after eliminate-electron-runtime-install (commit
# d3fe2163) the dashboard no longer installs pi lazily after server
# start — there is no "bootstrap" reconcile phase to wait for. The
# server is either listening on its port or it isn't, so a plain
# /api/health probe is the right readiness signal. 60s gives ample
# headroom for cold node startup on slow CI runners without making
# genuine failures hang the job.
#
# Usage:
#   ./scripts/test-standalone-npm-install.sh [--keep] [--port 18000]
#
# --keep: leave the temp HOME on disk for inspection
# --port: dashboard port (default 18000 to avoid colliding with a dev instance)
#
# Split-runtime modes (CI builds on one Node and installs/boots on another, e.g.
# the EOL Node 23 legs of _smoke.yml; see change: strip-only-native-ts-loader):
# --pack-only <dir>:  build the client, pack every workspace into <dir>, exit
# --tarballs <dir>:   skip build + pack, install the *.tgz already in <dir>
# --install-arg <a>:  extra argument for `npm install` (repeatable), e.g.
#                     --install-arg --engine-strict=false
# --closure-only:     install only the root package's dependency closure (what
#                     `npm i -g <root>` pulls), not all workspace tarballs
# --resolve-optional: after the boot checks, install each non-private tarball
#                     OUTSIDE the closure on its own (closure + that one tarball,
#                     a real `npm install --ignore-scripts`): proves each
#                     separately published package carries no remote/git
#                     dependency and installs without --legacy-peer-deps. No
#                     boot. (Not --package-lock-only / --dry-run: npm 12 refuses
#                     the registry URL of optional platform packages there.)
#                     (change: fix-npm12-remote-tarball-install)

set -euo pipefail

KEEP=0
PORT=18000
PACK_ONLY=""
TARBALLS_DIR=""
INSTALL_ARGS=()
CLOSURE_ONLY=0
RESOLVE_OPTIONAL=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --keep) KEEP=1; shift ;;
    --port) PORT="$2"; shift 2 ;;
    --pack-only) PACK_ONLY="$2"; shift 2 ;;
    --tarballs) TARBALLS_DIR="$2"; shift 2 ;;
    --install-arg) INSTALL_ARGS+=("$2"); shift 2 ;;
    --closure-only) CLOSURE_ONLY=1; shift ;;
    --resolve-optional) RESOLVE_OPTIONAL=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

TMP=$(mktemp -d -t pi-dash-standalone-XXXXXX)
TMP_HOME="$TMP/home"
PACK_DIR="$TMP/packs"
mkdir -p "$TMP_HOME" "$PACK_DIR"

cleanup() {
  if [[ -n "${SERVER_PID:-}" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null || true
    sleep 1
    kill -9 "$SERVER_PID" 2>/dev/null || true
  fi
  if [[ "$KEEP" -eq 1 ]]; then
    echo "[smoke] kept temp HOME at: $TMP_HOME"
  else
    rm -rf "$TMP"
  fi
}
trap cleanup EXIT

echo "[smoke] temp HOME: $TMP_HOME"
echo "[smoke] packing workspaces..."

if [[ -n "$TARBALLS_DIR" ]]; then
  PACK_DIR="$TARBALLS_DIR"
else
  # Build the web client first (its dist/ is shipped in the published tarball).
  ( cd packages/client && npm run build >/dev/null )

  # Pack root + every workspace under packages/. `npm pack --workspaces --include-workspace-root`
  # emits one .tgz per package into the cwd.
  if [[ -n "$PACK_ONLY" ]]; then
    mkdir -p "$PACK_ONLY"
    PACK_DIR="$(cd "$PACK_ONLY" && pwd)"
  fi
  (
    cd "$PACK_DIR"
    npm --prefix "$REPO_ROOT" pack --workspaces --include-workspace-root --pack-destination "$PACK_DIR" >/dev/null
  )
fi
TGZS=("$PACK_DIR"/*.tgz)
echo "[smoke] packed ${#TGZS[@]} tarballs"

# Split the tarballs into the root package's dependency closure (CLOSURE_TGZS) and
# the separately published, non-private rest (OPTIONAL_TGZS), reading each tarball's own
# package.json (dependencies + optionalDependencies, same edges npm follows).
CLOSURE_TGZS=()
OPTIONAL_TGZS=()
# Same index as OPTIONAL_TGZS: tab-separated tarballs of its workspace dependencies
# outside the closure, which the same release publishes.
OPTIONAL_SIBLINGS=()
# Captured first so a node/tar failure stops the script under `set -e` (a failed
# process substitution would silently leave both arrays empty).
SPLIT=$(node "$REPO_ROOT/scripts/lib/split-publish-tarballs.mjs" "${TGZS[@]}")
while IFS=$'\t' read -r KIND FILE SIBLINGS; do
  [[ -n "$KIND" ]] || continue
  if [[ "$KIND" == "closure" ]]; then CLOSURE_TGZS+=("$FILE"); else OPTIONAL_TGZS+=("$FILE"); OPTIONAL_SIBLINGS+=("$SIBLINGS"); fi
done <<< "$SPLIT"
echo "[smoke] ${#CLOSURE_TGZS[@]} tarballs in the root dependency closure, ${#OPTIONAL_TGZS[@]} published separately (non-private)"
if [[ "$CLOSURE_ONLY" -eq 1 ]]; then
  if [[ ${#CLOSURE_TGZS[@]} -eq 0 ]]; then
    echo "[smoke] FAIL: --closure-only found no root package tarball" >&2
    exit 1
  fi
  TGZS=("${CLOSURE_TGZS[@]}")
fi
if [[ -n "$PACK_ONLY" ]]; then
  echo "[smoke] --pack-only: tarballs in $PACK_DIR"
  exit 0
fi

# Install into an isolated prefix under TMP_HOME. We use a project-local install
# (npm i <tgz> ...) into a fresh package dir so the resolution chain mirrors what
# `npm i -g <root-tgz>` would do (each workspace is published independently to npm).
INSTALL_DIR="$TMP_HOME/pi-dashboard-install"
mkdir -p "$INSTALL_DIR"
( cd "$INSTALL_DIR" && npm init -y >/dev/null )

echo "[smoke] installing tarballs into ${INSTALL_DIR}..."
( cd "$INSTALL_DIR" && npm install "${TGZS[@]}" --no-audit --no-fund ${INSTALL_ARGS[@]+"${INSTALL_ARGS[@]}"} 2>&1 | tail -3 )

BIN="$INSTALL_DIR/node_modules/.bin/pi-dashboard"
if [[ ! -x "$BIN" ]]; then
  echo "[smoke] FAIL: pi-dashboard bin not found at $BIN" >&2
  exit 1
fi

# The root tarball excludes tests + DOX sidecars under packages/; the boot below
# then proves nothing at runtime needed them. See change: check-root-package-imports.
ROOT_PKGS="$INSTALL_DIR/node_modules/@blackbelt-technology/pi-agent-dashboard/packages"
if [[ ! -d "$ROOT_PKGS" ]]; then
  echo "[smoke] FAIL: installed root has no packages/ at $ROOT_PKGS" >&2
  exit 1
fi
LEAKED=$(find "$ROOT_PKGS" \( -name __tests__ -o -name __fixtures__ -o -name __mocks__ \
  -o -name '*.test.*' -o -name '*.spec.*' -o -name AGENTS.md -o -name '*.AGENTS.md' \) -print)
if [[ -n "$LEAKED" ]]; then
  echo "[smoke] FAIL: installed root ships excluded files:" >&2
  echo "$LEAKED" | head -20 >&2
  exit 1
fi
echo "[smoke] ✓ installed root ships no tests or DOX sidecars"

echo "[smoke] launching pi-dashboard on port ${PORT}..."
HOME="$TMP_HOME" \
  PI_DASHBOARD_PORT="$PORT" \
  "$BIN" > "$TMP/server.log" 2>&1 &
SERVER_PID=$!
echo "[smoke] server pid: $SERVER_PID"

# Poll /api/health for up to 60s. See header rationale.
DEADLINE=$((SECONDS + 60))
READY=0
while [[ $SECONDS -lt $DEADLINE ]]; do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "[smoke] FAIL: server exited early; log:" >&2
    cat "$TMP/server.log" >&2
    exit 1
  fi
  # /api/health returns { ok: true, mode, uptime, ... } once the
  # server is listening. We only need a single 200-with-ok=true.
  if RESP=$(curl -fsS "http://localhost:$PORT/api/health" 2>/dev/null); then
    OK=$(echo "$RESP" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).ok===true?'true':'false')}catch{console.log('parse-error')}})")
    if [[ "$OK" == "true" ]]; then
      MODE=$(echo "$RESP" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).mode||'unknown')}catch{console.log('?')}})")
      UPTIME=$(echo "$RESP" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).uptime||0)}catch{console.log('?')}})")
      echo "[smoke] ✓ server healthy (mode=$MODE, uptime=${UPTIME}s)"
      READY=1
      break
    fi
  fi
  sleep 2
done

if [[ "$READY" -ne 1 ]]; then
  echo "[smoke] FAIL: /api/health did not return ok=true within 60s" >&2
  tail -50 "$TMP/server.log" >&2
  exit 1
fi

# Confirm UI is served.
if curl -fsS "http://localhost:$PORT/" > /dev/null; then
  echo "[smoke] ✓ web UI reachable"
else
  echo "[smoke] FAIL: web UI not reachable" >&2
  exit 1
fi

# The HTML sanitizer must work with whatever native canvas addon npm installed.
# See change: upgrade-server-libs (test-plan #E11).
if node "$REPO_ROOT/scripts/sanitizer-install-smoke.mjs" "$INSTALL_DIR"; then
  echo "[smoke] ✓ HTML sanitizer works"
else
  echo "[smoke] FAIL: HTML sanitizer broken in the installed server" >&2
  exit 1
fi

# The native strip-only loader must not leak experimental/deprecation noise on
# any supported Node line (22/24/25/26): its ExperimentalWarning filter is exact
# and Node 26 has no `stripTypeScriptTypes` experimental warning or DEP0205.
# Also (EOL Node 23.0-23.1, tier 3): the bundled `amaro` must resolve.
# Scans the foreground output AND the daemon log when one was written.
# See change: strip-only-native-ts-loader (test-plan #X1, #X2).
for LOG in "$TMP/server.log" "$TMP_HOME/.pi/dashboard/server.log"; do
  [[ -f "$LOG" ]] || continue
  if grep -qE "stripTypeScriptTypes is an experimental feature|DEP0205" "$LOG"; then
    echo "[smoke] FAIL: $LOG carries a type-stripping warning:" >&2
    grep -nE "stripTypeScriptTypes is an experimental feature|DEP0205" "$LOG" | head -5 >&2
    exit 1
  fi
done
echo "[smoke] ✓ no stripTypeScriptTypes ExperimentalWarning / DEP0205 in server logs"
for LOG in "$TMP/server.log" "$TMP_HOME/.pi/dashboard/server.log"; do
  [[ -f "$LOG" ]] || continue
  if grep -qE "MODULE_NOT_FOUND.*amaro|Cannot find (module|package) 'amaro'" "$LOG"; then
    echo "[smoke] FAIL: $LOG reports amaro unresolvable (tier 3 regression):" >&2
    grep -nE "amaro" "$LOG" | head -5 >&2
    exit 1
  fi
done
echo "[smoke] ✓ no MODULE_NOT_FOUND for amaro in server logs"

if [[ "$RESOLVE_OPTIONAL" -eq 1 ]]; then
  if [[ ${#OPTIONAL_TGZS[@]} -eq 0 ]]; then
    echo "[smoke] FAIL: --resolve-optional found no separately published tarball (split broken?)" >&2
    exit 1
  fi
  FAILED=()
  for I in "${!OPTIONAL_TGZS[@]}"; do
    OPT="${OPTIONAL_TGZS[$I]}"
    IFS=$'\t' read -r -a SIBS <<< "${OPTIONAL_SIBLINGS[$I]}"
    RDIR="$TMP/resolve-$(basename "$OPT" .tgz)"
    mkdir -p "$RDIR"
    ( cd "$RDIR" && npm init -y >/dev/null )
    if ( cd "$RDIR" && npm install --ignore-scripts --no-audit --no-fund \
          "${CLOSURE_TGZS[@]}" ${SIBS[@]+"${SIBS[@]}"} "$OPT" ${INSTALL_ARGS[@]+"${INSTALL_ARGS[@]}"} > "$RDIR/npm.log" 2>&1 ); then
      echo "[smoke] ✓ installs alone: $(basename "$OPT")"
    else
      echo "[smoke] FAIL: $(basename "$OPT") does not install alone; npm output:" >&2
      tail -15 "$RDIR/npm.log" >&2
      FAILED+=("$(basename "$OPT")")
    fi
  done
  if [[ ${#FAILED[@]} -gt 0 ]]; then
    echo "[smoke] FAIL: ${#FAILED[@]} separately published tarball(s) did not install alone: ${FAILED[*]}" >&2
    exit 1
  fi
  echo "[smoke] ✓ all ${#OPTIONAL_TGZS[@]} separately published tarballs install alone"
fi

echo "[smoke] ✓ standalone npm install smoke passed"
