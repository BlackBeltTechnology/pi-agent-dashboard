#!/usr/bin/env bash
# Test: the dashboard's models.json writer produces a file real pi accepts (L01)
# and refuses within its lock budget while another PROCESS holds the lock (L02).
#
# Hermetic: throwaway PI_CODING_AGENT_DIR + HOME; the server store
# (`packages/server/src/auth/models-json-store.ts`) runs through tsx in a tiny
# fixture, no dashboard server. `SKIP:` + exit 0 when pi/node/the repo source is
# absent, matching the suite convention (cf. 56-custom-provider-startup-model.sh).
#
# L01: store writes a corp-llm block with an added model → `pi --list-models corp-llm`
#      exits 0 and lists corp-llm/new-model.
# L02: a second node process holds the models.json lock for 5 s → a store write from
#      another process reports provider_overrides.locked within 3 s; sha256 unchanged.
#
# See change: add-provider-advanced-settings (test-plan L01/L02).
set -euo pipefail

if ! command -v pi >/dev/null 2>&1; then
  echo "SKIP: pi not on PATH (models.json writer smoke requires pi installed)"
  exit 0
fi
if ! command -v node >/dev/null 2>&1; then
  echo "SKIP: node not on PATH"
  exit 0
fi

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

echo "=== Test: models.json writer (real pi load + cross-process lock) ==="

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." 2>/dev/null && pwd || true)"
STORE_SRC="$REPO_ROOT/packages/server/src/auth/models-json-store.ts"
LOCK_SRC="$REPO_ROOT/packages/server/src/auth/locked-json-file.ts"
TSX="$REPO_ROOT/node_modules/.bin/tsx"
if [ ! -f "$STORE_SRC" ] || [ ! -x "$TSX" ]; then
  echo "SKIP: server source or tsx not present — L1 vitest covers the logic"
  exit 0
fi

WORK="$(mktemp -d -t models-json-writer-XXXXXX)"
cleanup() {
  [ -n "${HOLDER_PID:-}" ] && kill -9 "$HOLDER_PID" 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT

export PI_CODING_AGENT_DIR="$WORK/agent"
mkdir -p "$PI_CODING_AGENT_DIR" "$WORK/home"

sha() { node -e 'const c=require("crypto"),f=require("fs");console.log(c.createHash("sha256").update(f.readFileSync(process.argv[1])).digest("hex"))' "$1"; }

# Fixture: one store write of a corp-llm block; prints the result as JSON.
cat > "$WORK/write.mts" <<EOF
import { writeModelsJsonBlock, readModelsJsonBlock } from "$STORE_SRC";
const read = await readModelsJsonBlock("corp-llm");
const revision = read.ok ? read.read.revision : "";
const t0 = Date.now();
const res = await writeModelsJsonBlock({
  provider: "corp-llm",
  block: {
    baseUrl: "http://127.0.0.1:9/v1",
    api: "openai-completions",
    apiKey: "sk-qa-smoke",
    models: [{ id: "new-model", name: "New Model" }],
  },
  revision,
  isBuiltIn: false,
  isSelfPointing: () => false,
});
const ms = Date.now() - t0;
console.log(JSON.stringify(res.ok ? { ok: true, ms } : { ok: false, code: res.refusal.code, ms }));
EOF

# ── L01: real pi loads the written file ───────────────────────────────────────
out="$(cd "$WORK" && "$TSX" "$WORK/write.mts")"
echo "store write: $out"
case "$out" in
  *'"ok":true'*) ;;
  *) echo "FAIL: L01 store write refused: $out"; exit 1 ;;
esac

set +e
list="$(cd "$WORK/home" && HOME="$WORK/home" env -u PI_DASHBOARD_BRIDGE -u PI_DASHBOARD_SOCKET -u PI_DASHBOARD_URL \
  pi --list-models corp-llm 2>&1)"
rc=$?
set -e
if [ "$rc" -ne 0 ]; then
  echo "FAIL: L01 pi --list-models exited $rc"; echo "$list"; exit 1
fi
if ! echo "$list" | grep -q "corp-llm" || ! echo "$list" | grep -q "new-model"; then
  echo "FAIL: L01 corp-llm/new-model not listed by pi"; echo "$list"; exit 1
fi
echo "PASS: L01 real pi accepted the written models.json"

# ── L02: cross-process lock contention ────────────────────────────────────────
cat > "$WORK/hold.mts" <<EOF
import { acquireLock } from "$LOCK_SRC";
import { writeFileSync } from "node:fs";
const release = await acquireLock(process.env.TARGET!, 2000, () => {});
writeFileSync(process.env.READY!, "1");
await new Promise((r) => setTimeout(r, 5000));
await release();
EOF

before="$(sha "$PI_CODING_AGENT_DIR/models.json")"
(cd "$WORK" && TARGET="$PI_CODING_AGENT_DIR/models.json" READY="$WORK/ready" "$TSX" "$WORK/hold.mts") &
HOLDER_PID=$!
for _ in $(seq 1 100); do [ -f "$WORK/ready" ] && break; sleep 0.1; done
[ -f "$WORK/ready" ] || { echo "FAIL: L02 lock holder never acquired the lock"; exit 1; }

out="$(cd "$WORK" && "$TSX" "$WORK/write.mts")"
echo "contended write: $out"
elapsed="$(echo "$out" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).ms))')"
[ "$elapsed" -lt 3000 ] || { echo "FAIL: L02 refusal took ${elapsed} ms (> 3000)"; exit 1; }
case "$out" in
  *'provider_overrides.locked'*) ;;
  *) echo "FAIL: L02 expected provider_overrides.locked, got $out"; exit 1 ;;
esac
after="$(sha "$PI_CODING_AGENT_DIR/models.json")"
[ "$before" = "$after" ] || { echo "FAIL: L02 models.json changed under a foreign lock"; exit 1; }
echo "PASS: L02 locked refusal, file unchanged"
wait "$HOLDER_PID" 2>/dev/null || true; HOLDER_PID=
