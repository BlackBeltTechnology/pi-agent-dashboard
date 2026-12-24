# Test Plan — port-blender-craft-skills

Stage: proposal   Generated: 2026-12-24

Levels are remapped to the configured ones: every automated row runs as vitest under `packages/blender/src/__tests__/*.test.ts` (L1, glob `packages/*/**/__tests__/*.test.ts`) — no L2/L3 level fits a package with no UI. Rows marked "(real WASM)" use the existing `BLENDER_WASM_E2E=1` self-gate; rows marked "(real native)" self-skip when no native Blender is discoverable (same pattern as `real-*.test.ts`). Timing rows follow the `*.budget.test.ts` convention.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Craft skills ship | BVA | L1 | automated | skill descriptions of 400, 401 chars; 8 skills in `pi.skills` | frontmatter guard + packaging test | 400 passes, 401 fails; `pi.skills` lists exactly nine skills (`blender` + 8) |
| E2 | Craft skills ship (discoverable) | EP | L1 | automated | `SKILL.md` containing `from bx import`, `blender -b --python`, `<package>/skills/`; a clean one | forbidden-string scan | each bad file fails naming the string; clean file passes |
| E3 | Tests and bytecode not shipped | EP | L1 | automated | package with `python-tests/` and `__pycache__/` present | `npm pack --dry-run` file list | zero entries matching `python-tests/` or `__pycache__/` |
| E4 | Scripts run only from manifest | decision-table | L1 | automated | `script` = `../../x.py`, `a/b.py`, `..`, `""`, `nope.py` (not in manifest), `build_part.py` (in manifest) | `blender_craft` call (fake supervisor) | first five: `script-not-found`, zero supervisor enqueues and zero native spawns; last: runs |
| E5 | Unreadable manifest or closure | fault-injection | L1 | automated | `manifest.json` containing `{`; separately a manifest listing a closure file absent from the package | call any script of that skill | `script-not-found` naming the skill; zero enqueues |
| E6 | Arguments typed by manifest | EP | L1 | automated | script with `--blend` (in) and `--save` (out); args `--blend parts/a.blend --save b.blend` | call with fake supervisor | script sees staged paths for both; `blender-out/b.blend` absent until result `ok:true`, present after |
| E7 | Arguments typed (indir) | BVA | L1 | automated | `--dir textures/` holding 3 files; then 64 files; then 65 files | call | 3 and 64 staged; 65 → `limit-exceeded` |
| E8 | Arguments typed (path safety) | decision-table | L1 | automated | value ∈ {`/etc/x.blend`, `~/x.blend`, `../../x.blend`, `parts/a.blend`} × flag ∈ {declared, undeclared} | call | absolute, `~`, `..` escape → `path-outside-root`; relative+declared runs; any undeclared path flag → `invalid-arguments`; no backend starts on errors |
| E9 | Default outputs | EP | L1 (real WASM) | automated | script writing `bx.io.out_dir()/report.json` and no out flag | run | file at `blender-out/report.json` |
| E10 | Spec files checked (escape) | EP | L1 | automated | spec with `/materials/0/texture` = `../../secret.png` | call | `path-outside-root`; zero enqueues |
| E11 | Spec files checked (wildcard) | EP | L1 | automated | pointer `/views/*/mask`, spec with 3 views each with a mask | call | all 3 masks staged and rewritten to staged paths |
| E12 | Spec files checked (default-deny) | EP | L1 | automated | strings `"see ../x.png"`, `"a.png"`, `"hello"` at unlisted fields | call | first two → `invalid-arguments`; `"hello"` accepted |
| E13 | Package files staged as archive | BVA | L1 | automated | input named `_craft.zip`; input under `_craft/x`; closure of 4 MiB and 4 MiB+1 byte | call / manifest-size test | both inputs → `invalid-arguments`; 4 MiB passes, 4 MiB+1 fails the manifest test |
| E14 | Package files outside root | EP | L1 (real WASM) | automated | project root without the package; script `build_part`; extra input `../x` | run | script executes with no `path-outside-root` for package files; `../x` → `path-outside-root` |
| E15 | Staging does not leak | state | L1 (real WASM) | automated | craft call A staging `a.json`; then `blender_python` listing `/in` and importing `bx` | call A then python | `/in` empty of A's files; `import bx` raises `ModuleNotFoundError` |
| E16 | Nonce result (forge) | fault-injection | L1 | automated | script stdout contains `\nBX_RESULT {"ok":true}` and no result file; arg value carrying that text | run with fake host | result `script-failed`, never success |
| E17 | Nonce result (SystemExit) | state | L1 (real WASM) | automated | script calls `io.fail("gate-failed", …)` then `raise SystemExit(1)` | run | code `gate-failed`; next call `sessionReset:false` |
| E18 | Nonce result (large) | BVA | L1 (real WASM) | automated | result JSON of 16 KiB and 20 KiB | run | both returned byte-identical |
| E19 | Result file is not an output | BVA | L1 | automated | outputs exactly at the output limit (`BLENDER_WASM_MAX_OUTPUT_MB=1`: 1 MiB) and 1 MiB+1 byte, each plus a result file | `jobs.ts` report | 1 MiB passes with no result file listed; 1 MiB+1 → `limit-exceeded` |
| E20 | Failure codes | decision-table | L1 | automated | result `{ok:false,code:C}` for C ∈ {`spec-invalid`,`gate-failed`,`script-failed`, absent, `bogus`} | run with fake host | codes map 1:1; absent or unknown → `script-failed` |
| E21 | Failed run commits nothing | state | L1 | automated | script writes `b.blend` then fails | run | `blender-out/` has no `b.blend` |
| E22 | Failure codes (consistency) | EP | L1 | automated | fixture scripts: bare `raise SystemExit(1)`, bare `io.result(ok=False)`, `io.fail(...)` | consistency test | first two fail the test, the third passes |
| E23 | Capabilities per script | decision-table | L1 | automated | backend ∈ {wasm, native} × need ∈ {mpfb, cycles, render, bake, subsurf, none} | call (fake) | `wasm`+any need declared `native` → `backend-unsupported` naming the need; supported combos run |
| E24 | Capabilities (consistency) | EP | L1 | automated | scripts calling `bx.render.silhouette_mask` (undeclared), importing `subprocess`/`urllib`/`socket`, and a clean one | consistency test | first three fail; clean passes |
| E25 | One backend per workflow | decision-table | L1 | automated | `.blend` sidecar ∈ {wasm, native, missing, wrong sha256} × reading backend ∈ {wasm, native} | call with the file as input | native: only a matching `native` sidecar passes, all others `backend-mismatch`; wasm: `native`-sidecar → `backend-mismatch`, others run |
| E26 | Live WASM scene protected | decision-table | L1 (real WASM) | automated | scene ∈ {user objects, factory Cube/Light/Camera, empty} × `wipesScene` ∈ {always, unless `--blend`} × flag/`reset` ∈ {none, `--blend`, `reset:true`} | call | user objects + wipe + no reset/flag → `reset-required` and scene unchanged; every other combination runs |
| E27 | Pristine scene reset flag | state | L1 (real WASM) | automated | freshly started server, factory scene, `wipesScene` script | first call | runs and returns `sessionReset:false` |
| E28 | Native isolated (argv/env) | EP | L1 | automated | script needs {none, mpfb}; parent env with `AWS_SECRET_ACCESS_KEY`, `GITHUB_TOKEN` | build native spawn (fake) | argv has `--background --disable-autoexec`; `--factory-startup` present iff no `mpfb`; env lacks both secrets; cwd is a fresh temp dir |
| E29 | Native isolated (unavailable) | fault-injection | L1 | automated | discovery finds no Blender | native call | `backend-unavailable` naming locations tried; zero spawns |
| E30 | Native isolated (autoexec) | EP | L1 (real native) | automated | `.blend` with an auto-run script writing `/tmp/pwned-<nonce>` | native call opens it | marker file absent |
| E31 | Native commit confined | decision-table | L1 | automated | `--save` ∈ {`../../etc/x.blend`, `b.blend`}; output size ∈ {1 MiB, 1 MiB+1} with limit 1 MiB | native call (fake child) | escape → `path-outside-root`, nothing written; `b.blend` committed on success; 1 MiB+1 → `limit-exceeded`, nothing committed |
| E32 | Craft CLI exit codes | decision-table | L1 | automated | each tool code from the spec's table, with and without `--json` | `pi-blender craft` (fake runner) | exit code 0/1/69/70 exactly per the spec table; `--json` prints one `{code,message}` object |
| E33 | Craft CLI (runtime gate) | EP | L1 | automated | Node 22 with `--backend wasm`; unknown script | CLI | exit `69` naming "Node 24 or newer"; unknown script exit `1`, code `script-not-found` |
| E34 | MCP deltas (tool list/codes) | EP | L1 | automated | server started | `tools/list`; call unknown tool `blender_render` | list is exactly `blender_python`, `blender_scene`, `blender_import`, `blender_export`, `blender_reset`, `blender_craft`, `sculta_eval`, `sculta_inspect`, `sculta_tx`, `sculta_export`, `render`; unknown tool still `invalid-arguments`; the 8 new codes are accepted |
| E35 | Native craft leaves pending reset | state | L1 | automated | Blender session lost to a crash, `sessionReset` pending | native `blender_craft` completes, then `blender_scene` | craft result `sessionReset:false`; `blender_scene` result `sessionReset:true` |
| E36 | Native craft timeout | BVA | L1 | automated | native script sleeping 30 s, `timeoutSec:1` | call | `timeout` code; child gone within 5 s; next `blender_scene` has `sessionReset:false` |
| E37 | Native craft cancel | state | L1 | automated | in-flight native call | client sends `notifications/cancelled` | no response; child gone within 5 s; no files under `outputDir`; next `blender_scene` `sessionReset:false` |
| E38 | JSPI gate not applied to native | EP | L1 | automated | server on Node 22, discoverable native Blender | native `blender_craft` | not `jspi-unavailable`; WASM `blender_craft` on the same server is `jspi-unavailable` |
| E39 | Idle clock ignores native calls | state | L1 | automated | `BLENDER_WASM_IDLE_SEC=2`, a `blender_python` call completed, native craft calls running for the next 3 s | wait 3 s then `blender_scene` | WASM host process ended; result `sessionReset:true` |
| E40 | Native child orphan exit | fault-injection | L1 (real native) | automated | native `blender_craft` running a 60 s script | SIGKILL the server process | no Blender process from that call after 10 s |
| E41 | Committed outputs self-contained | EP | L1 (real WASM) | automated | script saving a `.blend` referencing staged `wood.png` and a JSON containing the staging prefix | run, then open the `.blend` in a fresh session | image is packed; JSON has no staging prefix, only output-relative paths |
| E42 | Port parity tracked | EP | L1 | automated | `parity.json` mapping and the 79+2 source test file names | parity check | fails naming any unmapped source test file; passes when all mapped to kept/WASM-gated/excluded-with-reason |
| E43 | Craft skills ship (trigger phrases) | review | — | manual-only | the 8 trimmed descriptions beside the originals | human reads both | [judgment: trigger phrases preserved — no automatable observable] |
| E44 | Docs page | review | — | manual-only | `blender-craft-skills.mdx` rendered | human reads | [judgment: accurate, readable, caveats (native risk, backend-per-workflow) clear] |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | Runner overhead | tail-latency | L1 (real WASM, `*.budget.test.ts`) | automated | warm session; trivial script; closure of 20 files / 1 MiB; 20 paired calls vs bare `blender_python` | p95 overhead ≤ 1000 ms | 20 samples after 3 warm-ups |
| P2 | Package size budget | threshold | L1 | automated | packed tarball | shipped Python + references + data < 2 MB (tests excluded) | one pack |

