## MODIFIED Requirements

### Requirement: MCP protocol subset over stdio
The server SHALL speak newline-delimited JSON-RPC 2.0 on stdin/stdout and SHALL handle `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call` and `notifications/cancelled`. Any other method SHALL get error `-32601`, and unparseable input SHALL get `-32700`. The server SHALL write nothing but protocol messages to stdout; non-protocol output of its children SHALL go to stderr.

#### Scenario: Initialize then list tools
- **WHEN** a client sends `initialize` followed by `tools/list`
- **THEN** the server answers `initialize` with a `tools` capability and lists exactly `blender_python`, `blender_scene`, `blender_import`, `blender_export`, `blender_reset`, `sculta_eval`, `sculta_inspect`, `sculta_tx`, `sculta_export`, `render` and `blender_craft`, each with an input schema

#### Scenario: Unknown method
- **WHEN** a client sends `resources/list`
- **THEN** the server answers with JSON-RPC error `-32601`

### Requirement: Tool failures are tool results
A failing tool call SHALL return a result with `isError: true` carrying a lowercase machine `code` and a message, not a JSON-RPC error. The codes SHALL be: `invalid-arguments`, `jspi-unavailable`, `provision-failed`, `boot-failed`, `path-outside-root`, `input-not-found`, `unsupported-format`, `limit-exceeded`, `python-error`, `import-failed`, `export-failed`, `timeout`, `session-crashed`, `sculta-error`, `render-backend-unavailable`, `render-failed`, `script-not-found`, `script-failed`, `spec-invalid`, `gate-failed`, `backend-unsupported`, `backend-unavailable`, `backend-mismatch` and `reset-required`.

#### Scenario: Python raises
- **WHEN** `blender_python` runs code that raises an exception
- **THEN** the result has `isError: true`, code `python-error`, and the Python traceback

#### Scenario: Argument out of range
- **WHEN** `blender_python` is called with `timeoutSec: 601`
- **THEN** the result has `isError: true` and code `invalid-arguments`

#### Scenario: Unknown tool
- **WHEN** a client calls `tools/call` with tool name `blender_render`
- **THEN** the result has `isError: true` and code `invalid-arguments`

#### Scenario: Corrupt import data
- **WHEN** `blender_import` is given a `.glb` file whose content is not valid glTF
- **THEN** the result has `isError: true` and code `import-failed`

#### Scenario: Render backend missing
- **WHEN** `render` is called with `backend: "blender"` and no native Blender is found
- **THEN** the result has `isError: true` and code `render-backend-unavailable`

#### Scenario: Craft script not in the manifest
- **WHEN** `blender_craft` is called with an unknown `script`
- **THEN** the result has `isError: true` and code `script-not-found`

### Requirement: Session reset signal
The server SHALL keep a Blender session and a Sculta session, each with its own reset flag. `blender_*` and `render` results SHALL carry the Blender flag, and `sculta_*` results the Sculta flag. A flag SHALL be true on the first result of its kind, successful or failed, produced after that session was lost to a timeout, crash, cancellation, idle shutdown or repair. It SHALL be false on every other result, including the first boot. A call SHALL never read or clear the other session's flag. `blender_craft` with `backend: "wasm"` SHALL behave as a `blender_*` tool; with `backend: "native"` it SHALL report `sessionReset: false` and SHALL NOT read or clear either flag.

#### Scenario: First boot
- **WHEN** the first tool call of a server process boots a session
- **THEN** its result has `sessionReset: false`

#### Scenario: Failed first call after a loss
- **WHEN** a session was lost to a timeout and the next call fails with `python-error`
- **THEN** that failed result carries `sessionReset: true`, and the call after it carries `sessionReset: false`

#### Scenario: Render does not hide a Blender loss
- **WHEN** the Blender session was lost to a crash and the next call is `render` with an `input` file
- **THEN** the `render` result carries `sessionReset: true`

#### Scenario: Native craft call leaves a pending reset
- **WHEN** the Blender session was lost to a crash and a native `blender_craft` call completes
- **THEN** that result carries `sessionReset: false` and the next `blender_scene` carries `sessionReset: true`

### Requirement: Timeout ends the session
Every tool SHALL accept an optional `timeoutSec` (1–600, default 120). A call exceeding it SHALL fail with `timeout`. A `blender_*` timeout SHALL end the Blender session, and a `sculta_*` timeout SHALL end the Sculta child; the next call to that session SHALL start fresh and report `sessionReset: true`. A `render` timeout SHALL end only the renderer process tree, or the Blender session when it hits during the export step. A native `blender_craft` timeout SHALL end only its Blender child, never the Blender session. The timeout SHALL cover only the operation, not runtime provisioning, child start or session boot.

#### Scenario: Infinite loop
- **WHEN** `blender_python` runs `while True: pass` with `timeoutSec: 5`
- **THEN** the call fails with code `timeout` within 10 seconds of starting, the host process no longer exists 5 seconds after that result, and the next call succeeds with `sessionReset: true`

