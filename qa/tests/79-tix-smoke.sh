#!/usr/bin/env bash
# Test: `tix` from its packed packages, installed globally on a clean machine: the whole cycle incl. an attachment that
# goes through Git LFS and comes back in a fresh clone (test-plan #E69). Linux and macOS.
# Set TIX_TARBALLS to a directory with the two tarballs, or run from a checkout with installed dependencies.
# See change: ticket-handler-cli.
set -euo pipefail

echo "=== Test: tix install smoke (E69) ==="
for tool in node npm git; do command -v "$tool" >/dev/null || { echo "SKIP: $tool is not installed"; exit 0; }; done
git lfs version >/dev/null 2>&1 || { echo "FAIL: git-lfs is not provisioned (qa/packer/scripts)"; exit 1; }

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
fail() { echo "FAIL: $1"; exit 1; }

TARBALLS="${TIX_TARBALLS:-}"
if [ -z "$TARBALLS" ]; then
  [ -d "$REPO_ROOT/node_modules/typescript" ] || { echo "SKIP: no TIX_TARBALLS, and the checkout has no dependencies to build with"; exit 0; }
  TARBALLS="$WORK/tarballs"
  mkdir "$TARBALLS"
  for package in tix-api tix; do (cd "$REPO_ROOT/packages/$package" && npm pack --silent --pack-destination "$TARBALLS" >/dev/null); done
fi

export npm_config_prefix="$WORK/prefix" HOME="$WORK/home" TIX_NO_UPDATE_CHECK=1 USER="qa"
unset TIX_ROOT TIX_BASE TIX_PERSON PI_SESSION_ID 2>/dev/null || true
mkdir -p "$HOME" "$npm_config_prefix"
npm install -g --no-audit --no-fund --silent "$TARBALLS"/*.tgz
export PATH="$WORK/prefix/bin:$PATH"
git config --global user.name qa
git config --global user.email qa@example.com
git config --global init.defaultBranch develop
git lfs install --skip-repo >/dev/null

tix --version
cd "$WORK"
git init -q --bare origin.git
git init -q repo && cd repo
git lfs install --local >/dev/null
git remote add origin "file://$WORK/origin.git"
tix init --prefix T
tix new Task "smoke"
tix move T-1 in-progress
node -e 'require("fs").writeFileSync("../shot.png", require("crypto").randomBytes(100000))'
ID=$(tix attach T-1 ../shot.png --json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).result.attachment.id')
tix validate
git add -A && git commit -q -m "tickets"
git push -q -u origin develop

git clone -q "file://$WORK/origin.git" "$WORK/clone" && cd "$WORK/clone"
FILE=$(ls tickets/T-1/attachments/*shot.png)
head -c 40 "$FILE" | grep -q "git-lfs" || fail "a fresh clone downloaded the attachment"
tix fetch T-1 "$ID"
WANT=$(tix show T-1 --json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).result.attachments[0].sha256')
GOT=$(node -p 'require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex")' "$FILE")
[ "$WANT" = "$GOT" ] || fail "the fetched file has the hash $GOT, the ticket says $WANT"
cmp -s "$FILE" "$WORK/shot.png" || fail "the fetched file differs from the attached one"
tix validate

echo "PASS: tix install smoke"
