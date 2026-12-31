## Purpose

Command routing logic for the bridge extension's send_prompt handler — bang commands, compact, slash commands, and regular text.

## Requirements

### Requirement: Bang command detection and execution
The command handler SHALL detect `!` and `!!` prefixes in `send_prompt` text and execute them as shell commands via `pi.exec()` instead of sending to the LLM.

- `!!<command>` (double-bang): Execute silently — run the command and forward output to the dashboard only, do NOT send to the LLM.
- `!<command>` (single-bang): Execute and send — run the command and send the command + output as a user message to the LLM.

The command text SHALL be trimmed after removing the prefix. Empty commands after trimming SHALL be ignored and passed through as regular messages.

#### Scenario: Double-bang silent execution
- **WHEN** `send_prompt` text is `!!ls -la`
- **THEN** the handler SHALL execute `ls -la` via `pi.exec()`, forward output as a `bash_output` event with `excludeFromContext: true`, and NOT call `sendUserMessage()`

#### Scenario: Single-bang execution with LLM
- **WHEN** `send_prompt` text is `!git status`
- **THEN** the handler SHALL execute `git status` via `pi.exec()`, forward output as a `bash_output` event with `excludeFromContext: false`, AND send the command + output as a user message to the LLM

#### Scenario: Empty command after prefix
- **WHEN** `send_prompt` text is `!` or `!!` with no command after trimming
- **THEN** the handler SHALL fall through to `sendUserMessage()` with the original text

### Requirement: Bash execution timeout
Shell commands executed via bang prefixes SHALL have a 30-second timeout. If the timeout expires, the partial output collected so far SHALL be forwarded as a `bash_output` event with an indication of timeout.

#### Scenario: Command times out
- **WHEN** a bang command runs for more than 30 seconds
- **THEN** the handler SHALL kill the process, forward collected output as a `bash_output` event, and include a timeout indicator in the output

### Requirement: Compact command routing
The command handler SHALL detect `/compact` in `send_prompt` text and route it to `ctx.compact()` instead of sending to the LLM.

- `/compact` with no arguments: call `compact()` with no options
- `/compact <instructions>`: call `compact({ customInstructions: instructions })`

The handler SHALL send a `command_feedback` event with status `started` when compaction begins, and exactly one terminal event when pi reports the outcome through `onComplete` / `onError`: `completed`, or `error` with pi's message. When compaction is not available in the session, the terminal event SHALL be `error`.

#### Scenario: Compact refused by pi
- **WHEN** `/compact` is sent and pi reports `Already compacted`
- **THEN** the handler SHALL send `command_feedback` with `status: "error"` and `message: "Already compacted"`

#### Scenario: Compact without instructions
- **WHEN** `send_prompt` text is `/compact`
- **THEN** the handler SHALL call `ctx.compact()` and send a `command_feedback` event with `command: "/compact"` and `status: "started"`

#### Scenario: Compact with custom instructions
- **WHEN** `send_prompt` text is `/compact summarize only the code changes`
- **THEN** the handler SHALL call `ctx.compact({ customInstructions: "summarize only the code changes" })` and send a `command_feedback` event

### Requirement: Command routing order
The command handler SHALL process `send_prompt` text in this exact order:

1. Check for `!!` prefix → silent bash execution
2. Check for `!` prefix → bash execution with LLM send
3. Check for `/compact` → compact routing
4. Check for `/quit` or `/exit` → shutdown
5. Check for `/reload` → extension reload
6. Check for `/new` → spawn new session in same cwd
7. Check for `/model provider/id` → model switch via `setModel` callback
8. (Removed.) The bridge SHALL NOT look up flow names itself. A typed `/<flow-name> [task]` is a command pi-flows registered for that flow and is handled by step 9; the step number is kept so cross-references stay valid.
8b. Check for `/btw` or `/btw:<sub>` (first token of the raw text, single- or multi-line, exactly `btw` or `btw:` followed by a subcommand name; evaluated before the multi-line passthrough rule) → side-thread controller (`btw-side-thread` capability). The text SHALL NOT reach the LLM, the steer buffer, the follow-up queue or any pi-registered command of the same name; `btw` and every command name starting `btw:` (including names registered by third-party extensions) SHALL be filtered from the dashboard command list and from extension-slash detection.
9. Check for `/` prefix matching a known **extension command** (`source: "extension"` in `pi.getCommands()`, excluding `DASHBOARD_NATIVE_COMMANDS` and `__`-prefixed names; evaluated inside `tryDispatchExtensionCommand`, which returns `false` if `getCommands()` throws) → dispatch in-process via `pi.sendUserMessage(text, { expandPromptTemplates: true, deliverAs })`
10. Check for `/` prefix → fall through to template expansion + `pi.sendUserMessage()` (handles skills, prompt templates, unrecognized slashes)
11. Default (no `/` prefix) → `pi.sendUserMessage(text, { deliverAs })`, with `deliverAs` defaulting to `"followUp"` (existing passthrough behavior; pi ignores `deliverAs` when idle and queues the message when a run is already starting or streaming)

