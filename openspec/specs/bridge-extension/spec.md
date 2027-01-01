## Purpose

Bridge extension behavior: forwards pi session events to the dashboard, tracks model and thinking-level changes, manages session lifecycle, and handles server→bridge control messages (abort, shutdown, stop-after-turn).

## Requirements

### Requirement: Relay plugin-emitted events into the session bus

The bridge SHALL handle a `plugin_emit_event` control message from the server: when `pi.events` is available and the message carries a non-empty string `eventType`, it SHALL call `pi.events.emit(eventType, data)` where `data` is the message's `data` object (or `{}` when absent). The bridge SHALL relay the events the server forwards and SHALL NOT keep its own event-type list; which event types a plugin may emit is decided by the server-side allowlist, which is authoritative. A missing or non-string `eventType` SHALL be ignored (no emit).

#### Scenario: Bridge re-emits a configured event

- **WHEN** the bridge receives `{ type: "plugin_emit_event", eventType: "flow:run", data: { flowName: "test:x", task: "go" } }`
- **THEN** it SHALL call `pi.events.emit("flow:run", { flowName: "test:x", task: "go" })`.

#### Scenario: Malformed emit is ignored

- **WHEN** the bridge receives `{ type: "plugin_emit_event" }` with no `eventType`
- **THEN** it SHALL emit nothing and SHALL NOT throw.

#### Scenario: Server decides which events exist

- **WHEN** the server does not forward an event type because its allowlist refuses it
- **THEN** the bridge SHALL never receive a `plugin_emit_event` for it and SHALL emit nothing

### Requirement: Dev build and server shutdown on reload cleanup
When `devBuildOnReload` is `true` in the loaded config, the bridge extension's cleanup function (called on `/reload`) SHALL perform the following before the normal cleanup:

1. Log `🔨 Dashboard: building client...` to the terminal
2. Run `execSync("npm run build", { cwd: <packageRoot>, stdio: "inherit" })` where packageRoot is resolved from `__dirname` (two levels up from `src/extension/`)
3. Log `✅ Dashboard: client built` on success, or log the error on failure
4. Log `🛑 Dashboard: stopping server...` to the terminal
5. Send `POST http://localhost:{port}/api/shutdown` (fire-and-forget)
6. Log `✅ Dashboard: server stopped`

Build or shutdown failures SHALL be caught and logged but SHALL NOT prevent the reload from completing.

#### Scenario: Cleanup with devBuildOnReload enabled
- **WHEN** `/reload` triggers the cleanup function and `config.devBuildOnReload` is `true`
- **THEN** the cleanup SHALL build the client and request server shutdown before disconnecting

#### Scenario: Cleanup with devBuildOnReload disabled
- **WHEN** `/reload` triggers the cleanup function and `config.devBuildOnReload` is `false`
- **THEN** the cleanup SHALL proceed normally without building or shutting down the server

#### Scenario: Build error is non-fatal
- **WHEN** `execSync("npm run build")` throws an error during cleanup
- **THEN** the error SHALL be logged and cleanup SHALL continue with the shutdown request

### Requirement: Retry port probe after failed server launch
When `launchServer` returns a failure result during the auto-start flow in `session_start`, the bridge extension SHALL re-probe the port using `isPortOpen(config.piPort)` before deciding whether to show a warning notification. If the re-probe returns `true` (port is now open), the bridge SHALL suppress the failure warning — another agent started the server concurrently. If the re-probe returns `false` (port is still closed), the bridge SHALL show the warning notification with the failure message.

#### Scenario: Concurrent launch — another agent started the server
- **WHEN** `launchServer` fails and the subsequent `isPortOpen` re-probe returns `true`
- **THEN** no warning notification SHALL be shown

#### Scenario: Genuine server failure
- **WHEN** `launchServer` fails and the subsequent `isPortOpen` re-probe returns `false`
- **THEN** the bridge SHALL show a warning notification with the failure message

#### Scenario: Single agent — successful launch
- **WHEN** `launchServer` succeeds on the first attempt
- **THEN** the bridge SHALL show the success notification as before (no behavioral change)

### Requirement: Command routing in send_prompt handler
The bridge extension's command handler SHALL parse `send_prompt` text for `!`, `!!`, and `/` prefixes and route them to the appropriate pi APIs instead of always calling `sendUserMessage()`.

Routing order:
1. `!!<cmd>` → silent bash via `pi.exec()`, forward `bash_output` event
2. `!<cmd>` → bash via `pi.exec()`, forward `bash_output` event + send to LLM
3. `/compact [args]` → `ctx.compact()` with optional custom instructions
3b. `/btw` or `/btw:<sub>` → side-thread controller (`command-routing` step 8b); never `session.prompt` or `sendUserMessage`
4. `/` prefixed → `session.prompt(text)` for extension commands, skills, templates
5. Default → `pi.sendUserMessage(text, { deliverAs })`, `deliverAs` defaulting to `"followUp"`

In a team-confined session (the process carries `PI_EXT_TEAM_TOOLS`), the routing SHALL follow the team carve-out of `command-routing` "Command routing order": steps 1, 2 and 4 SHALL NOT run, step 3b SHALL refuse with `command_feedback`, `/skill:` is handled only for effective skills, and other `/` text is sent unexpanded or dropped.

#### Scenario: Bang command routed to exec
- **WHEN** `send_prompt` arrives with text `!npm test`
- **THEN** the handler SHALL call `pi.exec()` with the command, NOT `sendUserMessage()`

#### Scenario: Compact routed to ctx.compact
- **WHEN** `send_prompt` arrives with text `/compact`
- **THEN** the handler SHALL call `ctx.compact()`, NOT `sendUserMessage()`

#### Scenario: Regular text unchanged
- **WHEN** `send_prompt` arrives with text `explain this function`
- **THEN** the handler SHALL call `sendUserMessage("explain this function", { deliverAs: "followUp" })` as before

The command handler SHALL also handle `kill_process` messages by calling `killProcessByPgid(pgid)` from the process-scanner module.

#### Scenario: Kill process command received
- **WHEN** the command handler receives a `kill_process` message with a valid PGID
- **THEN** it SHALL call `killProcessByPgid(pgid)` and log the result

#### Scenario: Kill process for wrong session ignored
- **WHEN** the command handler receives a `kill_process` message with a sessionId that does not match the current session
- **THEN** it SHALL ignore the message

#### Scenario: Bang command refused in a team session
- **WHEN** a team-confined session receives `send_prompt` with text `!id`
- **THEN** the handler SHALL NOT call `pi.exec()` or `sendUserMessage()`, and SHALL emit `prompt_received { fresh: false }`

#### Scenario: /btw routed to the side-thread controller
- **WHEN** `send_prompt` arrives with text `/btw why hold steers?`
- **THEN** the handler SHALL hand it to the side-thread controller and SHALL NOT call `session.prompt()` or `sendUserMessage()`

### Requirement: Hidden command registration
The bridge SHALL register a `__dashboard` command via `pi.registerCommand()` during `initBridge()`. The command SHALL have no description. The commands list sent to the server SHALL filter out commands whose names start with `__`.

#### Scenario: Dashboard command registered
- **WHEN** the bridge initializes
- **THEN** `pi.registerCommand("__dashboard", ...)` SHALL be called

#### Scenario: Hidden commands filtered from list
- **WHEN** the bridge sends a `commands_list` message
- **THEN** commands with names starting with `__` SHALL be excluded

### Requirement: Cached session for prompt routing
The bridge SHALL store a reference to the agent session (from `cachedCtx`) that exposes `prompt()` for routing slash commands. The command handler SHALL receive this reference via its options/dependencies.

#### Scenario: Session reference passed to handler
- **WHEN** a slash command needs routing via `session.prompt()`
- **THEN** the command handler SHALL have access to the session's `prompt()` method through its stored context reference

### Requirement: UI proxy activation on session start
The bridge extension SHALL activate the UI proxy in the `session_start` handler. The proxy SHALL wrap `ctx.ui.confirm`, `ctx.ui.select`, `ctx.ui.input`, `ctx.ui.editor`, and `ctx.ui.notify` with dashboard-forwarding versions. The proxy SHALL receive the WebSocket connection, session ID getter, and `ctx.hasUI` flag.

#### Scenario: Proxy activated on session start
- **WHEN** the bridge's `session_start` handler fires
- **THEN** the UI proxy SHALL be applied to `ctx.ui`, replacing dialog and notify methods

#### Scenario: Proxy receives response messages
- **WHEN** the bridge's `onMessage` handler receives an `extension_ui_response` message
- **THEN** it SHALL forward the message to the UI proxy for promise resolution

### Requirement: UI proxy handles reconnection
When the bridge reconnects to the dashboard server, the UI proxy's pending requests are NOT replayed (they are tied to the original dialog call which may have already resolved or timed out). The proxy SHALL continue to work with the new connection for future dialog calls.

#### Scenario: Reconnection does not replay pending requests
- **WHEN** the bridge reconnects to the dashboard server
- **THEN** existing pending requests in the UI proxy SHALL remain in their current state (resolved by TUI or timed out)

### Requirement: Bridge registers ask_user tool
The bridge extension SHALL register an `ask_user` tool via `pi.registerTool()` during `initBridge()`. The tool's parameters, description, promptSnippet and promptGuidelines are defined by the `ask-user-tool` capability. The tool's `execute` method SHALL call `ctx.ui.confirm`, `ctx.ui.select`, `ctx.ui.input`, or `ctx.ui.multiselect` based on the `method` parameter — which are already proxied by the UI proxy to the dashboard. For `select` and `multiselect` the options argument SHALL carry `allowOther: true` unless the call opted out (see `ask-user-tool`).

#### Scenario: ask_user tool registered on init
- **WHEN** `initBridge(pi)` runs
- **THEN** `pi.registerTool()` SHALL be called with `name: "ask_user"`

#### Scenario: ask_user confirm call
- **WHEN** the LLM calls `ask_user` with `method: "confirm"` and `title: "Proceed?"`
- **THEN** the tool SHALL call `ctx.ui.confirm("Proceed?", message)` and return the result

#### Scenario: ask_user select call
- **WHEN** the LLM calls `ask_user` with `method: "select"`, `title: "Pick one"`, and `options: ["A", "B"]`
- **THEN** the tool SHALL call `ctx.ui.select("Pick one", ["A", "B"], opts)` where `opts.allowOther` is `true`, and return the result

### Requirement: Dashboard-spawned sessions override existing ask_user
When `PI_DASHBOARD_SPAWNED` environment variable is set to `"1"`, the bridge SHALL always register the `ask_user` tool, overriding any existing tool with the same name. The dashboard is the primary UI for these sessions and must control the ask_user flow.

#### Scenario: Dashboard-spawned overrides existing tool
- **WHEN** `PI_DASHBOARD_SPAWNED=1` and another extension already registered `ask_user`
- **THEN** the bridge SHALL register `ask_user` anyway, overriding the existing registration

#### Scenario: Dashboard-spawned with no existing tool
- **WHEN** `PI_DASHBOARD_SPAWNED=1` and no `ask_user` tool exists
- **THEN** the bridge SHALL register `ask_user` normally

### Requirement: User-launched sessions respect existing ask_user
When `PI_DASHBOARD_SPAWNED` is not set, the bridge SHALL check `pi.getAllTools()` for an existing `ask_user` tool before registering. If one already exists, the bridge SHALL skip registration to respect the user's custom implementation.

