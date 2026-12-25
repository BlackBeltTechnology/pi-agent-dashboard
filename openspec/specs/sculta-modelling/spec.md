# sculta-modelling Specification

## Purpose
Sculta's headless polyhedral modelling (declarative pipe language, manifold CSG, GLB/STEP/3MF export) exposed as tools of the `blender-wasm` MCP server, so an agent models with Sculta and hands its GLB to Blender and the renderers through one server.

## Requirements

### Requirement: Proxied Sculta tools
The `blender-wasm` server SHALL list `sculta_eval`, `sculta_inspect`, `sculta_tx` and `sculta_export`. Each SHALL forward to the same-named tool (`eval`, `inspect`, `tx`, `export`) of one Sculta MCP child, with the child's argument names. Output paths are redirected as the staging requirement says, and `timeoutSec` is not forwarded. Each input schema SHALL accept the child's arguments plus `timeoutSec`.

#### Scenario: Tools listed
- **WHEN** a client sends `tools/list`
- **THEN** the list holds the five `blender_*` tools, `blender_craft`, `sculta_eval`, `sculta_inspect`, `sculta_tx`, `sculta_export` and `render`

#### Scenario: Eval writes a GLB
- **WHEN** `sculta_eval` runs `flange = box(4, 2, 0.4) | cut(cyl(0.5, 1))` with `out: ["parts/flange.glb"]`
- **THEN** the result is not an error and `<root>/parts/flange.glb` is a valid glTF binary

#### Scenario: Schema matches the pinned child
- **WHEN** the contract test lists the pinned Sculta child's tools
- **THEN** every child argument name appears in the matching `sculta_*` schema, and no other argument except `timeoutSec` does

### Requirement: One persistent Sculta session
All Sculta tool calls SHALL share one Sculta child, so parts defined by one `sculta_eval` remain visible to later Sculta calls. The child SHALL start on the first Sculta call. It SHALL stop after `BLENDER_WASM_IDLE_SEC` without a Sculta call, and when the server exits.

#### Scenario: State persists across calls
- **WHEN** `sculta_eval` defines `plate = box(1, 1, 0.1)` and a later `sculta_inspect` asks for part `plate`
- **THEN** the inspect result describes `plate`

### Requirement: Sculta session reset signal
Sculta results SHALL carry the Sculta session's own `sessionReset`. It SHALL be true on the first Sculta result after the Sculta session was lost (crash, timeout, cancellation, idle stop), and false otherwise. Sculta calls SHALL NOT read or clear the Blender session's reset flag, and Blender calls SHALL NOT read or clear the Sculta flag.

#### Scenario: Child crash
- **WHEN** the Sculta child exits unexpectedly between two calls
- **THEN** the next Sculta call succeeds on a new child and its envelope has `sessionReset: true`

#### Scenario: Flags do not cross
- **WHEN** the Blender session was lost to a timeout, then an invalid `sculta_eval` call fails, then `blender_scene` is called
- **THEN** the `sculta_eval` result has `sessionReset: false` and the `blender_scene` result has `sessionReset: true`

### Requirement: Sculta result envelope
A Sculta tool result SHALL start with a JSON text block holding `sessionReset` and `durationMs`, plus `code` and `message` on failure, followed by the child's text blocks. Child text totalling more than 16 KiB SHALL be cut to its final 16 KiB, with `outputTruncated: true` in the first block. A child result marked `isError` SHALL stay `isError: true` with code `sculta-error`. A child that exits mid-call SHALL fail the call with `session-crashed`.

#### Scenario: Large inspect output
- **WHEN** `sculta_inspect` returns 100 KiB of text
- **THEN** the forwarded text is at most 16 KiB, ends with the child's final line, and the first block has `outputTruncated: true`

#### Scenario: Strict boolean rollback
- **WHEN** `sculta_eval` runs a script whose boolean Sculta rejects as approximate in strict mode
- **THEN** the result has `isError: true`, code `sculta-error`, a `message`, and Sculta's own text in a following block

### Requirement: Sculta image blocks
The child's image blocks SHALL be forwarded unchanged, after the first block and before the text block, unless they total more than 4 MiB. Then none SHALL be forwarded, and the first block SHALL hold `imagesDropped: true`.

