## Context

See proposal.md (Why). Source: `~/Projects/blender-animation-skills/collection/skills` (router `blender` + 8 craft skills; 78 runnable scripts; `bx` ~630 lines). Scripts are standalone bpy files run as `blender -b --python x.py -- <flags>`; they take their own CLI flags (`--blend`, `--in`, `--out`, `--save`; only 7 take `--spec`), print `BX_RESULT {json}` without `error`/`code`, 42 end with `raise SystemExit(1)` on failure, 52 chain steps through `.blend`, ~12 touch `subprocess`/`urllib`, and several render indirectly (`lod_chain`, `previs_sheet`, `fit_report`, `silhouette_iou`, `render_preset`).

Target seams (verify while implementing):
- `packages/blender/src/mcp/tools.ts:271` — `blender_python` stages `inputs` via `readInputs(ctx.root, …)` (`src/mcp/workspace.ts:111-125`); limits at `workspace.ts:16-17`. Package files sit outside the root, so scripts cannot use this path.
- `packages/blender/src/host/jobs.ts:127-200` — wrapper runs user code, then writes the nonce status file; `:165-171` promotes `/out/*`; `src/host/host.ts:127` truncates output to 16 KiB.
- `packages/blender/src/host/protocol.ts:10-28` — closed `TOOL_ERROR_CODES`.
- `packages/blender/src/mcp/server.ts:44` (`touchesBlender`), `tools.ts:72-75` (`takeResetFor`) — idle timer and reset flag tied to every `blender_*` name.
- `packages/blender/src/render/blender-native.ts` — `discoverBlender`, `nativeArgv`, `scrubEnv`, always `--factory-startup`; its error advises Jolteon, so craft needs its own `backend-unavailable`.
- `packages/blender/src/__tests__/packaging.test.ts:74-86` — asserts `pkg.pi.skills`.

Spike (pinned runtime 0.0.5, Blender 5.3.0 Alpha, Node 26): a multi-file Python tree staged under `/in` imports through `sys.path`, `runpy` with custom `argv` works, ~1.4 s. This proves in-runtime mechanics only.

## Goals / Non-Goals

Goals: run the shipped scripts with their behaviour intact on WASM or native, safely, behind one tool and one CLI verb. Non-goals: see proposal.md.

## Decisions

