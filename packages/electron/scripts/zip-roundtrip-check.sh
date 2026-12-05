#!/usr/bin/env bash
#
# Guard (darwin): the macOS update ZIP must round-trip the packaged .app.
#
# The ZIP is what electron-updater hands Squirrel.Mac. It is extracted OUTSIDE
# the build tree ($RUNNER_TEMP, else $TMPDIR) and checked three ways:
#   1. Content manifest equality — every regular file (relative path · mode ·
#      sha256) and every symlink (relative path · readlink target) of the
#      source .app equals the extracted copy. This is the check with teeth
#      while builds are unsigned (CI's .app carries Electron's stale ad-hoc
#      seal, so codesign fails on the source too).
#   2. Structure — codesign-strict-check.sh on the extracted .app (ad-hoc signs
#      a copy, strict-verifies it: catches absolute / dangling symlinks).
#   3. Signature parity — `codesign --verify --deep --strict` gives the same
#      exit status on source and extracted (meaningful once Developer-ID signed).
# Nothing here signs or alters the shipped artifacts.
#
# Usage: zip-roundtrip-check.sh <source.app> <update.zip>
# Exit 0 OK; 1 mismatch (each differing path is named); 2 usage / extraction.
# ZIPCHECK_SKIP_CODESIGN=1 skips checks 2-3 (unit tests on a fixture bundle);
# they are skipped automatically where codesign does not exist.
#
# See change: add-macos-update-zip (design D4).
set -euo pipefail

SRC="${1:-}"
ZIP="${2:-}"
if [ -z "$SRC" ] || [ ! -d "$SRC" ] || [ -z "$ZIP" ] || [ ! -f "$ZIP" ]; then
  echo "usage: zip-roundtrip-check.sh <source.app> <update.zip>" >&2
  exit 2
fi
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

WORK="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/zipcheck.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

if command -v ditto >/dev/null 2>&1; then
  ditto -x -k "$ZIP" "$WORK/x"
else
  unzip -q "$ZIP" -d "$WORK/x"
fi
EXTRACTED="$(find "$WORK/x" -mindepth 1 -maxdepth 1 -name '*.app' -type d | head -1)"
if [ -z "$EXTRACTED" ]; then
  echo "::error::$ZIP holds no top-level .app bundle"
  find "$WORK/x" -maxdepth 2 | head -20 || true
  exit 2
fi
echo "zip-roundtrip-check: $ZIP → $EXTRACTED"

# 1. Manifest equality (python3: one pass, no per-file process spawn).
python3 - "$SRC" "$EXTRACTED" <<'PY'
import hashlib, os, stat, sys

def manifest(root):
    out = {}
    for dirpath, dirnames, filenames in os.walk(root):
        for name in dirnames + filenames:
            p = os.path.join(dirpath, name)
            rel = os.path.relpath(p, root)
            st = os.lstat(p)
            if stat.S_ISLNK(st.st_mode):
                out[rel] = f"symlink -> {os.readlink(p)}"
            elif stat.S_ISREG(st.st_mode):
                h = hashlib.sha256()
                with open(p, "rb") as fh:
                    for chunk in iter(lambda: fh.read(1 << 20), b""):
                        h.update(chunk)
                out[rel] = f"file {oct(stat.S_IMODE(st.st_mode))} {h.hexdigest()}"
    return out

src, ext = manifest(sys.argv[1]), manifest(sys.argv[2])
bad = 0
for rel in sorted(set(src) | set(ext)):
    a, b = src.get(rel, "absent"), ext.get(rel, "absent")
    if a != b:
        bad += 1
        print(f"::error::ZIP round-trip mismatch: {rel}: source [{a}] != extracted [{b}]")
if bad:
    print(f"zip-roundtrip-check: {bad} path(s) differ between the .app and its ZIP")
    sys.exit(1)
print(f"zip-roundtrip-check: manifest OK ({len(src)} files + symlinks)")
PY

if [ "${ZIPCHECK_SKIP_CODESIGN:-}" = "1" ] || ! command -v codesign >/dev/null 2>&1; then
  echo "zip-roundtrip-check: codesign checks skipped"
  exit 0
fi

# 2. Structure of the extracted bundle.
bash "$HERE/codesign-strict-check.sh" "$EXTRACTED"

# 3. Signature parity (vacuous while unsigned; both fail the same way).
src_rc=0; codesign --verify --deep --strict "$SRC" >/dev/null 2>&1 || src_rc=$?
ext_rc=0; codesign --verify --deep --strict "$EXTRACTED" >/dev/null 2>&1 || ext_rc=$?
if [ "$src_rc" != "$ext_rc" ]; then
  echo "::error::codesign --verify --deep --strict differs: source exit $src_rc, extracted exit $ext_rc"
  codesign --verify --deep --strict --verbose=2 "$EXTRACTED" || true
  exit 1
fi
echo "zip-roundtrip-check: OK (codesign --verify parity: exit $src_rc on both)"
