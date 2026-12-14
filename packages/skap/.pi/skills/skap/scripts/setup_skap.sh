#!/usr/bin/env bash
# Install skap (github.com/prometheion/skap, Apache-2.0) into ${SKAP_HOME:-~/.cache/pi-skap} and print its bin path.
# Needs Node >= 20, git, network.  Idempotent.  Prints:  SKAP_BIN=<path>
set -euo pipefail
HOME_DIR="${SKAP_HOME:-$HOME/.cache/pi-skap}"
command -v node >/dev/null || { echo "FAIL: node >= 20 required"; exit 2; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || { echo "FAIL: node >= 20 required"; exit 2; }
if [ ! -d "$HOME_DIR/.git" ]; then git clone --depth 1 https://github.com/prometheion/skap "$HOME_DIR"; fi
cd "$HOME_DIR"
[ -d node_modules ] || npm install --no-audit --no-fund
[ -d dist/app ] || npm run build
# Headless Chromium: skap's playwright wants one exact chromium_headless_shell revision.
# 1) try the normal download; 2) if the CDN is unreachable, symlink the newest cached revision to the wanted one.
chk() { node bin/skap.js check templates/starter.asset.js 2>&1; }
if ! chk | grep -q '^status:'; then
  npx playwright install chromium-headless-shell >/dev/null 2>&1 || true
fi
if ! chk | grep -q '^status:'; then
  CACHE="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"; [ -d "$CACHE" ] || CACHE="$HOME/.cache/ms-playwright"
  WANT="$(chk | grep -o 'chromium_headless_shell-[0-9]*' | head -1 || true)"
  HAVE="$(ls -d "$CACHE"/chromium_headless_shell-[0-9]* 2>/dev/null | sort -V | tail -1 || true)"
  if [ -n "$WANT" ] && [ -n "$HAVE" ]; then ln -sfn "$HAVE" "$CACHE/$WANT"; echo "NOTE: linked $WANT -> $(basename "$HAVE")"; fi
  chk | grep -q '^status:' || { echo "FAIL: headless chromium unavailable (see SKILL.md pitfalls)"; exit 3; }
fi
echo "SKAP_BIN=$HOME_DIR/bin/skap.js"