#### Scenario: User-launched with existing custom ask_user
- **WHEN** `PI_DASHBOARD_SPAWNED` is not set and `pi.getAllTools()` contains a tool named `ask_user`
- **THEN** the bridge SHALL NOT register `ask_user`

#### Scenario: User-launched with no existing tool
- **WHEN** `PI_DASHBOARD_SPAWNED` is not set and no `ask_user` tool exists in `pi.getAllTools()`
- **THEN** the bridge SHALL register `ask_user`

### Requirement: Standalone ask_user extension removed
The standalone `.pi/extensions/ask-user.ts` file SHALL be removed from the project. The `ask_user` tool is now provided by the bridge extension.

#### Scenario: File removed
- **WHEN** the project is built
- **THEN** `.pi/extensions/ask-user.ts` SHALL NOT exist

### Requirement: Heartbeat acknowledgment handling
The bridge extension SHALL treat incoming `heartbeat_ack` messages as server liveness signals. These messages SHALL be processed by the `ConnectionManager`'s `onMessage` handler, which updates the `lastMessageAt` timestamp used by the watchdog timer.

#### Scenario: Heartbeat ack received
- **WHEN** the bridge receives a `{ type: "heartbeat_ack" }` message from the server
- **THEN** the `ConnectionManager`'s `lastMessageAt` timestamp SHALL be updated
- **AND** no further processing SHALL be required (the ack is consumed by the connection layer)

#### Scenario: Heartbeat sent triggers ack
- **WHEN** the bridge sends a `session_heartbeat` to the server
- **THEN** the server SHALL respond with `heartbeat_ack`
- **AND** the bridge SHALL receive it within the normal WebSocket delivery time

### Requirement: Event subscription model change
The bridge extension's event subscription SHALL change from a curated whitelist to a comprehensive subscription of all pi core event types (minus exclusions). The `model_select` enrichment (adding `thinkingLevel`) and `turn_end` enrichment (adding `contextUsage`) SHALL be preserved. OpenSpec detection and stats extraction are handled server-side.

#### Scenario: All core events forwarded
- **WHEN** any pi core event fires (except `context`, `before_provider_request` and the control events handled specially, including `context_with_system`)
- **THEN** it SHALL be forwarded as an `event_forward` protocol message

#### Scenario: model_select enrichment preserved
- **WHEN** a `model_select` event fires
- **THEN** it SHALL be enriched with `thinkingLevel` and forwarded as `event_forward`

### Requirement: Bridge sends process PID at registration
The bridge SHALL include `process.pid` (the Node.js process ID) in the `session_register` message sent to the server.

#### Scenario: PID included in registration
- **WHEN** the bridge sends a `session_register` message
- **THEN** the message SHALL include a `pid` field set to `process.pid`

#### Scenario: PID is a positive integer
- **WHEN** the bridge registers
- **THEN** the `pid` value SHALL be a positive integer

### Requirement: Bridge wires process scanner timer
The bridge extension SHALL start a process scanner timer during session initialization (alongside existing heartbeat and git poll timers). The timer SHALL call `scanChildProcesses(process.pid)` every 10 seconds. The timer SHALL be added to the bridge state's `timers` array for cleanup on disconnect.

#### Scenario: Timer starts on session init
- **WHEN** the bridge connects and registers a session
- **THEN** a 10-second interval timer for process scanning SHALL be started

#### Scenario: Timer cleared on cleanup
- **WHEN** the bridge disconnects or the session ends
- **THEN** the process scan timer SHALL be cleared via the timers array cleanup

### Requirement: Bridge sends process_list only on change
The bridge SHALL maintain the previous process scan result (array of PIDs). After each scan, it SHALL compare the current PID set to the previous one. A `process_list` message SHALL only be sent when the sets differ.

#### Scenario: First scan with active processes
- **WHEN** the first scan returns two processes
- **THEN** a `process_list` message SHALL be sent (previous was empty)

#### Scenario: Subsequent scan unchanged
- **WHEN** the scan returns the same PIDs as the previous scan
- **THEN** no `process_list` message SHALL be sent

#### Scenario: Process exits between scans
- **WHEN** a previously reported process is no longer in the scan
- **THEN** a `process_list` message SHALL be sent with the updated list

### Requirement: Bridge uses mDNS discovery for server connection
The bridge extension SHALL use mDNS browsing as the primary mechanism to discover the dashboard server, falling back to config-based port probe when mDNS is unavailable.

#### Scenario: Server found via mDNS
- **WHEN** the bridge extension starts and a `_pi-dashboard._tcp` service is advertised on localhost
- **THEN** the bridge SHALL connect to the discovered server's piPort

#### Scenario: mDNS times out — fallback to config
- **WHEN** mDNS browse returns no results within 2 seconds
- **THEN** the bridge SHALL fall back to probing `localhost:<config.piPort>` with `isDashboardRunning()`

#### Scenario: Auto-start with mDNS
- **WHEN** no server is found via mDNS or fallback and `autoStart` is `true`
- **THEN** the bridge SHALL launch the server as a detached process
- **AND** wait for the server's mDNS advertisement (up to 10 seconds, fallback to config probe) before connecting

### Requirement: Remove OpenSpec activity detection from bridge
The bridge extension SHALL NOT call `detectOpenSpecActivity()` or track OpenSpec state (`currentOpenSpecPhase`, `currentOpenSpecChange`). It SHALL NOT send `openspec_activity_update` protocol messages. The `tool_execution_start` and `agent_end` events SHALL be forwarded as raw `event_forward` messages without OpenSpec processing.

#### Scenario: tool_execution_start forwarded without OpenSpec detection
- **WHEN** a `tool_execution_start` event fires
- **THEN** the bridge SHALL forward it as an `event_forward` and SHALL NOT run `detectOpenSpecActivity()`

#### Scenario: agent_end forwarded without OpenSpec clear
- **WHEN** an `agent_end` event fires
- **THEN** the bridge SHALL forward it as an `event_forward` and SHALL NOT send `openspec_activity_update`

### Requirement: Remove stats_update message send from bridge
The bridge extension SHALL NOT call `extractTurnStats()` or send `stats_update` protocol messages. The `turn_end` event SHALL be forwarded as a raw `event_forward` message.

The bridge SHALL enrich `turn_end` events with `contextUsage` from `ctx.getContextUsage()` before forwarding, since this data is only available via the pi process API.

The forwarded `turn_end` SHALL NOT carry pi's boundary payload (`context`, `entries`, `toolResults`), per the boundary-payload redaction of `catch-all-event-forwarding`, whether or not `contextUsage` is available.

#### Scenario: turn_end forwarded with contextUsage enrichment
- **WHEN** a `turn_end` event fires
- **THEN** the bridge SHALL attach `contextUsage` (from `ctx.getContextUsage()`) to the event data and forward it as `event_forward`

#### Scenario: No stats_update message sent
- **WHEN** a `turn_end` event fires
- **THEN** the bridge SHALL NOT send a `stats_update` protocol message

#### Scenario: turn_end without contextUsage is still redacted
- **WHEN** a `turn_end` event fires and `ctx.getContextUsage()` returns `undefined`
- **THEN** the forwarded `turn_end` has no `contextUsage`, `context`, `entries` or `toolResults` field
- **AND** it still carries `turnIndex` and `message`

#### Scenario: Context stats still update after redaction
- **WHEN** a `turn_end` with `contextUsage.tokens` 46056 is forwarded
- **THEN** the session's `contextTokens` becomes 46056

### Requirement: Remove redundant model_update send after model_select
The bridge's `model_select` handler SHALL NOT call `sendModelUpdateIfChanged()`. The event is already enriched with `thinkingLevel` and forwarded — the server extracts model/thinkingLevel via `extractSessionUpdates()`.

The `model_update` protocol message type is retained for state sync on reconnect (sent from `sendStateSync`), not removed.

#### Scenario: model_select does not trigger model_update
- **WHEN** a `model_select` event fires
- **THEN** the bridge SHALL enrich it with `thinkingLevel`, forward as `event_forward`, and SHALL NOT call `sendModelUpdateIfChanged()`

### Requirement: Skill command intercepts and injects SKILL.md
When a `/skill:<name>` command is sent from the dashboard, the bridge extension's `sessionPrompt` handler SHALL detect the skill command pattern, look up the skill's SKILL.md path from `pi.getCommands()`, read the file content, and send it as a user message so the LLM receives the skill context. If the skill is not found, the command SHALL be sent as-is (fallback to current behavior). In a team-confined session this requirement SHALL NOT apply: `sessionPrompt` is unreachable there, the bridge SHALL NOT consult `pi.getCommands()` for skills, and SHALL expand `/skill:<name>` only for the session's effective skills from their own `SKILL.md`, refusing any other `/skill:` instead of sending it as-is.

#### Scenario: Known skill command injects SKILL.md content
- **WHEN** the user sends `/skill:openspec-explore` from the dashboard
- **THEN** the bridge looks up "skill:openspec-explore" in `pi.getCommands()`
- **AND** reads the SKILL.md file at the command's `path` field
- **AND** sends the SKILL.md content as a user message to the LLM

#### Scenario: Unknown skill falls back to plain message
- **WHEN** the user sends `/skill:nonexistent` from the dashboard
- **AND** no matching command with `source: "skill"` exists
- **THEN** the text is sent as a regular user message (current behavior)

#### Scenario: Skill command with additional text
- **WHEN** the user sends `/skill:openspec-explore some additional context`
- **THEN** the SKILL.md content is sent followed by the additional context text

#### Scenario: Team session never falls back to the registry
- **WHEN** a team-confined session whose effective skills are `[review]` receives `/skill:openspec-explore`, which `pi.getCommands()` lists
- **THEN** the registry is not consulted, no skill text is read or sent, and the user sees "skill not available"

### Requirement: Extension server-launcher captures stderr to log file
The bridge extension's `launchServer` function in `packages/extension/src/server-launcher.ts` SHALL capture stdout and stderr of the spawned server process to `~/.pi/dashboard/server.log` (opened in append mode), rather than using `stdio: "ignore"`. The child SHALL remain detached and `unref`'d.

#### Scenario: Launch failure surfaces in log
- **WHEN** the extension spawns the server and the child process exits immediately with an error (e.g. `ERR_UNSUPPORTED_ESM_URL_SCHEME`, missing loader, port bind failure)
- **THEN** the error output SHALL be appended to `~/.pi/dashboard/server.log`
- **AND** SHALL be readable without re-running the command

#### Scenario: Successful launch still detaches
- **WHEN** the extension spawns the server and it starts successfully
- **THEN** the child SHALL be `unref`'d and the parent pi process SHALL be free to exit without terminating the server

### Requirement: Auto-start failure notification includes log path
When the bridge's `autoStartServer` flow catches a `launchServer` failure, the `ui.notify` message SHALL include the absolute path to `~/.pi/dashboard/server.log` so users can inspect the crash output without prior knowledge of the convention.

#### Scenario: Failure notification surfaces log path
- **WHEN** `launchServer` returns `{ success: false }` or throws during auto-start
- **THEN** `ui.notify` SHALL be called with a message that includes the absolute path `~/.pi/dashboard/server.log` (or its platform-expanded equivalent)

### Requirement: Bridge does not call pi session-replacement APIs

The bridge extension SHALL NOT invoke `pi.newSession(...)`, `ctx.fork(...)`, or `ctx.switchSession(...)` from any code under `packages/extension/src/` (excluding `__tests__/`).