1. **Python core, thin TypeScript shell.** (durable) bpy cannot be TypeScript; 19k tested lines are the value. TS owns staging, backend selection, result parsing, CLI/MCP and CI. Rejected: TS string builders (unreadable, untestable) and duplicated TS schemas (drift).
2. **Generic runner interface.** (durable) `blender_craft {skill, script, args[], inputs[], outputDir, backend, reset, timeoutSec}`; scripts keep their flags and a manifest types each path flag. Rejected: forcing a `spec.json` on all scripts (only 7 take one; a 78-script fork).
3. **Uniform path model.** (durable) Both backends use an input area and an output area (`/in`, `/out` on WASM; `<tmp>/in`, `<tmp>/out` on native). The runner stages `in`/`indir`/`spec` values via the root-confined reader, rewrites flags, checks `spec` files at manifest pointers (`*` wildcards; default-deny for unlisted path-like strings), and commits outputs under `outputDir` (default `blender-out`) only after `ok:true`. Scripts with default outputs write through `bx.io.out_dir()`. A bootstrap epilogue packs staged images into any saved `.blend` and rewrites staging prefixes in JSON outputs. Rejected: confining by script behaviour (scripts call `expanduser`, take embedded paths); `bx.io.safe_path` rejects `~`/absolute as defense in depth only. Residual risk (documented): a user `.blend` can reference host files by library or image path (read-only; autoexec is off).
4. **Closure staging.** (durable) The runner stages the closure as one reserved `_craft.zip` through its own Supervisor op (package files are trusted, user inputs are not); the bootstrap extracts it to a private dir and puts it on `sys.path`. One file keeps the 64-file input cap for users, and `jobs.ts:154` wipes `/in` per op so no staging leaks; the bootstrap also removes `bx*` from `sys.modules` after each call. Rejected: `blender_python` `inputs` (root confinement rejects package paths) and a second staging op (`/in` is wiped between ops). Task 1.4 verifies that one op carries zip + inputs.
5. **Result file.** The bootstrap gives `bx.io` a random-named file in a reserved dir; `jobs.ts` returns it in its own report field (not an output, not size-counted; `jobs.ts:212-220` keeps only `/out/u/` today, so the reserved dir is read separately). stdout markers are ignored. Bootstrap catches `SystemExit`/exceptions and keeps an existing result.
6. **Failure codes from scripts.** Port step: every failing exit and every `io.result(ok=False)` uses `bx.io.fail(code, …)` (`spec-invalid`, `gate-failed`, `script-failed`); a test forbids the bare forms.
7. **Script manifest as capability matrix.** (durable) Per script: backends, needs (`mpfb`, `cycles`, `render`, `bake`, `subsurf`), `wipesScene`, typed args, spec pointers, closure/data. A consistency test follows helper calls (`bx.render.*`, `reset_scene`, `open_mainfile`) and fails on undeclared use or any `subprocess`/`urllib`/`socket`. Rejected: runtime probing only (late failures).
8. **Native backend.** (durable, security) Own argv (not `nativeArgv`): `--background --disable-autoexec`, no `--factory-startup` only for `mpfb`; scrubbed env, temp workdir, same size limits via the shared reader/committer, ChildRegistry for cancel, timeout kills only the child. `ChildRegistry` only acts on graceful shutdown, so the bootstrap runs a watchdog thread that `os._exit`s when `os.getppid()` changes (parent SIGKILL) — required by "Shutdown leaves no Blender process". Shipped scripts only, none using the network. Rejected: reusing `nativeArgv` (`--factory-startup` disables MPFB). Residual: a shipped script's own bug runs with user privileges.
9. **One backend per workflow.** (durable) Explicit `backend` (default `wasm`, no `auto`); each committed `.blend` gets `<name>.blend.craft.json {backend, sha256}`; native refuses missing/foreign/stale sidecars (`backend-mismatch`), WASM refuses `native` ones; cross-backend hand-off is GLB. Rejected: auto switching (WASM `.blend` unreadable by native).
10. `wipesScene` (always, or unless a flag like `--blend`) WASM scripts need `reset: true` only when the live scene holds work; the bootstrap checks inside the same job (a pristine factory scene counts as empty), so no `blender_scene` call touches `sessionReset`.
11. Server accounting: `touchesBlender`/`takeResetFor` read `args.backend` for `blender_craft`; native calls neither count as WASM activity (idle clock), nor read the reset flag, nor face the JSPI gate, and use the same serial queue.
12. Packaging: skills under `.pi/skills/`, Python tests in `packages/blender/python-tests/`, `files` adds `!**/__pycache__`/`!**/python-tests`, `pi.skills` lists nine skills, `packaging.test.ts` updated; shared modules (`material_presets` with its `_mat_lib`/transitive imports) move to `.pi/skills/blender/scripts/common/` so P1 ships alone.
13. Skill text may call `render`, Sculta and `blender_craft`; descriptions are trimmed to 400 chars keeping trigger phrases, the rest moves to the body.

## Seams under test

- `blender_craft` tool through the mcp-server test harness (`src/__tests__/mcp-server.test.ts`): catches validation, confinement, code mapping, accounting; misses real Blender behaviour.
- `pi-blender craft` through `src/__tests__/cli.test.ts`: catches dispatch, flags, exit codes.
- `CraftRunner` with a fake Supervisor and fake native spawn `(new)`: catches staging, path rewriting, nonce results, SystemExit, sidecars without a runtime; a runtime-free seam keeps most tests fast.
- Pinned WASM runtime under `BLENDER_WASM_E2E=1` (existing): catches real staging and limits.
- Python tests on a discovered native Blender through a runner script `(new)`: catches bpy behaviour of ported scripts; skipped when absent.
- `jobs.ts` pure functions (`buildJobScript`, `interpretResponse`) via the existing `jobs.test.ts`: catches result-file exclusion and size accounting; misses the live runtime.
- `packaging.test.ts` (existing): catches `pi.skills`, description budget, tarball contents and size; misses runtime behaviour.
- Package-content consistency suite `(new)` (`craft-package-content.test.ts`): reads manifests, scripts, `SKILL.md` files and `parity.json`; catches undeclared needs, bare failure exits, forbidden strings, closure sizes and unmapped source tests; misses anything that only shows at run time.

## Risks / Trade-offs

- Script volume → phases, manifests, consistency tests, parity table.
- WASM divergence → manifest `native` marks; budgets and timeouts per script.
- Native trust → decisions 3, 8; residual risks documented in the skill and docs.
- Closure vs host op limits → measured in 1.4/1.5.
- Description budget → decision 13.

## Migration / Rollback

Additive. Revert = delete `src/craft`, skill folders, `python-tests`, verb, tool, codes, `jobs.ts` exclusion and restore `pi.skills`.
