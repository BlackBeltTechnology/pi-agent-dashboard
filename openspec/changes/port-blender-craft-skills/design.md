## Context

Source: `~/Projects/blender-animation-skills/collection` (router `blender` + 8 skills; `skills/blender/scripts/bx/` ~630 lines; per-skill scripts 1.6-3.9k lines). Scripts run as `blender -b --python x.py -- args`, print `BX_RESULT {json}`, import `bx` via `sys.path`.

Target: `packages/blender` (`src/host`, `src/mcp`, `src/render`). Backends: Blender-WASM (`blender_python`, `/in` `/out`, no subprocess/network, no Subsurf, Node 24 JSPI), Sculta, native Blender via `src/render/blender-native.ts`. Seams to verify while implementing and cite as path:line: `src/mcp/tools.ts`, `src/host/jobs.ts`, `src/render/blender-native.ts`, `src/bin/blender.ts`.

## Spike findings (P0, 2026-12, pinned runtime 0.0.5, Blender 5.3.0 Alpha, Node 26)

- `blender_python` with `inputs` staging 4 files (`spec.json`, `skill/bx/__init__.py`, `skill/bx/scene.py`, `skill/scripts/hello.py`) then `runpy.run_path` with custom `sys.argv` and `sys.path.insert(0, "/in/skill")`: multi-file package import works, `argv` is honoured, `BX_RESULT` line is returned in the tool text; ~1.4 s warm. Decision 4 is viable.
- Limits seen in `packages/blender/src/mcp/tools.ts:106` and `src/mcp/workspace.ts:111-121`: **at most 64 input files, 256 MiB total**, so the runner must stage only the script closure (a skill's scripts + `bx`, never references/assets). Largest source skill has 15 scripts + 6 `bx` files, well under 64.
- `bpy.ops.wm.read_factory_settings(use_empty=True)` on WASM prints a harmless but noisy `EXTENSIONS_OT_repo_sync already registered` traceback; scene reset in `bx.scene` must clear data blocks instead (no factory reload) on WASM.
- Package-local `npx vitest` in `packages/blender` uses a stale nested vitest 2.1.9 and crashes (`minThreads`); run from the repo root: `HOME=$(mktemp -d) npx vitest run packages/blender` (baseline: 16 files passed, 6 skipped; 487 tests passed, 45 skipped).
- Native Blender at `/opt/homebrew/bin/blender` (5.3) and Sculta 0.4.7 are present; Jolteon is `unsupported-platform` on this machine (macOS arm64), so `render` stills here use the `blender` backend.

## Decisions

1. **Python core, TS shell.** bpy cannot be TS. Keep the proven Python (adapted), write TS only for backend selection, staging, result parsing, capability probe, CLI/MCP, CI. Rejected: rewriting logic as TS string builders (unreadable, untestable, no new capability) and TS schemas duplicating Python's (drift).
2. **Specs are data.** `spec.json` is staged (`/in/spec.json` on WASM, temp file on native) and read with `json.load`. No spec value is placed into Python source. Python validates and emits `{"ok":false,"error":"spec-invalid","path":...}` in `BX_RESULT`.
3. **One result protocol.** One `BX_RESULT {json}` line; the runner extracts it and returns `{ok, result, logTail}`; maps to existing error codes plus `backend-unsupported`, `spec-invalid`, `gate-failed`. The runner does not interpret skill-specific fields.
4. **Run on both backends from the same files.** The runner stages the skill's `scripts/` tree (+ shared `bx`) to `/in` and runs a tiny bootstrap that sets `sys.path` and `runpy`s the chosen script with argv. Native runs the same bootstrap. Files over the input cap are trimmed to what the script imports (measure in P0).
5. **Capability matrix.** `src/craft/capabilities.ts` declares `wasm|native|unsupported` per feature with reasons; a probe script reports version, Subsurf, Cycles, MPFB, GPU. Native-only on WASM fails fast; `--backend auto` prefers WASM when supported, else discovered native, else the same error.
6. **No subprocess inside Python.** Scripts that spawn Blender (silhouette masks, contact sheets, `run.py`) are reworked: image/contact-sheet work moves to the TS shell using existing `render` outputs, or the feature is marked `native` until a dependency is justified.
7. **Phasing by risk and value;** hard-surface first (booleans/bevels work on WASM). Human-character (MPFB) is native-only.
8. **Tests.** Keep Python tests (native; WASM-gated subset), vitest for the TS shell. Parity table in `tasks.md`.

## Risks / Trade-offs

- Volume (~19k LOC to adapt, not rewrite): phases + parity table.
- WASM bpy gaps and 1.2 GB sessions: capability matrix, budgets, timeouts, E2E on the pinned runtime.
- Staged-tree size vs input cap: measure in P0, stage minimal closure.
- Package size: budget test (target Python + references < 2 MB).

## Migration / Rollback

Additive. Revert = delete `src/craft`, 8 skill dirs, `craft` verb and `blender_craft` tool entries.

## Resolved (user, P0)

- One `blender_craft` tool (`skill`, `script`, `spec`), not per-skill tools.
- The personal collection stays unchanged as the native-only superset.
- Implementation in an isolated worktree on a new branch.
- Multi-file staging via `/in` + `sys.path` works (spike), limited to 64 files / 256 MiB.

## Open Questions (remaining: none blocking P0)

- One `blender_craft` tool with a `skill`/`script` argument, or per-skill tools? (default one; revisit in doubt-review)
- Retire the personal collection after the port, or keep it as the native-only superset?
- Does `/in` staging allow a multi-file tree plus `sys.path` import on the pinned runtime? (P0 spike decides decision 4)
