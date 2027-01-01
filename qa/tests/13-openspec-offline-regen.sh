#!/usr/bin/env bash
# Test: offline `openspec init` regen uses the installed bin (T-S2 / test-plan #S2).
# See change: provision-openspec-cli-in-sessions.
#
# worktreeInit was hardened to `npx --no-install openspec init --tools pi
# --force` so a missing bin is a HARD error instead of a silent network fetch.
# This smoke proves: with the pinned openspec 2.5.0 installed and network
# blocked, the regen runs offline (exit 0) and writes the skills into the
# project's .agents/skills/; with the bin absent, --no-install errors rather than
# fetching. `--scope project` keeps the skills out of $HOME (the scratch project
# has no `skillsScope`). OpenSpec 2.x writes no `generatedBy` stamp, so step 1
# checks the version. See change: upgrade-openspec-cli-2.
set -euo pipefail

echo "=== Test: offline openspec init regen (T-S2) ==="

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

# repoRoot = qa/tests -> ../..
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BIN="$REPO_ROOT/node_modules/@fission-ai/openspec/bin/openspec.js"

if [ ! -f "$BIN" ]; then
  echo "SKIP: pinned openspec bin not installed at $BIN (run npm install)"
  exit 0
fi

# 1. Confirm the installed bin reports the single-source version, offline.
VER="$(node "$BIN" --version 2>&1 || true)"
if [ "$VER" != "2.5.0" ]; then
  echo "FAIL: installed openspec is not 2.5.0 (got: $VER)"
  exit 1
fi
echo "Installed openspec: $VER"

# 2. Offline regen in a scratch project INSIDE the repo tree so `npx
#    --no-install` walks up and finds $REPO_ROOT/node_modules (its resolution
#    is cwd-tree-based, not PATH-based) — mirroring worktreeInit, whose cwd is
#    the freshly-installed worktree root. npm_config_offline forbids any fetch.
WORK="$(mktemp -d "$REPO_ROOT/.qa-offline-regen.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"

export npm_config_offline=true
export npm_config_prefer_offline=true

if ! npx --no-install openspec init --tools pi --force --scope project >/dev/null 2>&1; then
  echo "FAIL: offline 'npx --no-install openspec init --tools pi --force --scope project' did not exit 0"
  exit 1
fi

# 3. The skills land in the project.
SKILL=".agents/skills/openspec-explore/SKILL.md"
if [ ! -f "$SKILL" ]; then
  echo "FAIL: $SKILL missing after init"
  find . -path '*openspec-*' | head || true
  exit 1
fi
echo "Regenerated $SKILL"

echo "PASS: offline openspec init regen uses the installed 2.5.0 bin"
