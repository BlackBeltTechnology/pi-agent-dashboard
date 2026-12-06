# Spec Delta

## MODIFIED Requirements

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