These three APIs trigger pi's session-replacement flow, which (per pi 0.69.0+) invalidates any captured pre-replacement `pi`/`ctx`/session-bound objects on next access. The bridge holds long-lived caches (`cachedCtx`, `cachedModelRegistry`, `cachedHasUI`, held by the bridge extension; `modelRegistry` in `provider-register.ts`) that depend on pi being the *only* originator of session replacement, so we can re-capture inside the resulting `session_start` handler (see the bridge extension's `pi.on("session_start", ...)` handler keying on `event.reason ∈ {"new","fork","resume"}`).

#### Scenario: Source-grep guard fails the build on a new replacement call
- **WHEN** any `.ts` file under `packages/extension/src/` (other than `__tests__/`) contains the literal substring `pi.newSession(`, `ctx.fork(`, or `ctx.switchSession(`
- **THEN** the test `packages/extension/src/__tests__/no-session-replacement-calls.test.ts` SHALL fail with the offending file:line

#### Scenario: Allowed within tests
- **WHEN** the same substrings appear under `packages/extension/src/__tests__/` (e.g. mocking pi for a unit test)
- **THEN** the guard test SHALL ignore them

### Requirement: Bridge cached session state is session-scoped

`cachedCtx`, `cachedModelRegistry`, and `cachedHasUI` held by the bridge extension, and the `modelRegistry` reference in `provider-register.ts`, SHALL be treated as session-scoped. They SHALL be re-captured in every `session_start` handler invocation (regardless of `event.reason`) and SHALL NOT be read after `session_shutdown` for that session has fired.

#### Scenario: session_start re-captures ctx and modelRegistry
- **WHEN** `pi.on("session_start", ...)` fires
- **THEN** `cachedCtx` and `cachedModelRegistry` SHALL be assigned from the freshly emitted `ctx`
- **AND** any later-registered listener that reads them SHALL see the new references, not the previous session's

#### Scenario: No session-bound access after shutdown
- **WHEN** `session_shutdown` fires for the current session
- **THEN** subsequent code paths SHALL NOT invoke session-bound methods on `cachedCtx` (e.g. `cachedCtx.sessionManager.getSessionId()`)
- **AND** the bridge SHALL wait for the next `session_start` re-capture before resuming session-bound work

### Requirement: Bridge SHALL NOT register a TUI multiselect arm that consumes `originals.custom`

The bridge extension's TUI PromptBus adapter (registered by the bridge extension when `ctx.hasUI === true`) MUST NOT contain an `else if (prompt.type === "multiselect" && ... originals.custom ...)` arm that calls `await originals.custom(...)` and uses its resolution to drive a `bus.respond(...)` call.

The reason: pi 0.70's RPC mode (used by every dashboard-spawned headless session) defines `ExtensionUIContext.custom` as an unconditional no-op:

```javascript
async custom() {
    // Custom UI not supported in RPC mode
    return undefined;
},
```

(source: `~/.nvm/.../@earendil-works/pi-coding-agent/dist/modes/rpc/rpc-mode.js`)

Any TUI adapter arm that awaits `originals.custom(...)` in dashboard headless mode will therefore receive `undefined` synchronously (one event-loop tick), interpret it as cancellation, and call `bus.respond({ cancelled: true, source: "tui" })`. The PromptBus's first-response-wins semantics will then dismiss the dashboard's already-rendered `MultiselectRenderer` before the user can interact with it.

The bridge's `ctx.ui.multiselect` PromptBus patch (added by the predecessor change `fix-multiselect-auto-cancel-on-dashboard`) already routes multiselect through the bus to the `DashboardDefaultAdapter`, which renders a working browser dialog via the registered client `MultiselectRenderer`. No TUI adapter participation is needed for dashboard sessions, and pure-TUI sessions on pi 0.70 RPC have no working `ctx.ui.custom` path to participate through anyway. The TUI multiselect arm is therefore prohibited until pi-coding-agent restores `ctx.ui.custom` in RPC mode.

This requirement is enforced by a repository-level lint test (`packages/extension/src/__tests__/no-tui-multiselect-arm-regression.test.ts`) that scans the module owning the TUI PromptBus adapter and fails if the source contains the co-occurrence of `originals.custom` AND `prompt.type === "multiselect"`. Either substring alone is permitted — the prohibition is on the combination.

#### Scenario: Lint passes when `bridge.ts` does not contain the offending co-occurrence
- **WHEN** the lint test reads the source of the module owning the TUI PromptBus adapter
- **AND** the source does NOT contain `originals.custom` and `prompt.type === "multiselect"` together
- **THEN** the lint test SHALL pass

#### Scenario: Lint fails if a contributor re-adds the TUI multiselect arm
- **WHEN** a future refactor adds back the `else if (prompt.type === "multiselect" && ... originals.custom)` arm
- **THEN** the lint test `no-tui-multiselect-arm-regression.test.ts` SHALL fail with a message that includes the file path, the matched lines, and a one-line pointer to this change name

#### Scenario: `originals.custom` capture without consumption is permitted
- **WHEN** the scanned module captures `originals.custom = ctx.ui.custom?.bind(ctx.ui)` (e.g., for a *different* future use that does not include `prompt.type === "multiselect"`)
- **THEN** the lint test SHALL pass — the prohibited pattern is the co-occurrence, not either substring alone

#### Scenario: `prompt.type === "multiselect"` outside the TUI adapter is permitted
- **WHEN** the scanned module references `type: "multiselect"` in the `(ctx.ui as any).multiselect = (title, options, opts) => bus.request({ type: "multiselect", ... })` patch
- **THEN** the lint test SHALL pass — that string is in the patch site, not in the TUI adapter, and is part of the working bus-routed primary path

### Requirement: Bridge SHALL patch `ctx.ui.multiselect` alongside select/input/confirm/editor

The bridge extension's `session_start` PromptBus patching block SHALL include an assignment of `multiselect` onto `ctx.ui`, parallel to the existing `select`, `input`, `confirm`, and `editor` patches. Omitting this assignment is the regression that caused the dashboard multiselect to silently auto-cancel — the `polyfillMultiselect` helper consults `ctx.ui.multiselect` as its primary path, and without the patch it falls into a TUI-only `ctx.ui.custom` branch that does not render a browser dialog in dashboard / RPC mode.

The assignment MUST issue `bus.request` with `type: "multiselect"` and decode the response per the rules in the `multiselect-dialog` capability ("Bridge routes `ctx.ui.multiselect` through PromptBus" requirement). The decode helper (referred to here as `decodeMultiselectAnswer`) SHALL be a pure function over `{ cancelled, answer }` so it can be exercised in unit tests without instantiating a live PromptBus.