**Team-confined sessions** (the process carries `PI_EXT_TEAM_TOOLS`): before step 1 the handler SHALL apply the shared `parseSkillCommand` rule. A `/skill:<name>` (single or multi-line) SHALL be expanded only when `<name>` is in the session's effective skill set (`PI_EXT_TEAM_SKILLS`), from that skill's own `SKILL.md`. Otherwise it SHALL be refused with `command_feedback` and `prompt_received { fresh: false }`, and never queued. For all other text, only step 3 (`/compact`) and step 11 (passthrough, sent with prompt-template expansion disabled and without disk or registry expansion) SHALL apply. Steps 1–2 and 4–10 SHALL NOT run in a team-confined session, whatever the input's line structure. A `/btw` or `/btw:<sub>` input SHALL be refused there with `command_feedback` (side thread unavailable) and never sent.

Note: pi-flows management commands (`/flows`, `/flows:new`, `/flows:edit`, `/flows:delete`) are registered by the pi-flows extension via `pi.registerCommand` and are therefore handled by step 9 (`/roles` is in `DASHBOARD_NATIVE_COMMANDS` and handled by the bridge). The flows panel actions (run, delete and set-edit-mode, plus abort, auto and dismiss-summary) travel as `plugin_action` messages with `pluginId: "flows"` to the flows plugin server, which relays them through `ctx.emitEventToSession` (see change: update-flows-plugin). That path is independent of typed-text command routing and is not covered by this requirement.

#### Scenario: Routing precedence — bang beats slash
- **WHEN** `send_prompt` text is `!!echo /ctx-stats`
- **THEN** the handler SHALL execute `echo /ctx-stats` as a silent bash command
- **AND** SHALL NOT invoke any slash routing branch

#### Scenario: Routing precedence — user-defined flow run beats extension dispatch
- **WHEN** `send_prompt` text is `/deploy-prod fix it` AND `deploy-prod` is a flow pi-flows registered as an extension command
- **THEN** step 9 SHALL dispatch it in-process, and pi-flows' command handler SHALL start `deploy-prod` with task `fix it`
- **AND** the bridge SHALL NOT query pi-flows for its flow list to decide this

#### Scenario: Typed flow command while the agent is streaming
- **WHEN** `send_prompt` text is `/deploy-prod fix it` while the session's agent is streaming a turn AND `deploy-prod` is a pi-flows-registered command
- **THEN** it SHALL be handled as any extension command at step 9 with the same `deliverAs` semantics
- **AND** the bridge SHALL NOT start the flow by any other path

#### Scenario: Routing precedence — typed `/flows:new` rides extension dispatch
- **WHEN** `send_prompt` text is `/flows:new` AND `pi.getCommands()` contains `{ name: "flows:new", source: "extension" }` (registered by pi-flows)
- **THEN** step 9 SHALL fire: `pi.sendUserMessage("/flows:new", { expandPromptTemplates: true, deliverAs: "followUp" })`
- **AND** step 10 SHALL NOT execute for this text

#### Scenario: Extension dispatch beats fall-through
- **WHEN** `send_prompt` text is `/ctx-stats` AND `ctx-stats` is an extension command AND no earlier step matches
- **THEN** step 9 fires (in-process dispatch)
- **AND** step 10's fall-through to template expansion SHALL NOT execute

