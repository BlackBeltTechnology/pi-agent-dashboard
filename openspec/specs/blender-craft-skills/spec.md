# blender-craft-skills Specification

## Purpose
TBD - created by archiving change port-blender-craft-skills. Update Purpose after archive.

## Requirements

### Requirement: Craft skills ship in the blender package
The package SHALL ship eight craft skills (`blender-hard-surface-modeling`, `blender-reference-modeling`, `blender-materials-texturing`, `blender-lighting-render`, `blender-camera-cinematography`, `blender-object-animation`, `blender-human-character`, `blender-character-animation`), each registered in `pi.skills` with a description of at most 400 characters that keeps its trigger phrases.

#### Scenario: Skills are discoverable after install
- **WHEN** the package is installed and pi loads its skills
- **THEN** all eight names SHALL resolve alongside `blender`
- **AND** every `SKILL.md` SHALL use only `blender_craft`, `pi-blender craft`, `render` or Sculta tools, and none SHALL tell the agent to call `bx`, use a `<package>/skills/` path or run `blender -b --python`

#### Scenario: Tests and bytecode are not shipped
- **WHEN** the package tarball is packed
- **THEN** it SHALL contain no `python-tests/` and no `__pycache__/` entries

### Requirement: Scripts run only from the shipped manifest
`blender_craft` SHALL run a script only when `skill` and `script` name an entry in that skill's `manifest.json`; names containing a path separator or `..` SHALL be rejected as `script-not-found` before any backend starts.

#### Scenario: Traversal is rejected
- **WHEN** `blender_craft` is called with `script: "../../x.py"`
- **THEN** the result SHALL be `isError: true` with code `script-not-found` and no Blender SHALL start

#### Scenario: Unreadable manifest or closure
- **GIVEN** a skill whose `manifest.json` is not valid JSON, or whose manifest lists a closure file missing from the package
- **WHEN** one of its scripts is called
- **THEN** the result SHALL be `script-not-found` naming the skill, and no Blender SHALL start

### Requirement: Arguments are typed by the manifest and paths are rewritten
Each manifest entry SHALL type every path-valued flag as `in`, `indir`, `out`, `outdir` or `spec`. The runner SHALL stage `in`, `indir` (recursively, counted against the input limits) and `spec` values from the root-confined reader into the input area and rewrite them, and SHALL rewrite `out`/`outdir` values to the output area; committed outputs appear under `outputDir` (default `blender-out`) at the same relative path. A path-valued flag not declared in the manifest SHALL be `invalid-arguments`; an absolute or `~` value SHALL be `path-outside-root`. Extra `inputs` SHALL be staged at `in/<same relative path>`.

#### Scenario: Input and output flags
- **GIVEN** a script declared with `--blend` (`in`) and `--save` (`out`)
- **WHEN** it is called with `--blend parts/a.blend --save b.blend`
- **THEN** the script SHALL see staged paths, and `blender-out/b.blend` SHALL appear under the root only after a successful result

#### Scenario: Input directory
- **GIVEN** a script with `--dir` typed `indir`
- **WHEN** it is called with `--dir textures/`
- **THEN** every file below `textures/` SHALL be staged, within the input limits

#### Scenario: Absolute or undeclared path
- **WHEN** a call passes `--blend /etc/x.blend` or `--blend ~/x.blend`
- **THEN** the result SHALL be `path-outside-root` and no backend SHALL start
- **AND** a path flag missing from the manifest SHALL give `invalid-arguments`

#### Scenario: Default outputs
- **GIVEN** a script that writes files without an `out` flag
- **WHEN** it runs
- **THEN** it SHALL write them through `bx.io.out_dir()` and they SHALL commit under `outputDir`

### Requirement: Spec files are checked field by field
For an argument typed `spec`, the manifest SHALL list path-valued fields as JSON pointers that MAY use `*` for any array index or object key. The runner SHALL parse the staged spec and reject a listed field that is absolute, starts with `~` or escapes the root as `path-outside-root`, and SHALL stage and rewrite the referenced files. A reference SHALL be looked up next to the spec file first, then from the project root. A string elsewhere in the spec that contains a path separator or a known asset extension SHALL be rejected as `invalid-arguments`.

#### Scenario: Escaping texture path in a spec
- **GIVEN** a spec whose `/materials/0/texture` is `../../secret.png`
- **WHEN** the script runs
- **THEN** the result SHALL be `path-outside-root` and the script SHALL NOT start

#### Scenario: Wildcard field
- **GIVEN** a manifest pointer `/views/*/mask`
- **WHEN** a spec lists three views with masks
- **THEN** all three masks SHALL be staged and rewritten

#### Scenario: Unlisted path-like string
- **WHEN** a spec holds `"note": "see ../x.png"` at an unlisted field
- **THEN** the result SHALL be `invalid-arguments`