If `(ctx.ui as any).multiselect` is already a function before the patch runs (defensive — covers future upstream additions to pi's `ExtensionUIContext`), the bridge SHALL emit a one-time `console.warn("[bridge] ctx.ui.multiselect already exists — overriding for PromptBus routing")` and proceed with the assignment. The override is intentional: even if pi later ships a built-in `ctx.ui.multiselect`, the bridge's bus-routed version is the one that participates in PromptBus's first-response-wins semantics.

#### Scenario: Patch block assigns ctx.ui.multiselect
- **WHEN** the bridge's `session_start` handler runs through the PromptBus patching block on a stub `ctx`
- **THEN** `typeof ctx.ui.multiselect === "function"` SHALL be true after the block completes

#### Scenario: Patched method dispatches the correct bus.request
- **WHEN** an extension calls `ctx.ui.multiselect("Pick", ["a","b"], { message: "ctx" })` after the patch
- **THEN** `bus.request` SHALL be called with `{ pipeline: "command", type: "multiselect", question: "Pick", options: ["a","b"], metadata: { message: "ctx" } }`

#### Scenario: Decode helper handles all four response shapes
- **WHEN** `decodeMultiselectAnswer({ cancelled: true })` is called → SHALL return `undefined`
- **WHEN** `decodeMultiselectAnswer({ cancelled: false, answer: '["a","b"]' })` → SHALL return `["a","b"]`
- **WHEN** `decodeMultiselectAnswer({ cancelled: false, answer: "[]" })` → SHALL return `[]` (empty selection)
- **WHEN** `decodeMultiselectAnswer({ cancelled: false, answer: "not-json" })` → SHALL return `[]` (graceful degradation, no throw)

#### Scenario: Pre-existing ctx.ui.multiselect triggers a warning, not an error
- **WHEN** the bridge's patch block runs against a `ctx` whose `ui.multiselect` is already a function
- **THEN** `console.warn` SHALL be called with a message containing `"already exists"`
- **AND** the patch SHALL still complete (the bus-routed version replaces the prior assignment)
- **AND** subsequent calls to `ctx.ui.multiselect(...)` SHALL flow through `bus.request`, not the prior implementation

### Requirement: Default model applied only to brand-new sessions

The bridge extension SHALL apply `config.defaultModel` (via `pi.setModel()`) only when the spawned pi process represents a brand-new session — i.e. when `ctx.sessionManager.buildSessionContext().messages.length === 0` at the time the bridge handles `session_start`. For sessions with existing messages (resumed via `--session`, forked via `--fork`, or reloaded mid-process), the bridge SHALL NOT call `pi.setModel()` and SHALL leave the session's existing model untouched.

The detection signal SHALL be the count of `message` entries returned by `ctx.sessionManager.buildSessionContext().messages`, NOT the raw entry count from `ctx.sessionManager.getEntries()`. This mirrors pi's own `hasExistingSession` predicate in `pi-coding-agent/dist/core/sdk.js` (`existingSession.messages.length > 0`). Pi auto-appends `model_change` and `thinking_level_change` setup entries to a brand-new session BEFORE emitting `session_start`, so `getEntries().length` is ≥ 2 even for sessions with no user history; only `buildSessionContext().messages` correctly distinguishes "brand-new" from "has history".

If `ctx.sessionManager.buildSessionContext` is unavailable (older pi versions), the bridge SHALL fall back to `0` (apply the default model) rather than `Infinity` (skip it) — preferring a one-time model overwrite on resume over silent failure on new sessions.

This rule SHALL apply to both call sites of the default-model application:

1. The direct call inside the `session_start` handler.
2. The deferred retry path that fires when a previously-unavailable custom provider becomes ready after `session_start` (`pendingDefaultModel`).

The pre-existing gate on `event.reason === "startup"` SHALL remain in place; the message-count check is an additional AND condition, not a replacement.

#### Scenario: Brand-new session gets default model

- **WHEN** the dashboard spawns pi without `--session` or `--fork` and `session_start` fires with `reason === "startup"`
- **AND** `ctx.sessionManager.buildSessionContext().messages.length === 0`
- **AND** `config.defaultModel` is set and the model is resolvable in the model registry
- **THEN** the bridge SHALL call `pi.setModel()` with the resolved default model

#### Scenario: Brand-new session with pre-emit setup entries gets default model

- **WHEN** the dashboard spawns pi without `--session` or `--fork` and `session_start` fires with `reason === "startup"`
- **AND** pi has auto-appended `model_change` and `thinking_level_change` entries to the session via `sdk.js` (so `ctx.sessionManager.getEntries().length === 2`)
- **AND** `ctx.sessionManager.buildSessionContext().messages.length === 0` (those setup entries are not messages)
- **AND** `config.defaultModel` is set and resolvable
- **THEN** the bridge SHALL call `pi.setModel()` with the resolved default model
- **AND** the bridge SHALL NOT be misled by the non-zero `getEntries()` count

#### Scenario: Resumed session keeps its existing model

- **WHEN** the dashboard spawns pi with `--session <file>` and `session_start` fires with `reason === "startup"`
- **AND** `ctx.sessionManager.buildSessionContext().messages.length > 0` (the persisted session had prior user/assistant messages)
- **THEN** the bridge SHALL NOT call `pi.setModel()`
- **AND** the session SHALL continue with whatever model pi loaded from the persisted session

#### Scenario: Forked session inherits parent's model

- **WHEN** the dashboard spawns pi with `--fork <file>` and `session_start` fires with `reason === "startup"`
- **AND** `ctx.sessionManager.buildSessionContext().messages.length > 0` (parent messages copied by `SessionManager.forkFrom`)
- **THEN** the bridge SHALL NOT call `pi.setModel()`
- **AND** the forked session SHALL run with the model inherited from the parent session

#### Scenario: Bridge reload of in-flight session keeps model

- **WHEN** the bridge reloads (e.g. via `/reload`) while a session has prior messages
- **AND** `session_start` re-fires with `reason === "startup"` (or `"reload"`, which is also filtered by the reason gate)
- **AND** `ctx.sessionManager.buildSessionContext().messages.length > 0`
- **THEN** the bridge SHALL NOT call `pi.setModel()`

#### Scenario: Custom provider readiness retry respects the gate

- **WHEN** a brand-new session (`messages.length === 0`) triggers default-model application but the configured model's provider is not yet registered, so `pendingDefaultModel` is set
- **AND** later the provider becomes ready and the retry fires
- **THEN** the bridge SHALL apply the default model

- **WHEN** a resumed or forked session (`messages.length > 0`) reaches `session_start` and `pendingDefaultModel` is left null (because the message-count gate returned false)
- **AND** the provider becomes ready later
- **THEN** no default-model application SHALL occur

#### Scenario: Default model not configured

- **WHEN** any session starts and `config.defaultModel` is unset
- **THEN** the bridge SHALL NOT call `pi.setModel()` regardless of message count

#### Scenario: Older pi without buildSessionContext falls back to apply

- **WHEN** the bridge runs against a pi version where `ctx.sessionManager.buildSessionContext` is undefined
- **AND** `session_start` fires with `reason === "startup"`
- **AND** `config.defaultModel` is set and resolvable
- **THEN** the bridge SHALL treat the message count as `0` (via optional-chaining `?? 0`)
- **AND** the bridge SHALL call `pi.setModel()` with the resolved default model
- **AND** the bridge SHALL prefer this "apply on resume" failure mode over the alternative "silently skip on new"

### Requirement: Bridge extension ships a universal `browser` skill

The bridge extension's `package.json` SHALL declare a `browser` skill in its `pi.skills[]` array, pointing at `.pi/skills/browser`. The extension's `files[]` array SHALL include `.pi/skills/browser/` so the directory ships in the published npm tarball.

The skill content (SKILL.md, references, UPSTREAM.md, LICENSE) is specified by the `default-browser-skill` capability; this requirement covers only the registration mechanics.

#### Scenario: pi.skills[] declares the skill

- **WHEN** `packages/extension/package.json` is parsed
- **THEN** the `pi.skills` array SHALL contain the entry `.pi/skills/browser`

#### Scenario: Skill files ship in the published package

- **WHEN** `packages/extension/package.json` is parsed
- **THEN** the `files` array SHALL contain `.pi/skills/browser/` (or an equivalent glob that includes it)

#### Scenario: Skill loads in real sessions

- **WHEN** a pi session installs the bridge extension and starts
- **THEN** `pi.getCommands()` SHALL include an entry with `name === "browser"` and `source === "skill"`

### Requirement: Bridge does not auto-install agent-browser

The bridge extension SHALL NOT attempt to install the `agent-browser` or `pi-agent-browser` package automatically at session start or during skill registration. The user remains in control of installing the CLI; the skill's Step-0 preflight handles the missing-CLI case by instructing the user.

#### Scenario: No install side-effects at registration

- **WHEN** the bridge extension registers the `browser` skill at session start
- **THEN** the bridge SHALL NOT spawn `npm install`, `pi install`, or any equivalent install command
- **AND** the bridge SHALL NOT modify the user's `.pi/settings.json` or `~/.pi/agent/settings.json` to add either package

### Requirement: Bridge SHALL flip `ctx.hasUI` to `true` after wiring the UI proxy

After the bridge has installed PromptBus wrappers on the dialog methods `ctx.ui.confirm`, `ctx.ui.select`, `ctx.ui.input`, `ctx.ui.editor` and `ctx.ui.multiselect`, and has installed the notify proxy on `ctx.ui.notify` (which sends the dedicated `notify` frame and never enters PromptBus), the bridge SHALL assign `ctx.hasUI = true` on the live `ctx` object.

The assignment SHALL happen AFTER the bridge has captured the original `ctx.hasUI` value into its `cachedHasUI` state (used by `source-detector.detectSessionSource`). `cachedHasUI` MUST retain the pi-supplied original value; only the live `ctx.hasUI` is flipped.

The assignment SHALL be guarded with try/catch so that if a future pi release makes `ctx.hasUI` non-writable, the bridge logs a single `[dashboard] failed to flip ctx.hasUI` warning and continues without crashing.

Rationale: extensions branch on `ctx.hasUI` to decide whether to call `ctx.ui.notify`, render dialogs, or short-circuit interactive flows. The bridge already provides a working UI surface via PromptBus over the patched `ctx.ui.*` methods — `ctx.hasUI` MUST reflect that reality so extensions like `context-mode` (`/ctx-stats`, `/ctx-doctor`) and `pi-agent-browser` (binary auto-install prompt) take their UI-present branch and render output in the dashboard.

The transport for a forwarded `ctx.ui.notify` is the `notify` message, NOT `prompt_request`. A notification is fire-and-forget and produces no dismissal, so routing it over the prompt channel makes it an unanswerable pending prompt. See the `notify-message-channel` capability.

#### Scenario: Headless RPC session — flip happens
- **WHEN** the bridge's `session_start` handler runs in a dashboard-spawned `pi --mode rpc` session where pi initialized `ctx.hasUI = false`
- **AND** the bridge has executed the `ctx.ui.*` PromptBus patching block
- **THEN** `ctx.hasUI` SHALL be `true` on the live `ctx` object
- **AND** the bridge's `cachedHasUI` field SHALL be `false` (preserving the pre-flip value)

#### Scenario: Source detection unaffected
- **WHEN** the bridge calls `detectSessionSource(cachedHasUI, sessionFile)` after the flip
- **THEN** `cachedHasUI` SHALL still be the original pi-supplied value (e.g. `false` for dashboard-spawned RPC, `true` for tmux)
- **AND** session source classification ("dashboard" vs "tmux") SHALL be identical to behavior before this change

#### Scenario: Tmux session — flip is a no-op
- **WHEN** the bridge's `session_start` handler runs in a tmux-spawned session where pi initialized `ctx.hasUI = true`
- **THEN** `ctx.hasUI` SHALL remain `true` after the flip
- **AND** `cachedHasUI` SHALL be `true`

#### Scenario: Context-mode slash command renders in dashboard RPC session
- **WHEN** a user dispatches `/ctx-stats` from the dashboard in a headless-RPC session
- **AND** context-mode's handler reads `ctx.hasUI`
- **THEN** `ctx.hasUI` SHALL evaluate truthy
- **AND** context-mode SHALL call `ctx.ui.notify(text, "info")`
- **AND** the bridge's patched `notify` SHALL forward a `notify` message to the dashboard server
- **AND** it SHALL NOT forward a `prompt_request`
- **AND** the dashboard SHALL render the notify body as a chat card

#### Scenario: Non-writable `ctx.hasUI` is handled gracefully
- **WHEN** the bridge attempts `ctx.hasUI = true` and the assignment throws (e.g. pi made `hasUI` a getter / frozen field in a future release)
- **THEN** the bridge SHALL catch the error
- **AND** the bridge SHALL log `[dashboard] failed to flip ctx.hasUI` exactly once
- **AND** `session_start` SHALL continue without crashing

### Requirement: Bridge listens to thinking_level_select

The bridge SHALL register a `pi.on("thinking_level_select", ...)` listener and SHALL push a `model_update` message via the existing `sendModelUpdateIfChanged` debouncer whenever the listener fires. The bridge SHALL NOT rely on `model_select` to surface thinking-level changes.

The model-tracker's equality check that gates `model_update` pushes SHALL consider both `model` and `thinkingLevel` — a change in thinkingLevel alone (model unchanged) SHALL still produce a push.

Supported Anthropic transports now persist per-turn thinking effort themselves and recover from signed-thinking mismatches. The bridge SHALL therefore remain a pure observer of thinking level: it SHALL report the level pi reports and SHALL NOT re-apply, cache-and-replay, or otherwise re-assert a thinking level onto the session. Where the dashboard derives selectable levels (`deriveSupportedThinkingLevels`), that derivation SHALL remain a read-only capability projection and SHALL NOT double-handle effort that pi already persists.

#### Scenario: Thinking level change without model change
- **WHEN** the user changes thinking level from `medium` to `high` (model unchanged)
- **AND** pi emits `thinking_level_select`
- **THEN** the bridge SHALL emit one `model_update` with the existing model and the new thinkingLevel `"high"`

#### Scenario: Repeated event with same level is a no-op
- **WHEN** `thinking_level_select` fires twice with the same value
- **THEN** the bridge SHALL push at most one `model_update` for that value (the second is suppressed by the existing debouncer)

#### Scenario: Bridge does not re-assert persisted effort
- **GIVEN** pi persists thinking effort across turns on a supported Anthropic transport
- **WHEN** a new turn begins
- **THEN** the bridge SHALL NOT write a thinking level back onto the session
- **AND** the level surfaced to the dashboard SHALL be the one pi reports

#### Scenario: No version gate on the thinking-level listener
- **WHEN** the bridge registers its `thinking_level_select` listener
- **THEN** the registration SHALL be unconditional
- **AND** SHALL NOT read the reported pi version to decide whether to register

#### Scenario: Signed-thinking mismatch is handled upstream
- **GIVEN** a provider returns a signed-thinking mismatch that pi recovers from internally
- **WHEN** the turn completes
- **THEN** the bridge SHALL NOT implement its own mismatch recovery
- **AND** SHALL forward the resulting events unchanged

### Requirement: Bridge handles stop_after_turn for graceful exit

The bridge SHALL accept a `{ type: "stop_after_turn", sessionId }` message from the server. On receipt, the bridge SHALL set a per-session flag (`shouldStopAfterTurn = true`) and, on the next `pi.events.on("turn_end")` callback while the flag is set, SHALL call `cachedCtx.shutdown()` (graceful) — falling back to `cachedCtx.abort()` only if `shutdown` is unavailable. The flag SHALL be cleared after the shutdown call is initiated. Repeated `stop_after_turn` messages while the flag is already set SHALL be no-ops.

The `turn_end` listener SHALL be wrapped in try/catch — failure SHALL NOT crash the bridge.

#### Scenario: Stop after turn waits for clean boundary
- **WHEN** the bridge receives `stop_after_turn` while pi is mid-stream
- **THEN** the bridge SHALL set the flag and let the current turn complete
- **AND** at the next `turn_end`, SHALL call `cachedCtx.shutdown()`, clearing the flag

#### Scenario: Idempotent flag set
- **WHEN** the bridge receives `stop_after_turn` twice in rapid succession before any `turn_end` fires
- **THEN** the flag SHALL be set once and the second message SHALL be a no-op (no second shutdown)

#### Scenario: Falls back when shutdown unavailable
- **WHEN** `cachedCtx.shutdown` is not a function (e.g. older pi or invalid state)
- **THEN** the bridge SHALL call `cachedCtx.abort()` instead and log a warning, preserving the clean-termination intent at best-effort

### Requirement: Bridge reports its session's pi version

The bridge SHALL report the pi-coding-agent version of the process it runs inside, per session, via a `{ type: "pi_version_update", sessionId, version }` message to the server. The version SHALL be read from inside the bridge's own process using an `exports`-safe resolution: resolve the package **entry** (`@earendil-works/pi-coding-agent`, the always-exported `"."` specifier) via the ESM resolver `import.meta.resolve` (which honours the `import` condition), then walk up from the resolved file to the nearest `package.json` whose `name` equals `@earendil-works/pi-coding-agent` and read its `version`. The bridge SHALL NOT resolve the `./package.json` subpath directly (a package whose `exports` omits that subpath makes it unresolvable), NOR use the CJS `createRequire().resolve` on the entry (pi's `"."` export defines only `import`/`types`, so the CJS `require` condition finds no target and also throws `ERR_PACKAGE_PATH_NOT_EXPORTED`). This per-session read is the ground-truth pi for that session — distinct from the server-side `readCurrentPiVersion()` read that drives the global `/api/health.compatibility` advisory.