#### Scenario: Team session skips extension dispatch and exec templates
- **WHEN** a team-confined session receives `/ctx-stats` (a registered extension command), `/x` and `/x\nargs` where `x` is an `executable: bash` template in the cwd, and `!id`
- **THEN** no command is dispatched, no bash runs, no text is sent with `expandPromptTemplates: true`, and each input is either dropped with `prompt_received { fresh: false }` or (multi-line) sent unexpanded

#### Scenario: /btw is routed to the side thread, not to a third-party command
- **WHEN** `send_prompt` text is `/btw why hold steers?` AND a third-party extension registered a `btw` command
- **THEN** step 8b SHALL hand the text to the side-thread controller
- **AND** step 9 SHALL NOT dispatch it to the third-party command and no text SHALL be sent to the main agent

#### Scenario: /btw while streaming is neither steered nor queued
- **WHEN** the main agent is streaming AND `send_prompt` text is `/btw why?` with delivery `steer`
- **THEN** step 8b SHALL handle it and the steer buffer and follow-up queue SHALL stay unchanged

#### Scenario: Raw hand-off command is not queued as text
- **WHEN** the main agent is streaming AND a REST `send_prompt` text is `/btw:summarize`
- **THEN** the raw text `/btw:summarize` SHALL NOT be steered or queued
- **AND** only the generated hand-off message MAY be queued, as a side-thread hand-off

#### Scenario: /btwx is not a side-thread command
- **WHEN** `send_prompt` text is `/btwx hello`
- **THEN** step 8b SHALL NOT match and later steps SHALL handle the text

### Requirement: Model command routing
The command handler SHALL detect `/model provider/id` in `send_prompt` text and route it through the `setModel` callback instead of sending to the LLM. The `/model` command is a TUI-only command in pi and does not work via `session.prompt()` or `sendUserMessage()`.

- `/model provider/id` (with a `/` in the argument): call `setModel(provider, modelId)` and send a `command_feedback` event
- `/model` (bare, no argument) or `/model name` (no `/` in argument): fall through to generic slash command routing (opens TUI model selector)

#### Scenario: Model switch with provider/id
- **WHEN** `send_prompt` text is `/model anthropic/claude-haiku-4-5`
- **THEN** the handler SHALL call `setModel("anthropic", "claude-haiku-4-5")` and send a `command_feedback` event with `command: "/model anthropic/claude-haiku-4-5"` and `status: "completed"`
- **AND** SHALL NOT call `sendUserMessage()`

#### Scenario: Bare /model falls through
- **WHEN** `send_prompt` text is `/model` or `/model something` (no `/` in argument)
- **THEN** the handler SHALL fall through to generic slash command routing

### Requirement: Extension slash command detection
The command handler SHALL provide a pure helper `isExtensionSlashCommand(text, commandList)` that returns true iff:
- `text` starts with `/` AND has no embedded newline
- The token between the leading `/` and the first space (or end of string) — call it `cmdName` — appears in `commandList` with `source === "extension"`
- `cmdName` is NOT in `DASHBOARD_NATIVE_COMMANDS` (the same set used by `filterHiddenCommands` in `bridge-context.ts`)
- `cmdName` does NOT start with `__` (bridge-native hidden commands such as `__dashboard_reload`)
- `cmdName` is NOT `btw` and does NOT start with `btw:` (side-thread commands are dashboard-native, whoever registers them)

This helper SHALL be exported and used by `tryDispatchExtensionCommand` in `slash-dispatch.ts` (called from the bridge's `sessionPrompt` callback and `command-handler.ts`'s slash else-arm) to gate step 9 of the routing order.

The helper SHALL NOT mutate `commandList` and SHALL NOT call any pi APIs. It is a pure string + array predicate suitable for unit testing without a stub pi.

#### Scenario: Detects bare extension command
- **WHEN** called with `("/ctx-stats", [{ name: "ctx-stats", source: "extension" }])`
- **THEN** SHALL return `true`

#### Scenario: Detects extension command with arguments
- **WHEN** called with `("/ctx-stats verbose=1", [{ name: "ctx-stats", source: "extension" }])`
- **THEN** SHALL return `true`