### Requirement: Package files are staged as one archive
The runner SHALL stage the script closure (script, shared helpers, declared data) from the installed package as the single reserved file `_craft.zip` and the bootstrap SHALL extract it into a private directory; user inputs SHALL be staged only through the root-confined reader and a user input named `_craft.zip` or under `_craft/` SHALL be `invalid-arguments`. User inputs SHALL respect the existing 64-file and 256 MiB limits; each closure SHALL stay within 4 MiB.

#### Scenario: Skill files live outside the root
- **GIVEN** a project root that does not contain the package
- **WHEN** a manifest script is run on `wasm` or `native`
- **THEN** it SHALL execute and no `path-outside-root` error SHALL be raised for package files
- **AND** a user input outside the root SHALL still fail with `path-outside-root`

#### Scenario: Input cannot shadow a helper
- **WHEN** an input is named `_craft.zip`
- **THEN** the result SHALL be `invalid-arguments`

#### Scenario: Staging does not leak
- **WHEN** a craft call finishes
- **THEN** the next call SHALL find neither its inputs nor its closure staged

### Requirement: Results travel through a nonce result file
The script result SHALL be written to a per-call random-named reserved file, which the host job returns in a dedicated report field and excludes from collected outputs and size accounting; `BX_RESULT` text on stdout SHALL be ignored. The bootstrap SHALL catch `SystemExit` and exceptions: a result the script already wrote SHALL be kept, otherwise a `script-failed` result SHALL be produced.

#### Scenario: Script writes a failure then exits
- **GIVEN** a script that records a failing result and calls `raise SystemExit(1)`
- **WHEN** it runs on `wasm`
- **THEN** the call SHALL return that script's failure code and the WASM session SHALL stay alive (`sessionReset: false`)

#### Scenario: Echoed marker cannot forge a result
- **GIVEN** an argument value containing `\nBX_RESULT {"ok":true}`
- **WHEN** the script echoes it to stdout and then fails
- **THEN** the call SHALL report the failure, not success

#### Scenario: Large result
- **WHEN** a script returns a result larger than 16 KiB
- **THEN** the full result SHALL be returned intact

#### Scenario: Result file is not an output
- **WHEN** a script succeeds
- **THEN** no result file SHALL appear under `outputDir` or count toward the output size limit

### Requirement: Failure codes come from the script
Every failing script exit SHALL go through `bx.io.fail(code, message, **fields)` with `code` one of `spec-invalid`, `gate-failed` or `script-failed`; the runner SHALL map the result's `ok: false` and `code` to the tool error code and SHALL NOT interpret other fields. A consistency test SHALL fail when a shipped script can exit non-zero, or calls `io.result(ok=False)`, without `io.fail`.

#### Scenario: Audit gate fails
- **GIVEN** a hard-surface part whose dimensions miss the declared tolerance
- **WHEN** `build_part` runs
- **THEN** the code SHALL be `gate-failed`

#### Scenario: Failed run commits nothing
- **WHEN** a script fails after writing files to its output area
- **THEN** no file SHALL be committed under `outputDir`

### Requirement: Capabilities are declared per script
Each manifest entry SHALL declare its allowed backends, its needs (`mpfb`, `cycles`, `render`, `bake`, `subsurf`) and `wipesScene`; a need that only one flag brings in MAY be declared for that flag alone. A call whose backend lacks a need SHALL fail with `backend-unsupported` naming it. A consistency test SHALL fail when a script's source, including calls through shared helpers (`bx.render`, `bx.scene.reset_scene`, `open_mainfile`, `read_homefile`), uses something its entry does not declare, or uses `subprocess`, `urllib` or `socket` at all.

#### Scenario: Native-only script on WASM
- **GIVEN** `backend: wasm` and a script declared `native` (needs `mpfb`)
- **WHEN** it is called
- **THEN** the result SHALL be `backend-unsupported` naming `mpfb`

#### Scenario: Indirect render use is caught
- **GIVEN** a script that calls `bx.render.silhouette_mask`
- **WHEN** the consistency test runs against a manifest that does not declare `render`
- **THEN** the test SHALL fail

### Requirement: One backend per workflow
`backend` SHALL default to `wasm` and SHALL be explicit for `native`. Every `.blend` committed by `blender_craft` SHALL get a sidecar `<name>.blend.craft.json` holding its backend and content hash. A native call SHALL refuse a `.blend` input whose sidecar is missing, names another backend or does not match the hash, with `backend-mismatch`; a `wasm` call SHALL refuse one whose sidecar names `native`.

#### Scenario: Blend from the other backend
- **GIVEN** `part.blend` written by a `wasm` call
- **WHEN** a native call passes it as an input
- **THEN** the result SHALL be `backend-mismatch`

#### Scenario: Blend of unknown origin on native
- **GIVEN** a `.blend` saved by `blender_export`
- **WHEN** a native call passes it as an input
- **THEN** the result SHALL be `backend-mismatch`