The bridge SHALL send the message once when the session registers, and again whenever a later read yields a version different from the last value sent (including after an out-of-band pi upgrade). A module-scoped `lastPiVersion` SHALL suppress redundant sends, including across reconnect. The version re-read SHALL piggyback on the existing git/model poll tick (`runGitPollTick`, 30s) — no dedicated timer.

A read failure SHALL log a warning and skip the send without crashing the bridge or interrupting the heartbeat; the next tick retries. A version that cannot be located (entry unresolvable, or no matching `package.json` found while walking up) SHALL yield `undefined` and be skipped silently, NOT raise a recurring error.

#### Scenario: Push at session register
- **WHEN** the bridge registers a session against pi 0.80.2
- **THEN** the bridge SHALL send `{ type: "pi_version_update", sessionId, version: "0.80.2" }`

#### Scenario: Restrictive exports map still yields version
- **WHEN** the installed `@earendil-works/pi-coding-agent` declares `exports` that omit `./package.json` (e.g. only `"."` is exported)
- **THEN** the bridge SHALL still read the version by resolving the `"."` entry and walking up to the matching `package.json`
- **AND** SHALL NOT throw `ERR_PACKAGE_PATH_NOT_EXPORTED`
- **AND** SHALL NOT emit a recurring "pi version read failed" warning on every poll tick

#### Scenario: No push when version unchanged
- **WHEN** a poll tick re-reads the same version already sent
- **THEN** no `pi_version_update` SHALL be sent

#### Scenario: Push after out-of-band upgrade
- **WHEN** the user runs `pi update --self` so the bridge's process now resolves to a newer pi version
- **AND** the next poll tick fires
- **THEN** the bridge SHALL send `pi_version_update` with the new version

#### Scenario: Read failure is silent
- **WHEN** the pi version read throws
- **THEN** the bridge SHALL log a warning, skip the send, and keep the poll loop running

#### Scenario: Reconnect does not redundantly push
- **WHEN** the bridge reconnects against the same pi version it last sent
- **THEN** no `pi_version_update` SHALL be sent because `lastPiVersion` is unchanged

### Requirement: Server stores and broadcasts reported pi version

The bridge SHALL report the version of the pi process it runs inside, read by walking up from that process's entry point (`process.argv[1]`) to the nearest pi-coding-agent manifest, never by resolving the package by name. On receipt of `pi_version_update`, the server SHALL store `version` as `DashboardSession.piVersion` for that session and broadcast a session update to subscribed browsers, mirroring the `git_info_update` handling. Older bridges that never send the message SHALL leave `piVersion` undefined; its presence drives the read-only display in the session header and the below-floor warning (`pi-core-version-check`).

#### Scenario: Stored and broadcast
- **WHEN** the server receives `{ type: "pi_version_update", sessionId, version: "0.80.2" }`
- **THEN** the session record's `piVersion` SHALL become `"0.80.2"`
- **AND** a session-updated broadcast carrying `{ piVersion: "0.80.2" }` SHALL be sent to that session's browser subscribers

### Requirement: Bridge normalizes agent_settled to one terminal signal per run

The bridge SHALL subscribe to pi's native `agent_settled` event and forward it as an `event_forward`, setting `getBridgeState().isAgentStreaming = false`. Because `piCompatibility.minimum` now tracks the pinned runtime in lockstep, every pi whose version is known and at or above the floor emits `agent_settled` natively; the bridge SHALL NOT synthesize an `agent_settled` event, SHALL NOT gate this behavior on the reported pi version, and SHALL NOT carry a version-comparison helper for this purpose. The bridge SHALL NOT require or advertise a `session_register` capability flag for this.

**Unknown-version carve-out.** `pi-runtime-selection` exempts a candidate whose version cannot be determined from the floor check, so such a runtime remains selectable and could in principle predate native `agent_settled` (pi < `0.80.4`). The "exactly one terminal settle per run" contract is therefore guaranteed only for known-version runtimes at or above the floor. This is accepted deliberately: an unknown-version runtime is outside every other guarantee the floor provides, and restoring synthesis for it would reintroduce the untestable below-floor branch class the lockstep floor exists to remove.

Removing the synthesis path also removes a latent defect: the retired comparator evaluated the major component first and returned "supported" for any major ≥ 1, so the gate would have silently mis-answered on a future pi `1.x`.

#### Scenario: Native agent_settled forwarded, streaming cleared
- **WHEN** pi emits `agent_settled`
- **THEN** the bridge SHALL forward one `event_forward{eventType:"agent_settled"}` and set `isAgentStreaming=false`
- **AND** SHALL NOT emit any additional `agent_settled`

#### Scenario: agent_end alone does not produce a settle
- **WHEN** the bridge forwards an `agent_end`
- **THEN** the bridge SHALL NOT emit a synthesized `agent_settled` alongside or after it
- **AND** the dashboard SHALL receive exactly one terminal `agent_settled` per run, sourced from pi

#### Scenario: No version gate on the settle path
- **WHEN** the bridge initializes its event subscriptions
- **THEN** the `agent_settled` subscription SHALL be unconditional
- **AND** SHALL NOT read the reported pi version to decide its behavior

### Requirement: Bridge pushes external renames from session_info_changed via the auto-namer's self-filter

The bridge SHALL register `pi.on("session_info_changed", ...)` (pi 0.80.3+, try/catch) and SHALL route the new name through the existing `autoNamer.onObservedName(name)`, which classifies self-applied, system-applied, or external via `classifyNameChange` and reports (locking out auto-naming) ONLY when external. The bridge's own `pi.setSessionName(...)` auto-name echoing back through the event SHALL be classified self, and a dashboard `system`-origin rename echoing back SHALL be classified system; neither SHALL push or lock out. The recorded self-applied and system-applied names SHALL be normalized with pi's own name sanitization (`replace(/[\r\n]+/g, " ").trim()`) so a name containing internal newlines still matches the sanitized name pi carries in the event. The turn-end name poll SHALL remain as a fallback.

#### Scenario: External rename pushes and locks out
- **WHEN** `session_info_changed` fires with a name the auto-namer classifies external
- **THEN** the bridge SHALL push exactly one `session_name_update{nameSource:"user"}` and lock out auto-naming

#### Scenario: Bridge's own auto-name echo is ignored, including a newline-bearing title
- **WHEN** the bridge auto-applies a multi-word title containing a newline and pi emits `session_info_changed` with the sanitized (newline-collapsed) form
- **THEN** the normalized self-applied comparison SHALL classify it self
- **AND** the bridge SHALL NOT push a `session_name_update` and SHALL NOT lock out auto-naming

#### Scenario: Dashboard system rename echo is ignored
- **WHEN** the server sends a `system`-origin rename and pi emits `session_info_changed` with that name
- **THEN** the auto-namer SHALL classify it system
- **AND** the bridge SHALL NOT push `session_name_update{nameSource:"user"}` and SHALL NOT lock out auto-naming