#### Scenario: First call includes a download
- **WHEN** the first call of a server process with an empty cache uses `timeoutSec: 5` and provisioning takes longer than 5 seconds
- **THEN** the call does not fail with `timeout` because of provisioning time

#### Scenario: Render timeout keeps the scene
- **WHEN** a Jolteon render of an `input` file times out
- **THEN** the next `blender_scene` reports `sessionReset: false`

#### Scenario: Native craft timeout keeps the WASM scene
- **WHEN** a native `blender_craft` call exceeds `timeoutSec`
- **THEN** it fails with `timeout`, its child no longer exists 5 seconds later, and the next `blender_scene` reports `sessionReset: false`

### Requirement: Serial calls and cancellation
The server SHALL run all tool calls, Blender, Sculta and `render`, one at a time in arrival order. `notifications/cancelled` SHALL remove a queued call without a response. For an in-flight call, it SHALL send no response and SHALL end:
- the Blender session (in-flight `blender_*`, or the export step of a `render` without `input`);
- the Sculta child (in-flight `sculta_*`);
- the renderer process tree (in-flight render step), with no session lost;
- the native Blender child (in-flight native `blender_craft`), with no session lost.

#### Scenario: Second call waits
- **WHEN** two `blender_python` calls arrive back to back
- **THEN** the second starts only after the first has returned its result

#### Scenario: Mixed tools stay serial
- **WHEN** a `render` and a `sculta_eval` arrive back to back
- **THEN** the `sculta_eval` starts only after the `render` has returned its result

#### Scenario: Queued call cancelled
- **WHEN** a call is queued behind a running call and the client cancels the queued one
- **THEN** the queued call is never run and no response is sent for it

#### Scenario: In-flight call cancelled
- **WHEN** the client cancels a running `blender_python` call
- **THEN** no response is sent for it, the host process no longer exists 5 seconds after the cancellation, and the next call succeeds with `sessionReset: true`

#### Scenario: In-flight render cancelled
- **WHEN** the client cancels a running Jolteon `final` render
- **THEN** no response is sent for it, no renderer process remains 5 seconds later, and the next `blender_scene` reports `sessionReset: false`

#### Scenario: In-flight native craft call cancelled
- **WHEN** the client cancels a running native `blender_craft` call
- **THEN** no response is sent for it, no native Blender process remains 5 seconds later, no output is committed, and the next `blender_scene` reports `sessionReset: false`

### Requirement: JSPI runtime gate before provisioning
On the first Blender tool call the server SHALL check, before any download, that the host Node exposes WebAssembly JSPI, natively or behind `--experimental-wasm-jspi`. When it is unavailable, every Blender tool call SHALL fail with `jspi-unavailable`, naming the detected Node version and the requirement "Node 24 or newer". No Blender runtime SHALL be provisioned. The gate SHALL NOT apply to Sculta tools, to `render` with an `input` file, or to `blender_craft` with `backend: "native"`.

#### Scenario: Node 22 host
- **WHEN** the server runs on Node 22.22 with an empty cache and `blender_scene` is called
- **THEN** the call fails with code `jspi-unavailable` naming Node 22.22 and "Node 24 or newer", and no download occurs

#### Scenario: Node 24 host
- **WHEN** the server runs on Node 24 without any flag, with a valid cached runtime, and `blender_scene` is called
- **THEN** the call succeeds

#### Scenario: Node 22 renders a file
- **WHEN** the server runs on Node 22 and `render` is called with `input: "a.glb"`
- **THEN** the call is not rejected with `jspi-unavailable`

#### Scenario: Node 22 runs a native craft script
- **WHEN** the server runs on Node 22 and `blender_craft` is called with `backend: "native"` and a discoverable native Blender
- **THEN** the call is not rejected with `jspi-unavailable`

### Requirement: Idle shutdown returns memory
After `BLENDER_WASM_IDLE_SEC` seconds (default 600) without a call queued or running, the server SHALL end the Blender session and the Sculta child, each on its own idle clock, and release their memory. A native `blender_craft` call SHALL NOT count as activity for either clock. The next call to either SHALL start a fresh one and report `sessionReset: true`.

#### Scenario: Idle then call
- **WHEN** `BLENDER_WASM_IDLE_SEC=2`, a call completes, and the server stays idle for 3 seconds
- **THEN** the previous Blender host process no longer exists, and the next call reports `sessionReset: true`

#### Scenario: Long call is not idle
- **WHEN** `BLENDER_WASM_IDLE_SEC=2` and a `blender_python` call runs for 4 seconds
- **THEN** the call completes normally and its result has `sessionReset: false`

#### Scenario: Idle Sculta child
- **WHEN** `BLENDER_WASM_IDLE_SEC=2`, `sculta_eval` completes, and 3 seconds pass
- **THEN** the Sculta child no longer exists and the next Sculta call reports `sessionReset: true`

#### Scenario: Native craft call does not keep the session alive
- **WHEN** `BLENDER_WASM_IDLE_SEC=2`, a `blender_python` call completes, and native `blender_craft` calls run for the next 3 seconds
- **THEN** the Blender session is ended after its own idle period and the next WASM call reports `sessionReset: true`