### Requirement: Live WASM scene is protected
A script whose manifest says `wipesScene` (always, or unless a named flag such as `--blend` is given) SHALL, on `wasm`, require `reset: true` when the live scene holds work, else fail `reset-required` before running. The check SHALL run inside the same job (no extra `blender_scene` call, no change to `sessionReset`), and a pristine factory scene (default Cube, Light and Camera) SHALL count as empty.

#### Scenario: Scene wipe without reset
- **GIVEN** a live WASM scene with user objects and a `wipesScene` script
- **WHEN** called without `reset`
- **THEN** the result SHALL be `reset-required` and the scene SHALL be unchanged

#### Scenario: Pristine or empty scene needs no reset
- **GIVEN** a freshly booted factory scene
- **WHEN** a `wipesScene` script is called without `reset`
- **THEN** it SHALL run and, as the first call of the server process, the result SHALL carry `sessionReset: false`

#### Scenario: Blend argument avoids the wipe
- **GIVEN** a manifest `wipesScene` of "unless `--blend`" and `--blend` given
- **WHEN** called without `reset`
- **THEN** it SHALL run without requiring a reset

### Requirement: Native execution is isolated
The native backend SHALL run in a temporary working directory holding the input and output areas, with a scrubbed environment, `--disable-autoexec`, a timeout and the WASM size limits, and SHALL register the child for cancellation. It SHALL start without `--factory-startup` only for scripts needing `mpfb`, and SHALL fail with `backend-unavailable` when no native Blender is found.

#### Scenario: No native Blender
- **GIVEN** no native Blender is discoverable
- **WHEN** a call uses `backend: native`
- **THEN** the result SHALL be `backend-unavailable` naming the locations tried

#### Scenario: Embedded scripts do not run
- **GIVEN** an input `.blend` with an auto-run script
- **WHEN** a native call opens it
- **THEN** the embedded script SHALL NOT execute

### Requirement: Native outputs commit all-or-nothing
The native backend SHALL commit output files to `outputDir` only after a successful result, confined to the project root, and SHALL ship no network-using script.

#### Scenario: Path argument outside the root
- **WHEN** a native call passes `--save ../../etc/x.blend`
- **THEN** the result SHALL be `path-outside-root` and no file SHALL be written

#### Scenario: Output over the limit
- **WHEN** a native script writes more than the output limit
- **THEN** the result SHALL be `limit-exceeded` and no file SHALL be committed

### Requirement: Committed outputs are self-contained
A `.blend` committed by `blender_craft` SHALL have every image staged from inputs packed, and text outputs (JSON) SHALL NOT contain paths into the staging area; the bootstrap epilogue SHALL pack staged images and rewrite staging prefixes to paths relative to the text file itself.

#### Scenario: Staged texture survives the next call
- **GIVEN** a script that saves a `.blend` referencing a staged `wood.png`
- **WHEN** the file is opened by a later call with the staging area gone
- **THEN** the texture SHALL be present (packed)

### Requirement: Native child does not outlive its server
A native Blender child SHALL exit by itself when its parent server dies, including by SIGKILL, and SHALL otherwise end at its timeout.

#### Scenario: Server killed mid-script
- **GIVEN** a running native `blender_craft` call
- **WHEN** the server process is SIGKILLed
- **THEN** no Blender process from that call SHALL remain after 10 seconds

### Requirement: Craft CLI
`pi-blender craft <skill> <script> [--backend wasm|native] [--input FILE]... [--out-dir DIR] [--reset] [--timeout SEC] [--json] [-- script-args]` SHALL run the same runner as the tool with paths relative to the current directory; `--input` adds extra staged inputs. Exit `0` on success; `1` for `invalid-arguments`, `script-not-found`, `path-outside-root`, `input-not-found`, `limit-exceeded`, `spec-invalid`, `backend-unsupported`, `backend-mismatch`, `reset-required`; `69` for `jspi-unavailable`, `provision-failed`, `boot-failed`, `backend-unavailable`; `70` for `script-failed`, `gate-failed`, `python-error`, `timeout`, `session-crashed`. With `--json` a failure SHALL print one `{code, message}` object, like `render`.

#### Scenario: Script failure
- **WHEN** a script ends `gate-failed` with `--json`
- **THEN** the exit code SHALL be `70` and stdout SHALL hold one JSON object with that `code` and a `message`

#### Scenario: No runtime on Node 22
- **WHEN** `--backend wasm` runs on Node 22
- **THEN** the exit code SHALL be `69` naming "Node 24 or newer"

#### Scenario: Unknown script
- **WHEN** the script name is not in the manifest
- **THEN** the exit code SHALL be `1` with code `script-not-found`

### Requirement: Port parity is tracked
Every source test file of the eight craft skills and of the router skill SHALL map in the change's parity table to a kept Python test, a WASM-gated test or a documented exclusion with a reason.

#### Scenario: No silent drop
- **WHEN** the change is archived
- **THEN** the parity table SHALL have no unmapped source test file
