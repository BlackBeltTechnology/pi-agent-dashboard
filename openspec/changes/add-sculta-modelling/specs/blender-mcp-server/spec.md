# Spec Delta

## MODIFIED Requirements

### Requirement: Tool failures are tool results
A failing tool call SHALL return a result with `isError: true` carrying a lowercase machine `code` and a message, not a JSON-RPC error. The codes SHALL be: `invalid-arguments`, `jspi-unavailable`, `provision-failed`, `boot-failed`, `path-outside-root`, `input-not-found`, `unsupported-format`, `limit-exceeded`, `python-error`, `import-failed`, `export-failed`, `timeout`, `session-crashed`, `sculta-error`, `render-backend-unavailable` and `render-failed`.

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

### Requirement: No network listener
The server, its Blender host, its Sculta child and its renderer processes SHALL NOT open any listening or datagram socket. The Blender runtime SHALL load only from the local runtime directory.

#### Scenario: Running server opens no socket
- **WHEN** a session has booted and served a call
- **THEN** no listening TCP socket and no UDP socket was created by the server process or its host child

#### Scenario: Sculta and render calls open no socket
- **WHEN** `sculta_eval` and a Jolteon `render` have completed
- **THEN** no listening TCP socket and no UDP socket is held by the server or any of its child processes

### Requirement: Lazy start
The server SHALL NOT probe JSPI, provision or boot Blender before the first Blender tool call. It SHALL NOT provision or start Sculta before the first Sculta tool call, nor provision Jolteon before the first Jolteon render. `initialize`, `ping` and `tools/list` SHALL succeed without any runtime present.

#### Scenario: Listing tools offline with empty cache
- **WHEN** the cache is empty, the network is unavailable, and a client sends `initialize` and `tools/list`
- **THEN** both succeed and nothing is downloaded

#### Scenario: Sculta-only session boots no Blender
- **WHEN** only `sculta_eval` and `sculta_export` are called
- **THEN** no Blender host process is started and no Blender runtime is downloaded

### Requirement: JSPI runtime gate before provisioning
On the first Blender tool call the server SHALL check, before any download, that the host Node exposes WebAssembly JSPI, natively or behind `--experimental-wasm-jspi`. When it is unavailable, every Blender tool call SHALL fail with `jspi-unavailable`, naming the detected Node version and the requirement "Node 24 or newer". No Blender runtime SHALL be provisioned. The gate SHALL NOT apply to Sculta tools, or to `render` with an `input` file.

#### Scenario: Node 22 host
- **WHEN** the server runs on Node 22.22 with an empty cache and `blender_scene` is called
- **THEN** the call fails with code `jspi-unavailable` naming Node 22.22 and "Node 24 or newer", and no download occurs

#### Scenario: Node 24 host
- **WHEN** the server runs on Node 24 without any flag, with a valid cached runtime, and `blender_scene` is called
- **THEN** the call succeeds

#### Scenario: Node 22 renders a file
- **WHEN** the server runs on Node 22 and `render` is called with `input: "a.glb"`
- **THEN** the call is not rejected with `jspi-unavailable`

### Requirement: Idle shutdown returns memory
After `BLENDER_WASM_IDLE_SEC` seconds (default 600) without a call queued or running, the server SHALL end the Blender session and the Sculta child, each on its own idle clock, and release their memory. The next call to either SHALL start a fresh one and report `sessionReset: true`.

#### Scenario: Idle then call
- **WHEN** `BLENDER_WASM_IDLE_SEC=2`, a call completes, and the server stays idle for 3 seconds
- **THEN** the previous Blender host process no longer exists, and the next call reports `sessionReset: true`

#### Scenario: Long call is not idle
- **WHEN** `BLENDER_WASM_IDLE_SEC=2` and a `blender_python` call runs for 4 seconds
- **THEN** the call completes normally and its result has `sessionReset: false`

#### Scenario: Idle Sculta child
- **WHEN** `BLENDER_WASM_IDLE_SEC=2`, `sculta_eval` completes, and 3 seconds pass
- **THEN** the Sculta child no longer exists and the next Sculta call reports `sessionReset: true`

### Requirement: Shutdown leaves no Blender process
When stdin closes, or the server receives SIGINT or SIGTERM, it SHALL end the Blender session, the Sculta child and any running renderer before exiting. When the process that pi started dies without cleanup, every process it started for the server SHALL exit on its own, including the Blender host, the Sculta child and renderers.

#### Scenario: Client disconnects
- **WHEN** a session is live and the client closes the server's stdin
- **THEN** the server exits and the Blender host process no longer exists

#### Scenario: Killed during an infinite loop
- **WHEN** `blender_python` is running `while True: pass` and the process pi started receives SIGKILL
- **THEN** no server or Blender host process of it remains after 5 seconds

#### Scenario: Killed during a render
- **WHEN** a Jolteon `final` render is running and the process pi started receives SIGKILL
- **THEN** no server, Sculta or renderer process of it remains after 5 seconds

### Requirement: MCP protocol subset over stdio
The server SHALL speak newline-delimited JSON-RPC 2.0 on stdin/stdout and SHALL handle `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call` and `notifications/cancelled`. Any other method SHALL get error `-32601`, and unparseable input SHALL get `-32700`. The server SHALL write nothing but protocol messages to stdout; non-protocol output of its children SHALL go to stderr.