#### Scenario: Rejects skill command
- **WHEN** called with `("/skill:foo", [{ name: "skill:foo", source: "skill" }])`
- **THEN** SHALL return `false` (source is `skill`, not `extension`)

#### Scenario: Rejects prompt template
- **WHEN** called with `("/review", [{ name: "review", source: "prompt" }])`
- **THEN** SHALL return `false`

#### Scenario: Rejects bridge-native dashboard command
- **WHEN** called with `("/__dashboard_reload", [{ name: "__dashboard_reload", source: "extension" }])`
- **THEN** SHALL return `false` (excluded by the `__` prefix rule)

#### Scenario: Rejects dashboard-native command name
- **WHEN** called with `("/roles", [{ name: "roles", source: "extension" }])`
- **THEN** SHALL return `false` (excluded by `DASHBOARD_NATIVE_COMMANDS`)

#### Scenario: Rejects unknown slash
- **WHEN** called with `("/totally-unknown", [])`
- **THEN** SHALL return `false`

#### Scenario: Rejects multi-line input
- **WHEN** called with `("/ctx-stats\nuser context", [{ name: "ctx-stats", source: "extension" }])`
- **THEN** SHALL return `false` (multi-line slashes are passthrough by `parseSendPrompt`)

#### Scenario: Rejects non-slash input
- **WHEN** called with `("hello world", [{ name: "ctx-stats", source: "extension" }])`
- **THEN** SHALL return `false`

#### Scenario: Rejects third-party btw subcommand
- **WHEN** called with `("/btw:tangent idea", [{ name: "btw:tangent", source: "extension" }])`
- **THEN** SHALL return `false` (excluded by the `btw:` prefix rule)

### Requirement: Global prompt template resolution

`resolveTemplate` in `packages/extension/src/prompt-expander.ts` SHALL resolve registered prompt templates in addition to skills when falling back to `pi.getCommands()` (Step 3). For each candidate name variant (original-form-first), the resolver SHALL match an entry whose `name` equals the candidate AND whose `source` is EITHER `"skill"` OR `"prompt"`, using the entry's path field, and SHALL return the first match found.

The resolver SHALL NOT add directory scanning for prompt templates — `pi.getCommands()` already returns every prompt template (global, project, package) with its absolute path.

Skill resolution and original-form-first precedence SHALL remain unchanged.

#### Scenario: Global prompt template resolved via pi.getCommands()
- **WHEN** `pi.getCommands()` returns `{ name: "session-summary", source: "prompt", path: <abs path to on-disk template> }` AND the dashboard sends `/session-summary`
- **THEN** `resolveTemplate` SHALL return the template's path with `source: "prompt"`
- **AND** `expandPromptTemplateFromDisk` SHALL expand it and call `pi.sendUserMessage(<expanded>, { deliverAs })`
- **AND** SHALL NOT pass the raw `/session-summary` text to the LLM

#### Scenario: Skill resolution unaffected
- **WHEN** `pi.getCommands()` returns `{ name: "opsx:archive", source: "skill", path: <abs> }` AND the dashboard sends `/opsx:archive`
- **THEN** `resolveTemplate` SHALL return the skill's path with `source: "skill"` (unchanged behavior)

#### Scenario: Unrecognized slash still falls through
- **WHEN** `pi.getCommands()` contains no entry named `totally-unknown` of source `skill` or `prompt`
- **THEN** `resolveTemplate` SHALL return `null` and the handler SHALL fall through to `pi.sendUserMessage`

### Requirement: Extension slash command dispatch via sendUserMessage without a pi version gate

When `isExtensionSlashCommand(text, pi.getCommands())` is true, the bridge
SHALL dispatch the command in-process by calling
`pi.sendUserMessage(text, { expandPromptTemplates: true, deliverAs })`, where
`deliverAs` is the requested delivery (`"steer"` | `"followUp"`, default
`"followUp"`). This SHALL apply to every session kind — headless RPC, tmux,
terminal, user-launched — with no session-kind probe and no pi-version probe.

