#!/usr/bin/env bash
# Test: two docs capture runs write the identical image set and identical
# relative-time labels (test-plan #X7). See change: add-end-user-docs.
#
# Maintainer-run from a repo checkout (needs docker); NOT in the VM run-all.sh
# list. SKIP (exit 0) without docker.
set -euo pipefail
echo "=== Test: docs capture reproducibility ==="

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PKG="$REPO/packages/docs-site"
command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1 || { echo "SKIP: docker unavailable"; exit 0; }

BACKUP="$(mktemp -d)"
cp -R "$PKG/public/screenshots" "$BACKUP/screenshots"
cp "$PKG/src/shots-manifest.json" "$BACKUP/shots-manifest.json"
cleanup() {
  rm -rf "$PKG/public/screenshots" && cp -R "$BACKUP/screenshots" "$PKG/public/screenshots"
  cp "$BACKUP/shots-manifest.json" "$PKG/src/shots-manifest.json"
}
trap cleanup EXIT

run_once() {
  local out="$1"
  node "$PKG/capture/run.mjs" >"$out.log" 2>&1 || { echo "FAIL: capture run failed (see $out.log)"; tail -20 "$out.log"; exit 1; }
  node -e 'const m=require(process.argv[1]);console.log(Object.keys(m.images).sort().join("\n"))' "$PKG/src/shots-manifest.json" >"$out.paths"
  node -e 'console.log(require(process.argv[1]).sessionCardText)' "$PKG/capture/out/coverage.json" >"$out.label"
}

T="$(mktemp -d)"
run_once "$T/a"
run_once "$T/b"

diff "$T/a.paths" "$T/b.paths" >/dev/null || { echo "FAIL (#X7): image path sets differ"; diff "$T/a.paths" "$T/b.paths" | head; exit 1; }
[ -s "$T/a.label" ] || { echo "FAIL (#X7): no session card label recorded"; exit 1; }
diff "$T/a.label" "$T/b.label" >/dev/null || { echo "FAIL (#X7): relative-time label differs: '$(cat "$T/a.label")' vs '$(cat "$T/b.label")'"; exit 1; }
echo "PASS (#X7): $(wc -l <"$T/a.paths" | tr -d ' ') identical image paths; label '$(cat "$T/a.label")'"