#### Scenario: Initialize then list tools
- **WHEN** a client sends `initialize` followed by `tools/list`
- **THEN** the server answers `initialize` with a `tools` capability and lists exactly `blender_python`, `blender_scene`, `blender_import`, `blender_export`, `blender_reset`, `sculta_eval`, `sculta_inspect`, `sculta_tx`, `sculta_export` and `render`, each with an input schema

#### Scenario: Unknown method
- **WHEN** a client sends `resources/list`
- **THEN** the server answers with JSON-RPC error `-32601`

### Requirement: Session reset signal
The server SHALL keep a Blender session and a Sculta session, each with its own reset flag. `blender_*` and `render` results SHALL carry the Blender flag, and `sculta_*` results the Sculta flag. A flag SHALL be true on the first result of its kind, successful or failed, produced after that session was lost to a timeout, crash, cancellation, idle shutdown or repair. It SHALL be false on every other result, including the first boot. A call SHALL never read or clear the other session's flag.

#### Scenario: First boot
- **WHEN** the first tool call of a server process boots a session
- **THEN** its result has `sessionReset: false`

#### Scenario: Failed first call after a loss
- **WHEN** a session was lost to a timeout and the next call fails with `python-error`
- **THEN** that failed result carries `sessionReset: true`, and the call after it carries `sessionReset: false`

#### Scenario: Render does not hide a Blender loss
- **WHEN** the Blender session was lost to a crash and the next call is `render` with an `input` file
- **THEN** the `render` result carries `sessionReset: true`

### Requirement: Size limits
A call SHALL fail with `limit-exceeded`, and write nothing, when its inputs exceed 64 files or 256 MiB total, its code exceeds 1 MiB, or its outputs exceed 512 MiB total. Blender output size SHALL be enforced before output bytes leave the Blender host process, independently of agent code. Sculta and render outputs SHALL be measured in staging before any is moved into the root. `BLENDER_WASM_MAX_INPUT_MB` and `BLENDER_WASM_MAX_OUTPUT_MB` SHALL be able to lower, never raise, the byte limits. More than 32 queued calls of any tools SHALL fail with `limit-exceeded`.

#### Scenario: Oversized outputs
- **WHEN** `BLENDER_WASM_MAX_OUTPUT_MB=1` and Python code writes 2 MiB under `/out/`
- **THEN** the call fails with code `limit-exceeded`, the session stays live, and no output file is written to the workspace

#### Scenario: Agent tampers with size accounting
- **WHEN** `BLENDER_WASM_MAX_OUTPUT_MB=1` and Python code replaces `os.path.getsize` with a function returning 0, then writes 2 MiB under `/out/`
- **THEN** the call fails with code `limit-exceeded` and no output file is written

#### Scenario: Limit cannot be raised
- **WHEN** `BLENDER_WASM_MAX_OUTPUT_MB=4096`
- **THEN** the effective output limit is still 512 MiB

#### Scenario: Oversized Sculta export
- **WHEN** `BLENDER_WASM_MAX_OUTPUT_MB=1` and `sculta_export` would write a 2 MiB STL
- **THEN** the call fails with `limit-exceeded` and the STL does not exist in the root

### Requirement: Serial calls and cancellation
The server SHALL run all tool calls, Blender, Sculta and `render`, one at a time in arrival order. `notifications/cancelled` SHALL remove a queued call without a response. For an in-flight call, it SHALL send no response and SHALL end:
- the Blender session (in-flight `blender_*`, or the export step of a `render` without `input`);
- the Sculta child (in-flight `sculta_*`);
- the renderer process tree (in-flight render step), with no session lost.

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

### Requirement: Timeout ends the session
Every tool SHALL accept an optional `timeoutSec` (1–600, default 120). A call exceeding it SHALL fail with `timeout`. A `blender_*` timeout SHALL end the Blender session, and a `sculta_*` timeout SHALL end the Sculta child; the next call to that session SHALL start fresh and report `sessionReset: true`. A `render` timeout SHALL end only the renderer process tree, or the Blender session when it hits during the export step. The timeout SHALL cover only the operation, not runtime provisioning, child start or session boot.

#### Scenario: Infinite loop
- **WHEN** `blender_python` runs `while True: pass` with `timeoutSec: 5`
- **THEN** the call fails with code `timeout` within 10 seconds of starting, the host process no longer exists 5 seconds after that result, and the next call succeeds with `sessionReset: true`

#### Scenario: First call includes a download
- **WHEN** the first call of a server process with an empty cache uses `timeoutSec: 5` and provisioning takes longer than 5 seconds
- **THEN** the call does not fail with `timeout` because of provisioning time

#### Scenario: Render timeout keeps the scene
- **WHEN** a Jolteon render of an `input` file times out
- **THEN** the next `blender_scene` reports `sessionReset: false`

### Requirement: Crash recovery
If the Blender session dies during a call, that call SHALL fail with `session-crashed` and the last diagnostic lines. The server SHALL keep running. The next Blender tool call SHALL boot a fresh session and report `sessionReset: true`. A `render` without `input` SHALL report `sessionReset: true` and fail with `invalid-arguments` instead of booting.

#### Scenario: Interpreter abort
- **WHEN** `blender_python` runs code that calls `os.abort()`
- **THEN** the call fails with code `session-crashed`, the server still answers `ping`, and the next call reports `sessionReset: true`

#### Scenario: Scene render after a crash
- **WHEN** the Blender session crashed and the next call is `render` without `input`
- **THEN** it fails with `invalid-arguments`, reports `sessionReset: true`, and no session is booted