### Frontend-quirk

none (no UI in this change).

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Native isolated | fault-injection (abort) | L1 | automated | native child exits 139 with no result file | native call | `script-failed` with stderr tail; no files committed |
| X2 | Results via nonce file | fault-injection | L1 | automated | result file empty (0 bytes) or `{` | run | `script-failed` with message "unreadable result"; never a crash |
| X3 | Craft runner on WASM | fault-injection (abort) | L1 | automated | WASM host dies mid-script | run (fake host) | `session-crashed`; next call `sessionReset:true` |
| X4 | Timeout (existing rule) | fault-injection (delay) | L1 (real WASM) | automated | script `while True: pass`, `timeoutSec:5` | WASM craft call | `timeout` within 10 s; host process gone 5 s later; next call `sessionReset:true` |

---

## Coverage summary

- Requirements covered: 17/17 (every ADDED requirement of `blender-craft-skills`; every MODIFIED delta: error codes/tool list E34, session reset E35, timeout E36, serial/cancel E37, JSPI gate E38, idle E39; CLI dispatch E32/E33; Agent skill and Recommended-extensions entries by E2/E34 and tasks 7.1; sculta tool list E34)
- Scenarios by class: edge 44 · perf 2 · frontend 0 · error 4
- Scenarios by level: L1 48 · manual-only 2
- Scenarios by disposition: automated 48 · manual-only 2

## New infra needed

- Python test runner script for native Blender (`python-tests/run.sh`, design Seams) — folded as task 3.3.
- `parity.json` + parity check (E42) — folded under task 8.1.
- Fake native spawn helper beside `fake-host-kit.ts` / `fake-renderer-kit.ts` (seam `CraftRunner` with fake native spawn).
