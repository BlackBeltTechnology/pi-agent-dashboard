#!/usr/bin/env bash
# Run the Python tests of the craft skills.
#   bash python-tests/run.sh [--wasm] [skill-name] [test-name-fragment]
# Default: every test on a native Blender ($BLENDER_BIN, `blender` on PATH, or the macOS bundle); exit 0 with a notice when
# none is found. A test with "# needs: mpfb" in its first 5 lines runs without --factory-startup and is skipped when MPFB is
# not installed. --wasm: the tests named in wasm-tests.txt, inside the pinned Blender WebAssembly runtime (needs Node 24+
# and a provisioned runtime; one session per test).
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "${1:-}" = "--wasm" ]; then
  shift
  cd "$HERE/.." && exec node --import tsx python-tests/run-wasm.ts "$@"
fi
SKILL="${1:-}"
NAME="${2:-}"

BLENDER="${BLENDER_BIN:-$(command -v blender || true)}"
[ -n "$BLENDER" ] || BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
[ -x "$BLENDER" ] || { echo "SKIP: no native Blender (set BLENDER_BIN)"; exit 0; }

mpfb_installed() {
  local d
  for d in "$HOME/Library/Application Support/Blender/"*/extensions/ "$HOME/.config/blender/"*/extensions/; do
    [ -d "$d" ] && find "$d" -maxdepth 2 -iname '*mpfb*' -type d 2>/dev/null | grep -q . && return 0
  done
  return 1
}

export PYTHONDONTWRITEBYTECODE=1
pass=0; fail=0; skip=0
shopt -s nullglob
for t in "$HERE"/*/test_*.py; do
  skill="$(basename "$(dirname "$t")")"
  name="$skill/$(basename "$t")"
  [ -z "$SKILL" ] || [ "$skill" = "$SKILL" ] || continue
  [ -z "$NAME" ] || [[ "$name" == *"$NAME"* ]] || continue
  args=(-b --python-exit-code 1)
  if head -n 5 "$t" | grep -q '# needs: mpfb'; then
    mpfb_installed || { echo "SKIP $name (MPFB is not installed)"; skip=$((skip + 1)); continue; }
  else
    args+=(--factory-startup)
  fi
  log="$(mktemp -t bx_test.XXXXXX)"
  if "$BLENDER" "${args[@]}" --python "$t" -- >"$log" 2>&1; then
    echo "PASS $name"; pass=$((pass + 1)); rm -f "$log"
  else
    echo "FAIL $name (log: $log)"; grep -vE '^(Blender|Read |$)' "$log" | tail -25 | sed 's/^/     | /'; fail=$((fail + 1))
  fi
done
echo "---- $pass passed, $fail failed, $skip skipped"
[ $((pass + fail + skip)) -gt 0 ] || { echo "no test matched"; exit 2; }
[ "$fail" -eq 0 ]