#### Scenario: Oversized preview images
- **WHEN** `sculta_eval` with `view` returns image blocks totalling 5 MiB
- **THEN** no image block is forwarded and the first block has `imagesDropped: true`

### Requirement: Sculta call timeout
Every Sculta tool SHALL accept `timeoutSec` (1–600, default 120), covering only the call: not runtime provisioning, child start or `initialize`. When it elapses, the server SHALL end the Sculta child and return `timeout`. The next Sculta call SHALL report `sessionReset: true`.

#### Scenario: Runaway script
- **WHEN** `sculta_eval` runs a script that does not finish, with `timeoutSec: 1`
- **THEN** the result is `timeout` within 3 seconds, no Sculta child of the server remains, and the next Sculta call reports `sessionReset: true`

#### Scenario: Cold cache is not a timeout
- **WHEN** the first Sculta call with an empty cache uses `timeoutSec: 1` and the download takes longer
- **THEN** the call does not fail with `timeout` because of the download

### Requirement: Confined Sculta paths
The server SHALL check every `out`, `path` and `paths` argument the way Blender output paths are checked, failing with `path-outside-root`. The child SHALL be able to read files only inside the root.

#### Scenario: Escaping export path
- **WHEN** `sculta_export` is called with `path: "../outside.glb"`
- **THEN** the result is `path-outside-root` and no file is written outside the root

#### Scenario: Script loads a file outside the root
- **WHEN** `sculta_eval` runs `m = load("/etc/hosts.stl")`
- **THEN** the result is an error and nothing outside the root is read into the scene

### Requirement: Staged, all-or-nothing Sculta writes
The server SHALL redirect every output path into a private staging directory for the child to write. Only after the child succeeds, and the output size limits are met, SHALL it move the staged files into the root at their requested paths. The workspace guarantees are the same as for Blender outputs.

#### Scenario: Dangling symlink target
- **WHEN** `<root>/escape.glb` is a symlink to a non-existent file outside the root and `sculta_export` is called with `path: "escape.glb"`
- **THEN** no file is created outside the root

#### Scenario: Failed multi-output eval writes nothing
- **WHEN** `sculta_eval` is called with `out: ["a.glb", "../b.glb"]`
- **THEN** the call fails with `path-outside-root` and `a.glb` does not exist

### Requirement: Sculta sidecars and staging anomalies
Any extra file in an output's staging slot is that output's sidecar: it is committed beside it and counted in the size limit. A requested output the child did not write, or a non-regular staged file, SHALL fail the call with `export-failed` and write nothing.

#### Scenario: Missing staged output
- **WHEN** the child reports success for `sculta_export` with `paths: ["a.glb", "b.stl"]` but wrote only `a.glb`
- **THEN** the call fails with `export-failed` and neither file exists in the root

### Requirement: No .blend export through Sculta
A Sculta call whose `out`, `path` or `paths` names a file with extension `.blend` (any letter case) SHALL fail with `unsupported-format` before reaching the child. The message SHALL tell the agent to export `.glb` and use `blender_import`.

#### Scenario: Blend requested
- **WHEN** `sculta_export` is called with `path: "model.BLEND"`
- **THEN** the result is `unsupported-format`, the message names `.glb` and `blender_import`, and no Blender process starts

### Requirement: Sculta works without JSPI
Sculta tools SHALL NOT depend on WebAssembly JSPI and SHALL work when the Blender JSPI gate reports `unavailable`.

#### Scenario: Node 22 host
- **WHEN** the server runs on Node 22 and `sculta_eval` is called with a valid script
- **THEN** the call succeeds while `blender_scene` on the same server fails with `jspi-unavailable`

### Requirement: GLB interoperability with Blender
A multi-part GLB written by `sculta_eval` or `sculta_export` with `scene: true` SHALL import through `blender_import` with one object per Sculta part, keeping part and material names.

#### Scenario: Two parts round trip
- **WHEN** Sculta exports parts `flange` (material `brushed_steel`) and `boss` (material `copper`) with `scene: true` to `a.glb`, and `blender_import` loads `a.glb`
- **THEN** `blender_scene` lists objects `flange` and `boss` with materials `brushed_steel` and `copper`