Feedback contract (exactly one `started` and exactly one terminal event per
invocation):
- `command_feedback {command, status:"started"}` before the call;
- `command_feedback {status:"completed"}` immediately after the call returns —
  meaning pi accepted the text for dispatch (fire-and-forget; pi runs
  `prompt()` asynchronously and swallows its own rejections);
- `command_feedback {status:"error", message}` if the call throws synchronously
  (pi's `assertActive` on a stale extension context).

Handler outcome is NOT observable by the bridge and SHALL NOT be claimed.

The bridge SHALL NOT read the running pi's version to decide dispatch: the
`1.0.0` floor guarantees `expandPromptTemplates` support, so the former old-pi
gate and its "requires pi 0.84.2+" error are withdrawn.

The bridge SHALL NOT feature-detect `pi.dispatchCommand` and SHALL NOT emit
`dispatch_extension_command`.

#### Scenario: Extension command in a headless RPC session
- **WHEN** `send_prompt` text is `/ctx-stats` in a dashboard-spawned headless session
- **THEN** the bridge SHALL emit `command_feedback {status:"started"}`
- **AND** SHALL call `pi.sendUserMessage("/ctx-stats", { expandPromptTemplates: true, deliverAs: "followUp" })`
- **AND** SHALL emit `command_feedback {status:"completed"}`
- **AND** SHALL NOT send `dispatch_extension_command` to the server

#### Scenario: Extension command in a tmux / terminal session
- **WHEN** `send_prompt` text is `/ctx-stats` in a user-launched or tmux session
- **THEN** the bridge SHALL dispatch exactly as in the headless scenario

#### Scenario: Extension command while the agent is streaming, steer delivery
- **WHEN** `send_prompt` text is `/curator` with `delivery: "steer"` and the agent is streaming
- **THEN** the bridge SHALL pass `deliverAs: "steer"`
- **AND** pi SHALL run the extension command immediately regardless of `deliverAs`

#### Scenario: Stale extension context throws synchronously
- **WHEN** `pi.sendUserMessage` throws synchronously
- **THEN** the bridge SHALL emit `command_feedback {status:"error", message: <thrown message>}`
- **AND** SHALL NOT emit `completed`

#### Scenario: No version read on dispatch
- **WHEN** any extension slash command is dispatched
- **THEN** the bridge SHALL NOT read a pi `package.json` to decide whether to call `pi.sendUserMessage`
- **AND** SHALL NOT emit an error mentioning a minimum pi version

#### Scenario: Exactly one terminal event
- **WHEN** any single dispatch invocation fires
- **THEN** the recorded `command_feedback` events for that command text SHALL contain EXACTLY ONE `started` and EXACTLY ONE terminal event (`completed` xor `error`)

### Requirement: Single-bang output is delivered as a follow-up when the session is busy

When a single-bang command (`!<command>`) sends the command and its output to the LLM, the bridge SHALL call `pi.sendUserMessage(message, { deliverAs: "followUp" })`. On an idle session pi ignores `deliverAs` and starts a turn. On a busy session (a run starting or streaming, pi ≥ 1.2.0) pi queues the message into the running run, instead of rejecting a send without `deliverAs` and dropping the output. While pi is compacting it rejects every prompt, `deliverAs` or not; the output is then not delivered to the LLM and stays visible in its `bash_output` card. Double-bang (`!!`) and exec templates with `excludeFromContext: true` SHALL still not call `sendUserMessage`.

#### Scenario: Idle single-bang send carries deliverAs followUp
- **WHEN** `send_prompt` text is `!git status` on an idle session
- **THEN** the handler SHALL call `pi.sendUserMessage` with the command and output, and options `{ deliverAs: "followUp" }`

#### Scenario: Busy single-bang send is not dropped
- **GIVEN** the session's agent is streaming
- **WHEN** `send_prompt` text is `!ls`
- **THEN** the handler SHALL call `pi.sendUserMessage` with `{ deliverAs: "followUp" }`
- **AND** SHALL NOT call it without options

#### Scenario: Double-bang still never sends
- **WHEN** `send_prompt` text is `!!ls`
- **THEN** the handler SHALL NOT call `pi.sendUserMessage`
