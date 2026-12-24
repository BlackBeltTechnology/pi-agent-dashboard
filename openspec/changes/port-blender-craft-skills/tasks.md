# Tasks

Scenario-driven test tasks are folded in by plan-proposal step 3 (scenario-design). Tick each task as it is verified. Seams are those of design.md `## Seams under test`.

## 1. Runner core: manifests, staging, result file, WASM path

Blocked by: none

- [x] 1.1 Baseline green and spike recorded (`HOME=$(mktemp -d) npx vitest run packages/blender`; design.md Context)
- [ ] 1.2 Manifest schema + loader (`src/craft/manifest.ts`): allowlist lookup, name validation (no separators/`..`), typed args, spec pointers, closure resolution; verify by runner-seam unit tests incl. traversal
- [ ] 1.3 `bx` port to `.pi/skills/blender/scripts/` (`bx`, `common/`): nonce result file, `io.fail`, `io.safe_path`, no subprocess/network/`read_factory_settings`; verify by importing it in a WASM job
- [ ] 1.4 Bootstrap + `CraftRunner` WASM path via `Supervisor`: closure as `_craft.zip`, confined inputs, `indir`, `spec` pointers with `*`, default-deny for path-like strings, in-job scene probe, orphan watchdog, packing epilogue, path-flag rewriting, `SystemExit`/exception capture, nonce read, module cleanup, all-or-nothing commit; `jobs.ts` returns the reserved result file in its own report field; verify with fake-Supervisor tests and one `BLENDER_WASM_E2E` run (also settles that one op carries zip + inputs)
- [ ] 1.5 Closure/limit guard: each script's closure zip ≤ 4 MiB, user inputs keep 64 files / 256 MiB; verify with a manifest-size test over all skills
- [ ] 1.6 Failure-code consistency test: every failing exit and `io.result(ok=False)` goes through `io.fail`; verify the test fails on a fixture violating it
- [ ] 1.7 Package plumbing: `package.json` `pi.skills`/`files` (`!**/__pycache__`, `!**/python-tests`), `packaging.test.ts`; verify `npm pack --dry-run` shows no tests/bytecode
- [ ] 1.8 Test `packages/blender/src/__tests__/craft-tool.test.ts` (blender_craft tool seam; exemplar `packages/blender/src/__tests__/mcp-server.test.ts + helpers/mcp-client.ts`): script ∈ {`../../x.py`, `a/b.py`, `..`, empty, `nope.py`, `build_part.py`} · `blender_craft` call · first five `script-not-found` with zero supervisor enqueues and zero native spawns, last runs (test-plan #E4)
- [ ] 1.9 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): manifest `{` or a closure file missing from the package · call any script of that skill · `script-not-found` naming the skill, zero enqueues (test-plan #E5)
- [ ] 1.10 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): `--blend parts/a.blend --save b.blend` · call · script sees staged paths, `blender-out/b.blend` absent until `ok:true`, present after (test-plan #E6)
- [ ] 1.11 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): `--dir textures/` with 3, 64 and 65 files · call · 3 and 64 staged, 65 gives `limit-exceeded` (test-plan #E7)
- [ ] 1.12 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): value ∈ {`/etc/x.blend`, `~/x.blend`, `../../x.blend`, `parts/a.blend`} × flag ∈ {declared, undeclared} · call · escapes give `path-outside-root`, undeclared gives `invalid-arguments`, relative+declared runs, no backend starts on errors (test-plan #E8)
- [ ] 1.13 Test `packages/blender/src/__tests__/craft-real.test.ts` (real WASM seam; exemplar `packages/blender/src/__tests__/real-binary.test.ts`) (real WASM): script writing `bx.io.out_dir()/report.json`, no out flag · run · file at `blender-out/report.json` (test-plan #E9)
- [ ] 1.14 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): spec with `/materials/0/texture` = `../../secret.png` · call · `path-outside-root`, zero enqueues (test-plan #E10)
- [ ] 1.15 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): pointer `/views/*/mask` with 3 views · call · all 3 masks staged and rewritten (test-plan #E11)
- [ ] 1.16 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): strings `see ../x.png`, `a.png`, `hello` at unlisted fields · call · first two `invalid-arguments`, `hello` accepted (test-plan #E12)
- [ ] 1.17 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): inputs named `_craft.zip` and `_craft/x`; closures of 4 MiB and 4 MiB+1 · call and manifest-size check · both inputs `invalid-arguments`, 4 MiB passes, 4 MiB+1 fails (test-plan #E13)
- [ ] 1.18 Test `packages/blender/src/__tests__/craft-real.test.ts` (real WASM seam; exemplar `packages/blender/src/__tests__/real-binary.test.ts`) (real WASM): root without the package, script `build_part`, extra input `../x` · run · script runs with no package `path-outside-root`, `../x` gives `path-outside-root` (test-plan #E14)
- [ ] 1.19 Test `packages/blender/src/__tests__/craft-real.test.ts` (real WASM seam; exemplar `packages/blender/src/__tests__/real-binary.test.ts`) (real WASM): craft call staging `a.json`, then `blender_python` listing `/in` and importing `bx` · sequence · `/in` free of `a.json`, `import bx` raises `ModuleNotFoundError` (test-plan #E15)
- [ ] 1.20 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): stdout holding `BX_RESULT {"ok":true}` and no result file · run with fake host · `script-failed`, never success (test-plan #E16)
- [ ] 1.21 Test `packages/blender/src/__tests__/craft-real.test.ts` (real WASM seam; exemplar `packages/blender/src/__tests__/real-binary.test.ts`) (real WASM): script calls `io.fail("gate-failed")` then `raise SystemExit(1)` · run · code `gate-failed`, next call `sessionReset:false` (test-plan #E17)
- [ ] 1.22 Test `packages/blender/src/__tests__/craft-real.test.ts` (real WASM seam; exemplar `packages/blender/src/__tests__/real-binary.test.ts`) (real WASM): result JSON of 16 KiB and 20 KiB · run · returned byte-identical (test-plan #E18)
- [ ] 1.23 Test `packages/blender/src/__tests__/jobs.test.ts` (jobs.ts pure-function seam; exemplar `packages/blender/src/__tests__/jobs.test.ts`): outputs at 1 MiB and 1 MiB+1 with `BLENDER_WASM_MAX_OUTPUT_MB=1`, each plus a result file · `interpretResponse` · 1 MiB passes with no result file listed, 1 MiB+1 gives `limit-exceeded` (test-plan #E19)
- [ ] 1.24 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): result `ok:false` with code ∈ {`spec-invalid`, `gate-failed`, `script-failed`, absent, `bogus`} · run with fake host · mapped 1:1, absent/unknown give `script-failed` (test-plan #E20)
- [ ] 1.25 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): script writes `b.blend` then fails · run · `blender-out/` has no `b.blend` (test-plan #E21)
- [ ] 1.26 Test `packages/blender/src/__tests__/craft-package-content.test.ts` (package-content consistency seam; exemplar `packages/blender/src/__tests__/packaging.test.ts`): fixtures: bare `raise SystemExit(1)`, bare `io.result(ok=False)`, `io.fail(...)` · consistency test · first two fail, third passes (test-plan #E22)
- [ ] 1.27 Test `packages/blender/src/__tests__/craft-real.test.ts` (real WASM seam; exemplar `packages/blender/src/__tests__/real-binary.test.ts`) (real WASM): script saving a `.blend` using staged `wood.png` and a JSON with the staging prefix · run then open in a fresh session · image packed, JSON has output-relative paths only (test-plan #E41)
- [ ] 1.28 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): result file empty or `{` · run · `script-failed` with "unreadable result", no crash (test-plan #X2)
- [ ] 1.29 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): WASM host dies mid-script (fake host) · run · `session-crashed`, next call `sessionReset:true` (test-plan #X3)
- [ ] 1.30 Test `packages/blender/src/__tests__/craft-real.test.ts` (real WASM seam; exemplar `packages/blender/src/__tests__/real-binary.test.ts`) (real WASM): script `while True: pass`, `timeoutSec:5` · WASM craft call · `timeout` within 10 s, host gone 5 s later, next call `sessionReset:true` (test-plan #X4)
- [ ] 1.31 Test `packages/blender/src/__tests__/craft-overhead.budget.test.ts` (real WASM seam; exemplar `packages/blender/src/__tests__/real-binary.budget.test.ts`) (real WASM): warm session, trivial script, 20-file / 1 MiB closure, 20 paired calls vs bare `blender_python` · timing · p95 overhead ≤ 1000 ms after 3 warm-ups (test-plan #P1)
- [ ] 1.32 Test `packages/blender/src/__tests__/packaging.test.ts` (packaging seam; exemplar `packages/blender/src/__tests__/packaging.test.ts`): package with `python-tests/` and `__pycache__/` present · `npm pack --dry-run` list · zero matching entries (test-plan #E3)

## 2. Tool, CLI, native backend, backend rules

Blocked by: 1

- [ ] 2.1 `blender_craft` tool def + dispatch, new `TOOL_ERROR_CODES`, `touchesBlender`/`takeResetFor` read `args.backend`; verify mcp-server tests incl. tools/list, reset-flag and JSPI-gate behaviour for native
- [ ] 2.2 `pi-blender craft` verb (Supervisor lifecycle for `wasm`, usage text, `--json`, `--input`, `--out-dir`, exit-code table per the spec); verify cli tests
- [ ] 2.3 Native backend: argv builder (`--disable-autoexec`, MPFB factory-startup rule), scrubbed env, temp workdir, shared size limits and committer, ChildRegistry, timeout, `backend-unavailable`; verify with fake-spawn tests plus one native run
- [ ] 2.4 Native orphan exit (parent-death watchdog) with a kill-server test; verify no Blender process remains after 10 s
- [ ] 2.5 Backend rules: `.blend` sidecar (`backend`, `sha256`), `backend-mismatch`, `wipesScene` + `reset-required` (live-scene probe), `backend-unsupported`; verify runner-seam tests
- [ ] 2.6 Manifest-consistency test (needs, indirect helper use, `subprocess`/`urllib`/`socket` ban); verify it fails on fixtures with undeclared render and network use
- [ ] 2.7 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): backend ∈ {wasm, native} × need ∈ {mpfb, cycles, render, bake, subsurf, none} · call · wasm with a native-declared need gives `backend-unsupported` naming it, supported combinations run (test-plan #E23)
- [ ] 2.8 Test `packages/blender/src/__tests__/craft-package-content.test.ts` (package-content consistency seam; exemplar `packages/blender/src/__tests__/packaging.test.ts`): scripts calling `bx.render.silhouette_mask` undeclared, importing `subprocess`/`urllib`/`socket`, and a clean one · consistency test · first three fail, clean passes (test-plan #E24)
- [ ] 2.9 Test `packages/blender/src/__tests__/craft-runner.test.ts` (CraftRunner seam; exemplar `packages/blender/src/__tests__/supervisor.test.ts + helpers/fake-supervisor.ts`): `.blend` sidecar ∈ {wasm, native, missing, wrong sha256} × reading backend ∈ {wasm, native} · call · native passes only a matching `native` sidecar, wasm refuses `native`, all refusals `backend-mismatch` (test-plan #E25)
- [ ] 2.10 Test `packages/blender/src/__tests__/craft-real.test.ts` (real WASM seam; exemplar `packages/blender/src/__tests__/real-binary.test.ts`) (real WASM): scene ∈ {user objects, factory trio, empty} × `wipesScene` ∈ {always, unless `--blend`} × {none, `--blend`, `reset:true`} · call · only user objects + wipe + no flag/reset gives `reset-required` with scene unchanged (test-plan #E26)
- [ ] 2.11 Test `packages/blender/src/__tests__/craft-real.test.ts` (real WASM seam; exemplar `packages/blender/src/__tests__/real-binary.test.ts`) (real WASM): fresh server, factory scene, `wipesScene` script · first call · runs with `sessionReset:false` (test-plan #E27)
- [ ] 2.12 Test `packages/blender/src/__tests__/craft-native.test.ts` (CraftRunner seam with fake native spawn; exemplar `packages/blender/src/__tests__/render-module.test.ts + helpers/fake-renderer-kit.ts`): script needs ∈ {none, mpfb}; env with `AWS_SECRET_ACCESS_KEY` and `GITHUB_TOKEN` · build native spawn · argv has `--background --disable-autoexec`, `--factory-startup` iff no `mpfb`, env lacks both secrets, cwd a fresh temp dir (test-plan #E28)
- [ ] 2.13 Test `packages/blender/src/__tests__/craft-native.test.ts` (CraftRunner seam with fake native spawn; exemplar `packages/blender/src/__tests__/render-module.test.ts + helpers/fake-renderer-kit.ts`): discovery finds no Blender · native call · `backend-unavailable` naming locations tried, zero spawns (test-plan #E29)
- [ ] 2.14 Test `packages/blender/src/__tests__/craft-native-real.test.ts` (real native seam; exemplar `packages/blender/src/__tests__/real-lifecycle.test.ts`) (real native): `.blend` with an auto-run script writing `/tmp/pwned-<nonce>` · native call opens it · marker file absent (test-plan #E30)
- [ ] 2.15 Test `packages/blender/src/__tests__/craft-native.test.ts` (CraftRunner seam with fake native spawn; exemplar `packages/blender/src/__tests__/render-module.test.ts + helpers/fake-renderer-kit.ts`): `--save` ∈ {`../../etc/x.blend`, `b.blend`}, output 1 MiB and 1 MiB+1 with limit 1 MiB · native call (fake child) · escape `path-outside-root` writing nothing, success commits, 1 MiB+1 `limit-exceeded` committing nothing (test-plan #E31)
- [ ] 2.16 Test `packages/blender/src/__tests__/craft-cli.test.ts` (pi-blender craft CLI seam; exemplar `packages/blender/src/__tests__/cli.test.ts`): each tool code of the spec table, with and without `--json` · CLI with fake runner · exit exactly 0/1/69/70 per table, `--json` prints one `{code,message}` (test-plan #E32)
- [ ] 2.17 Test `packages/blender/src/__tests__/craft-cli.test.ts` (pi-blender craft CLI seam; exemplar `packages/blender/src/__tests__/jspi-gate.test.ts`): Node 22 with `--backend wasm`; unknown script · CLI · exit 69 naming "Node 24 or newer"; unknown script exit 1 with `script-not-found` (test-plan #E33)
- [ ] 2.18 Test `packages/blender/src/__tests__/craft-tool.test.ts` (blender_craft tool seam; exemplar `packages/blender/src/__tests__/mcp-server.test.ts + helpers/mcp-client.ts`): server started; call to `blender_render` · `tools/list` and unknown-tool call · list is exactly the 11 named tools incl. `blender_craft`, unknown tool `invalid-arguments`, the 8 new codes accepted (test-plan #E34)
- [ ] 2.19 Test `packages/blender/src/__tests__/craft-tool.test.ts` (blender_craft tool seam; exemplar `packages/blender/src/__tests__/mcp-lifecycle.test.ts`): Blender session lost to a crash, reset pending · native craft completes then `blender_scene` · craft `sessionReset:false`, `blender_scene` `sessionReset:true` (test-plan #E35)
- [ ] 2.20 Test `packages/blender/src/__tests__/craft-native.test.ts` (CraftRunner seam with fake native spawn; exemplar `packages/blender/src/__tests__/render-module.test.ts + helpers/fake-renderer-kit.ts`): native script sleeping 30 s, `timeoutSec:1` · call · `timeout`, child gone within 5 s, next `blender_scene` `sessionReset:false` (test-plan #E36)
- [ ] 2.21 Test `packages/blender/src/__tests__/craft-native.test.ts` (CraftRunner seam with fake native spawn; exemplar `packages/blender/src/__tests__/render-module.test.ts + helpers/fake-renderer-kit.ts`): in-flight native call · `notifications/cancelled` · no response, child gone within 5 s, no files under `outputDir`, next `blender_scene` `sessionReset:false` (test-plan #E37)
- [ ] 2.22 Test `packages/blender/src/__tests__/craft-tool.test.ts` (blender_craft tool seam; exemplar `packages/blender/src/__tests__/jspi-gate.test.ts`): Node 22 server with discoverable native Blender · native `blender_craft` and WASM `blender_craft` · native not rejected, WASM `jspi-unavailable` (test-plan #E38)
- [ ] 2.23 Test `packages/blender/src/__tests__/craft-tool.test.ts` (blender_craft tool seam; exemplar `packages/blender/src/__tests__/mcp-lifecycle.test.ts`): `BLENDER_WASM_IDLE_SEC=2`, `blender_python` done, native crafts for 3 s · wait then `blender_scene` · WASM host ended, `sessionReset:true` (test-plan #E39)
- [ ] 2.24 Test `packages/blender/src/__tests__/craft-native-real.test.ts` (real native seam; exemplar `packages/blender/src/__tests__/real-lifecycle.test.ts`) (real native): native craft running a 60 s script · SIGKILL the server · no Blender process from that call after 10 s (test-plan #E40)
- [ ] 2.25 Test `packages/blender/src/__tests__/craft-native.test.ts` (CraftRunner seam with fake native spawn; exemplar `packages/blender/src/__tests__/render-module.test.ts + helpers/fake-renderer-kit.ts`): native child exits 139 with no result file · native call · `script-failed` with stderr tail, nothing committed (test-plan #X1)

## 3. Hard-surface skill

Blocked by: 2

- [ ] 3.1 Move `material_presets` and transitive imports (`_mat_lib`, …) to `common/`; copy hard-surface scripts, assets, references; manifest entries (`lod_chain` native); verify consistency tests and closure sizes
- [ ] 3.2 `SKILL.md` (≤ 400-char description keeping triggers, routing, Sculta note) and registration in `pi.skills`; verify the frontmatter guard
- [ ] 3.3 Python tests to `python-tests/blender-hard-surface-modeling/` with the native/WASM runner script; verify green on native and the WASM subset

## 4. Object animation and materials

Blocked by: 3

- [ ] 4.1 object-animation: scripts, manifest, skill, registration, tests (verify as 3.1-3.3)
- [ ] 4.2 materials-texturing: scripts, manifest (bake `native`; `fetch_pbr` not shipped; `apply_pbr_set` `--dir` as `indir`; images packed on save), skill, registration, tests

## 5. Camera, lighting-render, reference-modeling

Blocked by: 4

- [ ] 5.1 camera-cinematography: scripts, manifest (contact sheets/`previs_sheet` `render` need), skill, registration, tests
- [ ] 5.2 lighting-render: scripts, manifest (`world_hdri`: delete the `urllib` import and fetch path, keep the offline functions `light_rig` imports; Cycles `native`), skill, registration, tests
- [ ] 5.3 reference-modeling: scripts, manifest (`fit_report`, `silhouette_iou`, `visual_hull` `native`; `ref_setup` writes output-relative paths; spec pointers with `*`), skill, registration, tests

## 6. Human and character animation

Blocked by: 5

- [ ] 6.1 human-character: scripts, manifest (MPFB scripts `native`; `install_mpfb` not shipped; `import_character` `--texture-dir` as `indir`), skill, registration, tests
- [ ] 6.2 character-animation: scripts, manifest (`bone_maps/*.json` staged as data), skill, registration, tests

## 7. User documentation

Blocked by: 6

- [ ] 7.1 `blender` skill routing table, README, DOX rows for new folders, NOTICE carry-over (incl. pallet-rack licence check), `recommended-extensions.ts` + tests; verify `HOME=$(mktemp -d) npx vitest run packages/shared/src/__tests__/recommended-extensions.test.ts packages/blender`
- [ ] 7.2 Create `packages/docs-site/src/content/docs/tools/blender-craft-skills.mdx`, register in `packages/docs-site/src/docs-registry.ts`, add the bullet to `docs/user-features.md` (DocScribe) mapped in `packages/docs-site/src/user-features-map.json`, add inventory exclusions if needed; verify `pnpm --filter ./packages/docs-site build`, `check-frames`, `check-inventory`
- [ ] 7.3 Promote the durable decisions (design.md 1-4, 7-9) into `docs/architecture.md` via DocScribe; verify the doc names each decision
- [ ] 7.4 Manual check: read the rendered `blender-craft-skills.mdx` for accuracy, readability and clear native-risk and one-backend-per-workflow caveats (test-plan: manual-only, #E44)

## 8. Integration verification

Blocked by: 7

- [ ] 8.1 Parity table below complete (no unmapped source test); `npm test`, quality ratchet, `BLENDER_WASM_E2E=1` run, forbidden-string scan of every `SKILL.md`
- [ ] 8.2 Test `packages/blender/src/__tests__/craft-package-content.test.ts` (package-content consistency seam; exemplar `packages/blender/src/__tests__/packaging.test.ts`): descriptions of 400 and 401 chars; 8 skills in `pi.skills` · frontmatter guard and packaging test · 400 passes, 401 fails, `pi.skills` lists nine skills (test-plan #E1)
- [ ] 8.3 Test `packages/blender/src/__tests__/craft-package-content.test.ts` (package-content consistency seam; exemplar `packages/blender/src/__tests__/packaging.test.ts`): `SKILL.md` with `from bx import`, `blender -b --python`, `<package>/skills/`, and a clean one · forbidden-string scan · each bad file fails naming the string, clean passes (test-plan #E2)
- [ ] 8.4 Test `packages/blender/src/__tests__/craft-package-content.test.ts` (package-content consistency seam; exemplar `packages/blender/src/__tests__/packaging.test.ts`): `parity.json` and the 79+2 source test names · parity check · fails naming any unmapped file, passes when all mapped (kept/WASM-gated/excluded with reason) (test-plan #E42)
- [ ] 8.5 Test `packages/blender/src/__tests__/packaging.test.ts` (packaging seam; exemplar `packages/blender/src/__tests__/packaging.test.ts`): packed tarball · size check · shipped Python + references + data < 2 MB, tests excluded (test-plan #P2)
- [ ] 8.6 Manual check: compare the 8 trimmed skill descriptions with the originals and confirm trigger phrases survive (test-plan: manual-only, #E43)

## Parity table (source `collection/skills/*/tests/test_*.py` -> disposition)
<!-- filled as each skill lands (groups 3-6) -->