#### Scenario: Absent event falls back to poll
- **WHEN** pi does not emit `session_info_changed`
- **THEN** the existing turn-end name poll SHALL still detect an external rename (today's behavior)

### Requirement: Bridge auto-decides project_trust for dashboard-spawned headless sessions in the activation cwd

The bridge SHALL capture `activationCwd = process.cwd()` and whether the session is dashboard-spawned at bridge **activation** (before any `project_trust` event can fire — the event is emitted during resource-loader reload, ahead of `session_start`); dashboard-spawned SHALL be derived once from the single-use spawn token present at activation, which the bridge SHALL then remove from its process environment while keeping the value for its first registration. It SHALL register a `project_trust` handler (pi 0.79.0+) as a personal extension that reads `eventCwd` from the event's `cwd`, falling back to its own per-event `ctx` argument, inside try/catch; any error SHALL yield undecided. When pi's trust store file (of the running pi's agent directory, read without pi's lock) holds a recorded entry for `eventCwd` or an ancestor, or cannot be read, parsed or validated, the handler SHALL return undecided, so pi's own resolution applies — a deliberate change: a dashboard-spawned headless session in an activation cwd the user recorded as untrusted no longer auto-trusts. Otherwise it SHALL resolve `eventCwd`, the activation cwd included, through the `pi-trust-mirror` decision from the snapshot and, when the snapshot does not cover it and the live-query conditions hold, from the `pi-trust-mirror` live trust query, awaited for at most `piTrustMirror.liveQueryTimeoutMs` (the handler is asynchronous; pi awaits it) — consulting dashboard trust for sessions other than dashboard-spawned headless ones only when `piTrustMirror.coverInteractive` is true — and SHALL decide "trust" for this run when that yields dashboard trust, returning undecided otherwise. There is no activation-cwd rule of its own: a dashboard spawn into a folder that no dashboard trust source covers (a pinned folder, a folder inside a workspace folder, a covered access grant or YOLO root) SHALL NOT be auto-trusted, whichever road spawned it, and pi's own resolution applies. A dashboard-spawned headless session whose activation cwd the `pi-trust-mirror` forbidden-folder rules exclude (temporary, `~/Downloads`, `~/.cache` or forbidden folders) SHALL log `forbidden-folder`, and the reason SHALL be logged whenever a dashboard-spawned session is denied trust it would have had before this change (`not-covered` when no source covers the folder, else the existing reason code). Trust SHALL be per-run (never remembered). `ctx.isProjectTrusted()` SHALL be logging-only. Because pi applies the first yes/no among extension handlers, a "trust" from the bridge takes precedence over a later user extension's refusal; this SHALL be documented.

#### Scenario: Dashboard-spawned headless session in its activation cwd auto-trusts
- **WHEN** a dashboard-spawned headless RPC session raises `project_trust` while `eventCwd` equals `activationCwd`, dashboard trust covers the folder (for example it is pinned), and pi's trust store has no recorded entry for it or an ancestor
- **THEN** the handler SHALL decide "trust" for this run

#### Scenario: Activation cwd outside dashboard trust is not auto-trusted
- **WHEN** a dashboard-spawned headless RPC session raises `project_trust` while `eventCwd` equals `activationCwd`, the folder is unpinned, outside every workspace folder, covered by no grant or YOLO root, and `trust.json` has no entry for it
- **THEN** the handler SHALL return undecided, log `not-covered`, and pi's own resolution SHALL apply

#### Scenario: Recorded refusal beats the activation-cwd rule
- **WHEN** a dashboard-spawned headless RPC session raises `project_trust` in its activation cwd and `trust.json` records `false` for that cwd
- **THEN** the handler SHALL return undecided, and pi's recorded refusal SHALL apply

#### Scenario: Activation cwd in a temporary folder does not auto-trust
- **WHEN** a dashboard-spawned headless RPC session raises `project_trust` in its activation cwd `/private/tmp/clone`
- **THEN** the handler SHALL return undecided

#### Scenario: Interactive/TUI session defers
- **WHEN** an interactive (non-headless) session raises `project_trust`, `piTrustMirror.coverInteractive` is false, and dashboard trust covers `eventCwd`
- **THEN** the handler SHALL return undecided

#### Scenario: Interactive session uses dashboard trust only when covered
- **WHEN** an interactive session raises `project_trust` in a pinned folder and `piTrustMirror.coverInteractive` is true
- **THEN** the handler SHALL decide "trust" for this run

#### Scenario: Cwd differs from the activation cwd defers
- **WHEN** a dashboard-spawned headless session raises `project_trust` with `eventCwd` different from `activationCwd` and dashboard trust does not cover `eventCwd`
- **THEN** the handler SHALL return undecided

#### Scenario: Cwd differs from the activation cwd but dashboard trust covers it
- **WHEN** a dashboard-spawned headless session raises `project_trust` with `eventCwd` different from `activationCwd` and dashboard trust covers `eventCwd`
- **THEN** the handler SHALL decide "trust" for this run

#### Scenario: Non-dashboard-spawned session defers
- **WHEN** a session with `dashboardSpawned === false` raises `project_trust` and `piTrustMirror.coverInteractive` is false
- **THEN** the handler SHALL return undecided

#### Scenario: ctx.cwd read that throws defers
- **WHEN** the event carries no `cwd` and reading it from the event `ctx` throws (stale/replaced session)
- **THEN** the handler SHALL return undecided (no crash)

#### Scenario: Live trust query covers a session-scoped trusted repo
- **WHEN** a dashboard-spawned headless session raises `project_trust` with `eventCwd` different from `activationCwd`, the snapshot does not cover `eventCwd`, and the live trust query answers covered with a folder proof that holds
- **THEN** the handler SHALL decide "trust" for this run

#### Scenario: Live trust query exceeds its budget
- **WHEN** the live trust query has not answered within `piTrustMirror.liveQueryTimeoutMs`
- **THEN** the handler SHALL return undecided no later than that budget plus 100 ms, and log `live-timeout`

### Requirement: Bridge WebSocket survives session replacement

When pi replaces the current session in-process — `session_shutdown(reason)`
immediately followed by `session_start(reason)` with `reason ∈
{"new","fork","resume"}`, same OS process — the bridge SHALL end that sequence
with a **live** dashboard WebSocket on which the new session is registered. The
bridge SHALL NOT require a fresh `pi` process, a browser refresh, or `/reload` to
recover the connection after an in-TUI resume/switch/fork.

This is an **outcome** contract: it constrains the observable end state (socket
live, new session registered, dashboard shows the session active), not the
internal mechanism by which the bridge achieves it.

For a genuine teardown — `reason: "quit"` (process exiting) — the bridge MAY drop
the socket. For `reason: "reload"`, the connection SHALL be live again after the
reload re-init completes.

The always-run `session_shutdown` cleanup — sending `session_unregister`,
stopping the metrics/heartbeat/git-poll timers, resetting the subagent frame
buffer, and cleaning up per-session ask_user attachments — SHALL run on **every**
`session_shutdown` regardless of reason.

#### Scenario: Resume ends with a live, re-registered connection
- **WHEN** an in-TUI resume fires `session_shutdown(reason: "resume")` followed by `session_start(reason: "resume")` in the same process
- **THEN** within a bounded settle window after the sequence (the socket opens asynchronously via `onopen`, so the assertion SHALL poll `connection.isConnected` rather than read it synchronously at handler return) the bridge's dashboard WebSocket SHALL be connected (`connection.isConnected === true`)
- **AND** the resumed session SHALL be registered with the server (a `session_register` for the resumed session SHALL have been delivered on the live socket)
- **AND** no fresh `pi` process, browser refresh, or `/reload` SHALL be required

#### Scenario: New and fork also end connected and registered
- **WHEN** an in-process `session_start(reason: "new")` or `session_start(reason: "fork")` follows its `session_shutdown`
- **THEN** the bridge SHALL end the sequence with a live WebSocket and the new session registered

#### Scenario: Quit tears down
- **WHEN** `session_shutdown` fires with `reason: "quit"`
- **THEN** the bridge MAY close the WebSocket (the process is exiting)

#### Scenario: Reload ends connected
- **WHEN** `session_shutdown(reason: "reload")` fires and the reload re-init completes
- **THEN** the bridge's WebSocket SHALL be live again and the session registered

#### Scenario: Cleanup runs regardless of reason
- **WHEN** `session_shutdown` fires with any `reason`, including a replacement reason
- **THEN** the bridge SHALL send `session_unregister`, stop the metrics/heartbeat/git-poll timers, reset the subagent frame buffer, and clean up the session's ask_user attachments

### Requirement: Reconnect heal reports agent liveness symmetrically

On completing a reconnect handshake, the bridge SHALL report its authoritative agent-liveness truth (`getBridgeState().isAgentStreaming`) to the server in BOTH directions, not only when the agent is mid-turn.

- When the agent IS mid-turn, the bridge SHALL cause the server to hold `streaming` (today's synthetic `agent_start` satisfies this).
- When the agent is NOT mid-turn, the bridge SHALL send one immediate `session_heartbeat` carrying `agentRunning: false`. No new message type is introduced for this purpose. It SHALL NOT send a synthetic `agent_end`, because `agent_end` carries server-side run-boundary side effects (unread stamping, completed-first card reordering, attach-proposal clearing) that a correction must not fire.
- The heal SHALL be sent AFTER the connection has flushed frames buffered during the disconnect. Sending it earlier would let the correction overtake a buffered real `agent_end`, which would then observe a `streaming`→`idle` edge that no longer exists and would fail to stamp unread — a regression against current behaviour.

#### Scenario: Reconnect while mid-turn holds streaming

- **WHEN** the bridge completes a reconnect with `isAgentStreaming === true`
- **THEN** the server's status for the session is `streaming`

#### Scenario: Reconnect while idle clears a stale streaming

- **WHEN** the bridge completes a reconnect with `isAgentStreaming === false` and the server's status for the session is `streaming`
- **THEN** the bridge sends a `session_heartbeat` carrying `agentRunning: false`
- **AND** the server's status for the session becomes `idle`

#### Scenario: Buffered agent_end is processed before the heal

- **GIVEN** a real `agent_end` was buffered while the connection was down
- **WHEN** the connection reopens and the bridge performs the idle heal
- **THEN** the buffered `agent_end` reaches the server before the heal heartbeat
- **AND** the session is stamped unread exactly as it would have been without this change

#### Scenario: Idle reconnect sends no synthetic agent_end

- **WHEN** the bridge completes a reconnect with `isAgentStreaming === false`
- **THEN** no `agent_end` event is forwarded
- **AND** the session's unread state and name are unchanged by the reconnect

### Requirement: Heartbeat carries agent liveness

Each periodic `session_heartbeat` the bridge sends SHALL carry `agentRunning: boolean` reflecting `getBridgeState().isAgentStreaming` at send time. This heals a lost run-boundary event on a socket that never closes, which the reconnect path cannot reach.

The field SHALL be optional in the protocol so a bridge that predates this change still validates against a newer server; a heartbeat without the field SHALL be treated as carrying no liveness truth and SHALL trigger no reconcile.

#### Scenario: Heartbeat heals a stale streaming without a reconnect

- **GIVEN** the server's status for a session is `streaming` and the WebSocket has stayed open
- **WHEN** the bridge sends a heartbeat with `agentRunning: false`
- **THEN** the server's status for the session becomes `idle`

#### Scenario: Heartbeat during a real turn is inert

- **WHEN** the bridge sends a heartbeat with `agentRunning: true` while the server's status is `streaming`
- **THEN** the session's status, `currentTool`, and unread state are unchanged

#### Scenario: Heartbeat without the field changes nothing

- **WHEN** the server receives a heartbeat with no `agentRunning` field
- **THEN** no reconcile is performed and the session's status is unchanged

### Requirement: Slash dispatch helper dispatches in-process without a pi version gate
The `tryDispatchExtensionCommand(pi, text, sessionId, sink, delivery?)` helper in `packages/extension/src/slash-dispatch.ts` SHALL:

1. Return `false` (no feedback emitted) when `isExtensionSlashCommand(text, pi.getCommands())` is false, or when `pi.getCommands()` throws (stale ctx) — the caller proceeds with the existing passthrough.
2. Otherwise emit `command_feedback {status:"started"}`; then call `pi.sendUserMessage(text, { expandPromptTemplates: true, deliverAs: delivery ?? "followUp" })` and emit `{status:"completed"}`, or `{status:"error", message}` if the call throws synchronously.
3. Return `true` whenever it emitted `started`.

The helper SHALL NOT accept a `connection` parameter, SHALL NOT feature-detect `pi.dispatchCommand`, and SHALL NOT emit `dispatch_extension_command`. Both call sites (the bridge extension's `sessionPrompt` callback, `command-handler.ts` slash else-arm) SHALL pass the requested `delivery` when known.

#### Scenario: In-process dispatch
- **GIVEN** `text` is `/ctx-stats`, `ctx-stats` is in `pi.getCommands()` with `source: "extension"`
- **WHEN** `tryDispatchExtensionCommand(pi, text, sessionId, sink, "followUp")` is called
- **THEN** `pi.sendUserMessage("/ctx-stats", { expandPromptTemplates: true, deliverAs: "followUp" })` SHALL be invoked
- **AND** sink SHALL receive `command_feedback {status:"started"}` then `{status:"completed"}`
- **AND** the helper SHALL return `true`

#### Scenario: Steer delivery forwarded
- **WHEN** called with `delivery: "steer"`
- **THEN** `pi.sendUserMessage` SHALL receive `deliverAs: "steer"`

#### Scenario: Synchronous throw
- **GIVEN** `pi.sendUserMessage` throws
- **WHEN** the helper is called with an extension command
- **THEN** sink SHALL receive `started` then `error` with the thrown message, and no `completed`

#### Scenario: Non-extension command unaffected
- **GIVEN** `text` is `/skill:foo` (source: "skill") OR `/totally-unknown` (no match)
- **WHEN** the helper is called
- **THEN** it SHALL return `false` and sink SHALL receive no `command_feedback`

#### Scenario: No version read
- **WHEN** the helper dispatches any extension command
- **THEN** it SHALL NOT read the running pi's version

### Requirement: Dialog prompts carry namespaced plugin metadata

When a tool raises a dashboard dialog (`confirm`, `select`, `input` and the other dialog methods) with an options object containing `pluginMeta`, the bridge SHALL copy `pluginMeta` into the prompt's metadata under the key `plugin`. This applies even when the dialog has no message and no tool-call id. The value SHALL be accepted only if:
- it is a plain object;
- it serializes to JSON without error;
- the serialization is at most 2048 UTF-8 bytes. The bridge SHALL NOT let `pluginMeta` set or override any other metadata key (including `message`, `toolCallId` and `kind`).

When the value is non-serializable or too large, the bridge SHALL drop it, raise the prompt without it, and log a warning.

#### Scenario: Plugin metadata reaches the prompt
- **WHEN** a tool calls `ctx.ui.confirm("Browser needs you", "Sign in", {pluginMeta: {pluginId: "browser", kind: "browser-takeover", instanceId: "inst-1"}})`
- **THEN** the resulting `prompt_request` metadata SHALL contain `plugin: {pluginId: "browser", kind: "browser-takeover", instanceId: "inst-1"}`

#### Scenario: Plugin metadata cannot spoof core keys
- **WHEN** `pluginMeta` contains `kind: "file-access"` or `toolCallId: "x"`
- **THEN** those values SHALL appear only inside `metadata.plugin`, and the top-level `metadata.kind` and `metadata.toolCallId` SHALL be unaffected

#### Scenario: Metadata-only dialog
- **WHEN** a tool calls `ctx.ui.select("Pick", ["a", "b"], {pluginMeta: {pluginId: "p"}})` with no message and no tool-call id
- **THEN** the resulting `prompt_request` metadata SHALL contain `plugin: {pluginId: "p"}`

#### Scenario: Non-plain value is dropped
- **WHEN** `pluginMeta` is a class instance, or contains a `BigInt`
- **THEN** the prompt SHALL be raised without `metadata.plugin`

#### Scenario: Oversized plugin metadata is dropped
- **WHEN** `pluginMeta` serializes to more than 2 KiB
- **THEN** the prompt SHALL be raised without `metadata.plugin`

### Requirement: Dialog prompts carry the inline Other opt-in
The bridge's patched `ctx.ui.select` and `ctx.ui.multiselect` SHALL accept an optional `opts.allowOther` boolean. When it is exactly `true`, the emitted `prompt_request` SHALL carry `metadata.allowOther: true`, including when `allowOther` is the only metadata the call supplies. When it is absent or not `true`, the bridge SHALL omit `metadata.allowOther`, and the prompt SHALL render exactly as before. `allowOther` SHALL be a core metadata key and SHALL NOT be settable through `opts.pluginMeta`. Batch sub-questions SHALL carry their own `allowOther: true` inside `metadata.questions[i]` when opted in. For an opted-in prompt the bridge SHALL return a custom answer to the caller unchanged: `ctx.ui.select` resolves to the custom string, and `ctx.ui.multiselect` resolves to an array that includes it. The TUI presentation SHALL ignore `allowOther`.

#### Scenario: Opt-in reaches the dashboard
- **WHEN** an extension calls `ctx.ui.select("Pick", ["A", "B"], { allowOther: true })` with no message, toolCallId or pluginMeta
- **THEN** the `prompt_request` SHALL carry `metadata.allowOther: true`

#### Scenario: Default emits nothing
- **WHEN** an extension calls `ctx.ui.select("Pick", ["A", "B"])` or passes `{ allowOther: false }`
- **THEN** the `prompt_request` metadata SHALL NOT contain `allowOther`

#### Scenario: pluginMeta cannot set the core key
- **WHEN** an extension passes `{ pluginMeta: { allowOther: true } }`
- **THEN** the value SHALL stay under `metadata.plugin` and SHALL NOT set `metadata.allowOther`

#### Scenario: Custom answer returned verbatim
- **WHEN** the dashboard answers an opted-in `select` prompt with `"something else"`
- **THEN** `ctx.ui.select` SHALL resolve to `"something else"`

### Requirement: Inbound command bounds

The bridge SHALL bound concurrent bash per session (`!`/`!!` and `exec` slash templates) and the combined rate, per bridge process (one allowance shared across reconnects and `/reload`), of every turn-starting inbound command: `send_prompt`, `retry_session`, `git_commit_draft`, flow `run`, `plugin_emit_event`, follow-up promotion, and side-thread operations that call a model or start a turn (`btw_command` ask, summary draft, hand-off confirm). Limits come from `PI_DASHBOARD_BRIDGE_MAX_BASH` and `PI_DASHBOARD_BRIDGE_PROMPT_RATE` (`"<burst>/<refillPerSec>"`), defaulting above normal use. Refusals SHALL emit a `command_feedback` error naming the limit.

#### Scenario: Bash command beyond the concurrency limit is refused

- **GIVEN** a session whose `!` commands in flight equal the configured concurrency limit
- **WHEN** another `!` or `!!` command arrives
- **THEN** the bridge SHALL NOT start it
- **AND** the session SHALL show a `command_feedback` error stating that the concurrency limit was reached

#### Scenario: Exec slash template counts toward the bash bound

- **GIVEN** a session whose bash commands in flight equal the concurrency limit
- **WHEN** an `exec` slash template that runs a bash command is invoked
- **THEN** the bridge SHALL NOT start it
- **AND** the session SHALL show a `command_feedback` error stating that the concurrency limit was reached

#### Scenario: Slot frees when a command finishes

- **GIVEN** a session at its bash concurrency limit with one further command refused
- **WHEN** one running command finishes
- **THEN** a new `!` command SHALL be accepted

#### Scenario: Prompt flood is refused visibly

- **GIVEN** a server sending `send_prompt` messages at a sustained rate far above any interactive rate and above the configured limit
- **WHEN** the bridge process's prompt allowance is exhausted
- **THEN** each further `send_prompt` SHALL be refused with a `command_feedback` error reported to the sender, not discarded without notice
- **AND** prompts within the allowance SHALL still be handled
- **AND** the allowance SHALL replenish over time so that later prompts are accepted again

#### Scenario: Retry and commit draft share the prompt allowance

- **GIVEN** a bridge process whose prompt allowance is exhausted
- **WHEN** a `retry_session` or `git_commit_draft` message arrives on it
- **THEN** the bridge SHALL refuse it with a `command_feedback` error and SHALL NOT start a turn

#### Scenario: Flow run, plugin event and follow-up promotion share the prompt allowance

- **GIVEN** a bridge process whose prompt allowance is exhausted
- **WHEN** a flow `run`, a `plugin_emit_event` or a follow-up promotion message arrives on it
- **THEN** the bridge SHALL refuse it with a `command_feedback` error, SHALL NOT start a turn, and SHALL NOT emit the plugin event
- **AND** a flood of any mix of these commands SHALL consume the same single allowance as `send_prompt`

#### Scenario: Limits are configurable

- **WHEN** an operator sets `PI_DASHBOARD_BRIDGE_MAX_BASH` or `PI_DASHBOARD_BRIDGE_PROMPT_RATE` to a different value
- **THEN** the bridge SHALL enforce the configured limit

#### Scenario: Invalid limit value falls back to the default
- **WHEN** `PI_DASHBOARD_BRIDGE_MAX_BASH` is `abc` or `0` (it must be a positive integer), or `PI_DASHBOARD_BRIDGE_PROMPT_RATE` is `30` or `x/y`
- **THEN** the bridge SHALL enforce the default for that limit and log the fallback once

#### Scenario: Rate format is burst/refill
- **WHEN** `PI_DASHBOARD_BRIDGE_PROMPT_RATE` is `30/10`
- **THEN** the bridge SHALL allow a burst of 30 turn-starting commands and replenish 10 per second

#### Scenario: Reconnect does not refill the allowance
- **GIVEN** a bridge process whose prompt allowance is exhausted
- **WHEN** the connection to the server drops and is re-established
- **THEN** the allowance SHALL remain exhausted until it replenishes with time

#### Scenario: Normal use is not throttled

- **WHEN** a user types prompts interactively, an automation run sends one prompt, or a flow or `/reload` fan-out sends one prompt to each of many sessions
- **THEN** every prompt SHALL be accepted with no refusal, and the default limits SHALL be at least 3× the peak of that workload
- **AND** a user running a few `!` commands in parallel in one session SHALL see none refused

#### Scenario: Side-thread operations share the prompt allowance
- **GIVEN** a bridge process whose prompt allowance is exhausted
- **WHEN** a side-thread question, summary draft or hand-off confirmation arrives on it
- **THEN** the bridge SHALL refuse it with a `command_feedback` error and SHALL NOT call a model or start a turn

### Requirement: Remote URL credentials never leave the bridge

The bridge SHALL strip credentials from a git remote URL before building repository links and before sending the origin to the server, keeping scheme, host, port and path. For `http(s)` it SHALL strip all userinfo; for `ssh://` it SHALL strip the password and keep the user. Scp-style remotes (`git@host:owner/repo`) are unchanged. The origin sent SHALL be the raw remote so stripped, never a normalized form. An unparseable remote with userinfo yields no origin and no links.

#### Scenario: Credentialed HTTPS remote links to the host

- **GIVEN** a repository whose remote is `https://user:pass@github.com/o/r`
- **WHEN** the bridge builds git links
- **THEN** the links SHALL point at `github.com/o/r`
- **AND** no link SHALL contain `user` or `pass`

#### Scenario: Credentials are not sent in a vault sync origin

- **GIVEN** a repository whose remote is `https://user:pass@github.com/o/r`
- **WHEN** the bridge reports the repository origin to the server
- **THEN** the origin sent SHALL be `https://github.com/o/r`, containing no userinfo

#### Scenario: SSH and scp-style remotes without a password are unchanged

- **WHEN** the remote is `git@github.com:o/r.git` or `ssh://git@github.com/o/r`
- **THEN** the origin sent and the links built SHALL be the same as before this requirement

#### Scenario: SSH URL password is stripped, user kept

- **GIVEN** a repository whose remote is `ssh://git:secret@github.com/o/r`
- **WHEN** the bridge builds links or reports the repository origin
- **THEN** the origin sent SHALL be `ssh://git@github.com/o/r`
- **AND** neither the origin nor any link SHALL contain `secret`

#### Scenario: Unparseable remote with userinfo yields nothing
- **WHEN** the remote contains userinfo but cannot be parsed as a URL
- **THEN** the bridge SHALL send no origin and SHALL build no links

#### Scenario: Remote without userinfo is unchanged

- **WHEN** the remote is `https://github.com/o/r`
- **THEN** the links built and the origin sent SHALL be the same as before this requirement

### Requirement: Bridge auto-start resolves a qualifying server Node or refuses and explains

When the bridge's auto-start flow has decided to launch a server (no dashboard answered the
resolved port), it SHALL resolve the server's Node through the shared server-spawn runtime
resolution, inside the existing single-flight auto-start lock, and pass the result as the launch's
Node binary. Resolution SHALL NOT run when a dashboard already answers, so a normal session start
pays nothing for it.

When resolution succeeds, the durable auto-start log (`appendAutoStartLog`) SHALL gain one line
naming the selected Node path, its version and the ladder step that selected it, before spawning.

When resolution is unresolved, the bridge SHALL NOT spawn a server. It SHALL re-probe the
resolved port first; if a dashboard now answers (started concurrently), it SHALL connect and SHALL
NOT notify. Otherwise it SHALL record the refusal in
the durable auto-start log (see `bridge-auto-start-lifecycle`) and call `ui.notify` at most once
per pi session with a warning that names the required Node range, pi's own Node version, the
remediation (install Node 26 via a version manager, or install the desktop app) and the absolute
path to `~/.pi/dashboard/server.log`. A pi session whose bridge cannot auto-start the server SHALL
continue to run normally and SHALL connect when a server later becomes reachable. When the
single-flight lock is unavailable (the existing degraded path proceeds without it), resolution
runs without the lock exactly as the launch does today.

#### Scenario: Notice on pi running Node 22 with no Node 26 anywhere

- **WHEN** pi runs on `v22.19.0` and no candidate passes the server gate
- **AND** no dashboard server answers the port probe
- **THEN** `ui.notify` SHALL be called with a warning containing `Node >=26.0.0 <27`, `v22.19.0`,
  a hint to install Node 26 or the desktop app, and the absolute `server.log` path
- **AND** no server process SHALL be spawned

#### Scenario: Notice shown once per session

- **WHEN** the auto-start path runs repeatedly in one pi session and resolution stays unresolved
- **THEN** `ui.notify` SHALL be called at most once for that session

#### Scenario: pi session keeps working without a server

- **WHEN** auto-start is refused for lack of a qualifying Node
- **THEN** the pi session SHALL remain usable
- **AND** the bridge SHALL connect when a dashboard server later becomes reachable (e.g. started
  from the desktop app)

#### Scenario: Selected runtime is logged and used

- **WHEN** resolution selects `/Users/x/.nvm/versions/node/v26.0.0/bin/node` at the
  version-manager step
- **THEN** the durable auto-start log SHALL gain one line naming that path, `v26.0.0` and the
  version-manager step
- **AND** the server SHALL be spawned with that binary, not with pi's `process.execPath`

#### Scenario: Resolution skipped when a server is reachable

- **WHEN** a pi session starts and the dashboard server already answers the port probe
- **THEN** server-spawn runtime resolution SHALL NOT run

#### Scenario: Server started during resolution suppresses the notice

- **WHEN** resolution returns unresolved
- **AND** a dashboard began answering on the resolved port while resolution ran
- **THEN** the bridge SHALL connect to it
- **AND** SHALL NOT call `ui.notify` with the refusal warning

#### Scenario: Concurrent sessions resolve once

- **WHEN** two pi sessions start at the same time with no server running
- **THEN** resolution and its log line SHALL happen only in the session holding the single-flight
  auto-start lock

### Requirement: Role-ref default model resolves at application time

When `config.defaultModel` is a role ref (`@<role>` or `@<role>:<level>`), the bridge SHALL expand it by emitting the `model:expand-alias` sub-event directly (answered by the alias provider; see `model-ref-aliases`), not through the full `model:resolve` handler, and SHALL keep its own `provider/id` parsing, model-registry lookup and pending-retry logic for the returned literal, at the moment it applies the default model — at `session_start` and on the deferred custom-provider retry path — and SHALL apply the resolved `provider/id` under the same brand-new-session gate as a concrete default. The bridge SHALL NOT read the role map itself and SHALL NOT cache the resolution across sessions, so a preset Load or role edit made before a session starts determines that session's model.

When the ref does not resolve to a `provider/id` (unknown role, no model assigned in the effective role map, an assigned value without `provider/`, or no alias provider answered), the bridge SHALL NOT call `pi.setModel()`, SHALL NOT enter the pending-retry path, SHALL leave pi's own model resolution intact, and SHALL log one line naming the ref. When the ref resolves to a model not yet present in the model registry, the bridge SHALL use the existing pending-retry path; the retry SHALL expand the alias again, so the model applied is the role's resolution at the moment it is applied.

Running and resumed sessions SHALL NOT change model when the role map changes.

#### Scenario: Role default resolves to the active preset's model
- **GIVEN** `config.defaultModel` is `@planning` and role `planning` is assigned `anthropic/claude-sonnet-5-5`
- **WHEN** a brand-new startup session passes the default-model gate
- **THEN** the bridge SHALL call `pi.setModel()` with `anthropic/claude-sonnet-5-5`

#### Scenario: Preset load changes the next new session's model
- **GIVEN** `config.defaultModel` is `@planning`
- **WHEN** the user loads a preset assigning `planning` to `proxy/cc/claude-sonnet-5-5` and then starts a brand-new session
- **THEN** the bridge SHALL call `pi.setModel()` with `proxy/cc/claude-sonnet-5-5`

#### Scenario: Running session keeps its model across a preset load
- **GIVEN** a running session started with `@planning` resolved to `anthropic/claude-sonnet-5-5`
- **WHEN** the user loads a preset assigning `planning` to a different model
- **THEN** the running session's model SHALL remain `anthropic/claude-sonnet-5-5`

#### Scenario: Unassigned role falls back to pi's default
- **GIVEN** `config.defaultModel` is `@validate` and `validate` has no model in the effective role map
- **WHEN** a brand-new startup session passes the default-model gate
- **THEN** the bridge SHALL NOT call `pi.setModel()`
- **AND** the bridge SHALL log one line naming `@validate`
- **AND** the session's model SHALL be pi's own resolution

#### Scenario: Resolved model from a late custom provider applies on retry
- **GIVEN** `config.defaultModel` is `@planning` resolving to `local/ocg/longcat-2.5-preview-free`, whose provider is not ready at startup
- **WHEN** the provider's models become available and the role map is unchanged
- **THEN** the bridge SHALL apply `local/ocg/longcat-2.5-preview-free` through the pending-retry path

#### Scenario: Retry re-expands the alias
- **GIVEN** `config.defaultModel` is `@planning` expanding to `local/ocg/longcat-2.5-preview-free`, which is not yet in the model registry, so the bridge entered the pending-retry path
- **WHEN** a preset load maps `planning` to `local/ocg/other-model` and the retry runs once both models are registered
- **THEN** the retry SHALL emit `model:expand-alias` again and the bridge SHALL apply `local/ocg/other-model`

#### Scenario: Role assigned a value without a provider is unresolved
- **GIVEN** `config.defaultModel` is `@coding` and role `coding` is assigned `claude-haiku-5-5` (no `provider/`)
- **WHEN** a brand-new startup session passes the default-model gate
- **THEN** the bridge SHALL NOT call `pi.setModel()` and SHALL log one line naming `@coding`

#### Scenario: No alias provider leaves pi's model intact
- **GIVEN** `config.defaultModel` is `@planning` and no alias provider is registered (roles plugin disabled)
- **WHEN** a brand-new startup session passes the default-model gate
- **THEN** the bridge SHALL NOT call `pi.setModel()` and SHALL NOT enter the pending-retry path
- **AND** the bridge SHALL log one line naming `@planning`

### Requirement: Bridge ownership is released on session-replacing shutdown
When the bridge instance that owns the process-wide bridge slot receives `session_shutdown` with `reason` `reload`, `new`, `resume` or `fork`, it SHALL release ownership so the fresh `ExtensionAPI` pi loads next initialises the bridge (the ownership mechanism behind "Bridge WebSocket survives session replacement"). A different pi instance loading while the owner has not shut down (a subagent) SHALL still be skipped. `quit`, other and absent reasons SHALL NOT release.

#### Scenario: Resume replacement registers
- **WHEN** the owning instance receives `session_shutdown{reason:"resume"}` and pi then loads a new extension instance (a distinct `ExtensionAPI` object)
- **THEN** the new instance SHALL pass the re-entry guard and send `session_register` for the incoming session

#### Scenario: New and fork replacement register
- **WHEN** the owning instance receives `session_shutdown{reason:"new"}` or `{reason:"fork"}` and pi loads a new instance
- **THEN** the new instance SHALL pass the re-entry guard

#### Scenario: Subagent load is still rejected
- **WHEN** a different pi instance loads while the owner has received no `session_shutdown`
- **THEN** initialisation SHALL be skipped and the parent's bridge SHALL be unchanged

#### Scenario: Quit does not release
- **WHEN** the owner receives `session_shutdown{reason:"quit"}` and a different pi instance loads
- **THEN** the re-entry guard SHALL still reject it

### Requirement: Bridge session shutdown leaves pi time for a clean exit

On a `shutdown` request (the server's `{ type: "shutdown" }` message, or `/quit` / `/exit`) the bridge SHALL call `cachedCtx.shutdown()` first and arm an `unref()`'d `process.exit(0)` fallback after `BRIDGE_SHUTDOWN_FALLBACK_MS` (5000 ms). pi's own clean exit or the server's SIGTERM normally ends the process first, so the bridge does not cut short pi's `dispose()`, which waits for credential writes since pi 1.5.1.

#### Scenario: Idle session exits through pi, not the fallback
- **GIVEN** the session is idle
- **WHEN** the bridge receives `{ type: "shutdown" }`
- **THEN** it SHALL call `cachedCtx.shutdown()` once
- **AND** SHALL NOT call `process.exit` within 4999 ms of the request

#### Scenario: Fallback still ends a session nothing else stopped
- **GIVEN** `cachedCtx.shutdown()` returned and the process is still running
- **WHEN** 5000 ms elapse after the request
- **THEN** the bridge SHALL call `process.exit(0)`

#### Scenario: Fallback is armed even when shutdown is missing or throws
- **GIVEN** `cachedCtx.shutdown` is absent, or throws
- **WHEN** the bridge handles a `shutdown` request
- **THEN** the error SHALL NOT escape the handler
- **AND** the bridge SHALL still call `process.exit(0)` 5000 ms after the request

#### Scenario: /quit takes the same path
- **WHEN** the user sends `/quit` or `/exit` through the dashboard
- **THEN** the bridge SHALL call `cachedCtx.shutdown()` and arm the same 5000 ms fallback

#### Scenario: Fallback timer does not hold the event loop
- **WHEN** the bridge arms the fallback timer
- **THEN** the timer SHALL be `unref()`'d

### Requirement: Reconnect replay and buffered frames do not repeat a row

After replaying the session branch on reconnect, the bridge SHALL discard buffered live frames whose only effect is a user, assistant or custom chat row the replay already carried. It SHALL match by identity (role and message timestamp, or entry id) within the same session, never by text. Rows buffered after a later `session_register` of that session are exempt.

#### Scenario: A turn finishes while disconnected

- **GIVEN** a user prompt and its answer were emitted and persisted while the socket was down, with no `session_register` buffered
- **WHEN** the bridge reconnects, replays and flushes its buffer
- **THEN** each message SHALL reach the server once

### Requirement: Buffered frames that carry more than a replayed row are kept

The bridge SHALL still send every buffered frame the replay does not make redundant, in its original order.

#### Scenario: A message is still streaming at the reconnect

- **GIVEN** buffered frames of an assistant message that is not persisted yet
- **WHEN** the bridge reconnects
- **THEN** those frames SHALL be sent after the replay

#### Scenario: Usage of a turn finished while disconnected

- **WHEN** a buffered tool-result `message_end` or `turn_end` belongs to a replayed message
- **THEN** it SHALL still be sent, because it is the server's only live source of that usage

#### Scenario: The session re-registered while disconnected

- **GIVEN** a buffered `session_register` followed by rows of new messages
- **WHEN** the bridge reconnects
- **THEN** the rows after that register SHALL be sent, because the register may wipe the earlier replay
