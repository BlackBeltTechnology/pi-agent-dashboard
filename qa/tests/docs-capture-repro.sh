#!/usr/bin/env bash
# Test: docs frame capture is reproducible and walks are isolated from each other
# (test-plan #E38, #E39). See changes: add-end-user-docs (X7), add-public-docs-animated-tutorials.
#
#   E38  CAPTURE_ONLY=<one still>,<one walk> twice  → identical frame path sets, captions, focus/crop boxes
#   E39  CAPTURE_ONLY=A,B vs CAPTURE_ONLY=B          → B's paths, captions and boxes identical
#        (A adds a folder in a fresh first-run harness, B opens a folder home; a fresh harness per walk
#        means A cannot leak into B)
#
# Maintainer-run from a repo checkout (needs docker); NOT in the VM run-all.sh
# list. SKIP (exit 0) without docker. CAPTURE_ONLY runs never promote, so the committed
# `frames/` stays untouched.
set -euo pipefail
echo "=== Test: docs capture reproducibility ==="

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PKG="$REPO/packages/docs-site"
command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1 || { echo "SKIP: docker unavailable"; exit 0; }

STILL="sessions"
WALK_A="first-run-add-folder"
WALK_B="workspace-open-folder-home"

# Normalised view of one run: every target's per-viewport frame files, captions, focus + crop boxes.
# `only` (optional) restricts the dump to one target name.
dump() {
  node -e '
    const fs = require("fs"), path = require("path");
    const out = process.argv[1], only = process.argv[2] || "";
    const rows = [];
    for (const f of fs.readdirSync(out).filter((x) => /^boot-\d+\.json$/.test(x))) {
      const { targets } = JSON.parse(fs.readFileSync(path.join(out, f), "utf8"));
      for (const [name, vps] of Object.entries(targets)) {
        if (only && name !== only) continue;
        for (const [vp, e] of Object.entries(vps)) {
          rows.push(`${name} ${vp} ${e.width}x${e.height} crop=${JSON.stringify(e.crop ?? null)}`);
          e.frames.forEach((fr, i) => rows.push(`  #${i + 1} ${fr.files.dark} ${fr.files.light} caption=${JSON.stringify(fr.caption ?? null)} focus=${JSON.stringify(fr.focus ?? null)}`));
        }
      }
    }
    console.log(rows.sort().join("\n"));
  ' "$PKG/capture/out" "${1:-}"
}

run_once() {
  local only="$1" out="$2"
  CAPTURE_ONLY="$only" node "$PKG/capture/run.mjs" >"$out.log" 2>&1 || { echo "FAIL: capture run failed (see $out.log)"; tail -20 "$out.log"; exit 1; }
  dump "${3:-}" >"$out.dump"
  find "$PKG/capture/.staging/frames" -name '*.html' | sed "s#^$PKG/capture/.staging/frames/##" | sort >"$out.paths"
}

T="$(mktemp -d)"

# ── E38 ──────────────────────────────────────────────────────────────────
run_once "$STILL,$WALK_A" "$T/a"
run_once "$STILL,$WALK_A" "$T/b"
diff "$T/a.paths" "$T/b.paths" >/dev/null || { echo "FAIL (#E38): frame path sets differ"; diff "$T/a.paths" "$T/b.paths" | head; exit 1; }
[ -s "$T/a.dump" ] || { echo "FAIL (#E38): no manifest piece recorded"; exit 1; }
diff "$T/a.dump" "$T/b.dump" >/dev/null || { echo "FAIL (#E38): captions or boxes differ"; diff "$T/a.dump" "$T/b.dump" | head; exit 1; }
echo "PASS (#E38): $(wc -l <"$T/a.paths" | tr -d ' ') identical frame paths; captions and boxes stable"

# ── E39 ──────────────────────────────────────────────────────────────────
run_once "$WALK_A,$WALK_B" "$T/ab" "$WALK_B"
run_once "$WALK_B" "$T/only-b" "$WALK_B"
[ -s "$T/only-b.dump" ] || { echo "FAIL (#E39): walk $WALK_B recorded nothing"; exit 1; }
diff "$T/ab.dump" "$T/only-b.dump" >/dev/null || { echo "FAIL (#E39): $WALK_B differs after $WALK_A ran first"; diff "$T/ab.dump" "$T/only-b.dump" | head; exit 1; }
grep "^$WALK_B/" "$T/ab.paths" >"$T/ab.b.paths" || true
grep "^$WALK_B/" "$T/only-b.paths" >"$T/only-b.b.paths" || true
diff "$T/ab.b.paths" "$T/only-b.b.paths" >/dev/null || { echo "FAIL (#E39): $WALK_B frame paths differ"; exit 1; }
echo "PASS (#E39): walk isolation holds ($WALK_B identical with and without $WALK_A)"
