# context-breakdown-capture Specification

## Purpose
TBD - created by archiving change add-context-breakdown-view. Update Purpose after archive.

## Requirements

### Requirement: Bridge SHALL measure the effective prompt without altering the request

The bridge SHALL observe pi's `context_with_system` event and SHALL return `undefined` from that handler, so the transcript sent to the provider is unchanged. Measurement SHALL be synchronous apart from a non-awaited send. Any error raised while measuring SHALL be caught inside the handler; the request SHALL proceed unchanged and the bridge SHALL log the failure at most once per session, using its own guard rather than the generic handler wrapper.

#### Scenario: Handler leaves the transcript unchanged
- **GIVEN** a bridge with the breakdown handler registered
- **WHEN** a `context_with_system` event fires
- **THEN** the handler returns `undefined`

#### Scenario: Measuring failure does not affect the request
- **GIVEN** a transcript whose system message `sections` getter throws
- **WHEN** the handler runs twice in the same session
- **THEN** the handler returns `undefined` both times and exactly one failure line is logged

### Requirement: Breakdown SHALL be derived from pi's current system message

The bridge SHALL call pi-ai `getCurrentSystemMessage(event.messages)` once per event and read the effective prompt text, sections and tools from its result, so prompt-section patches and tool additions or removals carried by later system messages are included, independent of the provider. When the transcript has no system message, no breakdown SHALL be built.

#### Scenario: Tool added mid-conversation is counted
- **GIVEN** a transcript whose leading system message declares 44 tools and a later system message adds `serve_mock_site`
- **WHEN** the breakdown is built
- **THEN** it lists 45 tools including `serve_mock_site`

#### Scenario: Section patch is applied
- **GIVEN** a later system message replacing the `skills` section with a shorter one
- **WHEN** the breakdown is built
- **THEN** the skills size is that of the replacement section

### Requirement: System blocks SHALL be the prompt's named sections

The breakdown SHALL report one `section` block per current named section except `project_context` and `skills`, labelled by its section name, plus a `content` block for the system message `content` when it is non-empty and an `other` block for the remaining rendered characters (separators). Blocks plus the `project_context` and `skills` section lengths SHALL sum to the rendered prompt length.

#### Scenario: Blocks partition the rendered prompt
- **GIVEN** a system message with empty `content` and the sections `preamble`, `tools`, `rules`, `docs`, `addendum`, `project_context`, `skills`, `cwd` and `dashboard_session`
- **WHEN** the breakdown is built
- **THEN** the blocks are the sections `preamble`, `tools`, `rules`, `docs`, `addendum`, `cwd`, `dashboard_session` and one `other` block, and they sum with project context and skills to the rendered prompt length

### Requirement: System blocks SHALL carry their kind

Each system block SHALL carry its kind — `content`, `section` or `other` — so a section named `other` or `content` is never mistaken for a synthetic block.

#### Scenario: Extension section named other
- **GIVEN** an extension section named `other`
- **WHEN** the breakdown is built
- **THEN** it has one block `other` of kind `section` and one block `other` of kind `other`

### Requirement: Context-file and skill items SHALL come from pi's prompt options

The bridge SHALL take context-file and skill items from the latest `before_agent_start` `event.systemPromptOptions` (its loaded context files and skills) instead of parsing prompt text: one context-file item per loaded file sized by its content length, and one skill item per loaded skill sized by the lengths of its name, description and file path. The project-context and skills category sizes SHALL be the rendered `project_context` and `skills` section lengths.

#### Scenario: Three context files
- **GIVEN** `before_agent_start` prompt options listing `~/.pi/agent/AGENTS.md`, `~/Project/AGENTS.md` and `~/Project/pi-agent-dashboard/AGENTS.md`
- **WHEN** the breakdown is built
- **THEN** the context-file items are those three paths with their content lengths

### Requirement: Breakdown before any prompt options SHALL keep category sizes

Before the bridge has seen any `before_agent_start`, a breakdown SHALL carry empty context-file and skill lists with zero counts while still reporting the category sizes from the prompt sections.

#### Scenario: No prompt options yet
- **GIVEN** a bridge reloaded mid-run that has seen no `before_agent_start`
- **WHEN** a `context_with_system` with `project_context` and `skills` sections fires
- **THEN** the breakdown has empty `contextFiles` and `skills` lists, `counts.contextFiles` and `counts.skills` 0, and non-zero `projectContext` and `skills` sizes

#### Scenario: Quoted tag in a context file is not an item
- **GIVEN** a loaded `AGENTS.md` whose content quotes `<project_instructions path="SECRET">`
- **WHEN** the breakdown is sent
- **THEN** no context-file item has the path `SECRET`

### Requirement: Tool items SHALL size each current tool

The breakdown SHALL return one tool item per tool of the current system message sized by its JSON serialization, and the tools category SHALL be the length of the serialized tool array, or 0 when there are no tools. Each category size SHALL be at least the sum of its items.

#### Scenario: Category covers its items
- **GIVEN** 45 current tools
- **WHEN** the breakdown is built
- **THEN** the tools category is the length of the serialized tool array and is at least the sum of the 45 tool items

#### Scenario: No tools
- **GIVEN** a system message with no tools
- **WHEN** the breakdown is built
- **THEN** the tools category is 0

### Requirement: Breakdown sizes SHALL be measured in characters

Every size in a breakdown SHALL be a JavaScript string length, matching the `ceil(chars / 4)` estimate pi's compaction uses for system text and tool definitions.

#### Scenario: Multi-byte characters
- **GIVEN** a loaded context file whose content is 1,000 characters long and contains `≈` and `→`
- **WHEN** the breakdown is built
- **THEN** its item size is 1,000

### Requirement: Bridge SHALL emit a breakdown only when the baseline changes

The bridge SHALL send a `context_breakdown` message when the baseline hash (rendered prompt plus serialized tool list) differs from the last one sent for the current session, and on the first measured request after `session_start` or `model_select`.

#### Scenario: First request emits
- **GIVEN** a new session
- **WHEN** the first `context_with_system` with a system message is observed
- **THEN** one `context_breakdown` is sent

#### Scenario: Unchanged baseline is silent
- **GIVEN** a breakdown was sent for the current baseline
- **WHEN** another request with the same prompt and tools is observed
- **THEN** no `context_breakdown` is sent

#### Scenario: Model switch re-emits
- **GIVEN** a breakdown was sent
- **WHEN** a `model_select` fires and the next request has the same baseline
- **THEN** a new `context_breakdown` carrying the new model is sent

### Requirement: Bridge SHALL re-send its cached breakdown on connection

On `session_start` the bridge SHALL discard its cached breakdown. Whenever the bridge's connection becomes the registered connection of the current session — after its `session_register` on initial open or reconnect, or after a `/dashboard-connect` move commits — it SHALL re-send its cached breakdown if one exists for that session.

#### Scenario: Reconnect re-sends without a new request
- **GIVEN** an idle session whose bridge sent a breakdown and then lost its server connection
- **WHEN** the bridge connects again
- **THEN** it re-sends that breakdown before any new request

#### Scenario: Session switch does not leak the previous breakdown
- **GIVEN** a bridge that sent a breakdown for session A
- **WHEN** `/new` starts session B and the bridge reconnects before B's first request
- **THEN** no breakdown is sent for B

### Requirement: Breakdown message SHALL carry numbers, names and paths only

A `context_breakdown` message SHALL contain only `type`, `sessionId`, `measuredAt`, `model`, category sizes `chars`, `counts`, and the item lists `tools` (`name`, `kind`, `package?`, `chars`), `contextFiles` (`path`, `chars`), `skills` (`name`, `chars`) and `systemBlocks` (`label`, `chars`). It SHALL NOT contain prompt text, skill or tool descriptions, tool schemas or message content.

#### Scenario: No content leaks
- **GIVEN** a prompt containing the marker `SECRET-PROMPT-TEXT` and a user message containing `SECRET-USER-TEXT`
- **WHEN** the breakdown is sent
- **THEN** the serialized message contains neither marker

### Requirement: Context-file paths SHALL hide the home directory

Context-file paths under the user's home directory SHALL be sent with the home directory replaced by `~` and forward slashes; on Windows the home prefix SHALL match case-insensitively and backslashes SHALL become `/`.

#### Scenario: Home directory shortened
- **GIVEN** a context file `/Users/robson/Project/AGENTS.md` and home `/Users/robson`
- **WHEN** the breakdown is sent
- **THEN** its path is `~/Project/AGENTS.md`

#### Scenario: Windows home directory
- **GIVEN** on Windows a context file `c:\users\robson\Project\AGENTS.md` and home `C:\Users\robson`
- **WHEN** the breakdown is sent
- **THEN** its path is `~/Project/AGENTS.md`

### Requirement: Category sizes SHALL partition the baseline

The message's `chars` SHALL hold `systemPrompt` (rendered prompt minus the `project_context` and `skills` sections), `projectContext`, `skills` and `tools`, summing to the rendered prompt length plus the serialized tool list length. `counts` SHALL hold the unfolded `tools`, `contextFiles` and `skills` totals.

#### Scenario: Categories sum to the baseline
- **GIVEN** a 36,400-character rendered prompt whose `project_context` section has 17,200 and `skills` section 12,000 characters, and a 125,600-character tool list
- **WHEN** the breakdown is built
- **THEN** `chars` is systemPrompt 7,200, projectContext 17,200, skills 12,000 and tools 125,600

### Requirement: Breakdown message SHALL be size-bounded

Strings in a `context_breakdown` SHALL be at most 200 characters. Lists SHALL hold at most 300 `tools`, 300 `skills`, 50 `contextFiles` and 50 `systemBlocks` entries, the rest folded into one entry named `(+N more)` and marked `folded: true` (kind `unknown` in `tools`) carrying their summed size. If the message serialized as UTF-8 still exceeds 64 KiB, the bridge SHALL repeatedly fold the smallest entries of the longest list into its folded entry until it fits; the `other` block is never folded.

#### Scenario: Long skill list is folded
- **GIVEN** a skills section advertising 450 skills
- **WHEN** the breakdown is sent
- **THEN** `skills` holds 300 entries, the last named `(+151 more)`, and `counts.skills` is 450

#### Scenario: Oversized message is folded to fit
- **GIVEN** 300 tools and 300 skills whose names are each 200 CJK characters long
- **WHEN** the breakdown is sent
- **THEN** the message is at most 64 KiB in UTF-8 bytes and the list sizes still sum to their unfolded totals

### Requirement: Tool kind SHALL come from pi tool provenance

Each tool's `kind` SHALL be `builtin` when its `pi.getAllTools()` `sourceInfo.source` is `builtin`, `sdk` when it is `sdk`, `extension` for any other listed tool, and `unknown` when the tool is not listed. `package` SHALL be set only when `sourceInfo.source` is an `npm:` spec, holding the package name without version; local paths and git URLs SHALL NOT be sent.

#### Scenario: Builtin and npm tools
- **GIVEN** `read` with `sourceInfo.source` `builtin` and `kb_search` from `npm:@blackbelt-technology/pi-dashboard-kb-extension@0.12.1`
- **WHEN** the breakdown is sent
- **THEN** `read` has kind `builtin` and `kb_search` has kind `extension` and package `@blackbelt-technology/pi-dashboard-kb-extension`

#### Scenario: Local extension path is not sent
- **GIVEN** a tool whose `sourceInfo.source` is `/Users/robson/dev/my-ext`
- **WHEN** the breakdown is sent
- **THEN** the tool has kind `extension`, no `package`, and the message does not contain `/Users/robson/dev/my-ext`

### Requirement: Server SHALL bind and validate breakdown frames

The server SHALL accept a `context_breakdown` only from a bridge socket that is the current registered connection of a session whose id equals the frame's `sessionId`; it SHALL handle the frame before any auto-claim of unregistered sockets, so the frame never registers or creates a session.

#### Scenario: Frame cannot target another session
- **GIVEN** a bridge socket registered for session A
- **WHEN** it sends a `context_breakdown` whose `sessionId` names session B
- **THEN** the frame is dropped and neither session's breakdown changes

#### Scenario: Unregistered socket cannot claim a session
- **GIVEN** a bridge socket with no registered session
- **WHEN** it sends a `context_breakdown` naming session C
- **THEN** the frame is dropped and no session C is created

#### Scenario: Displaced socket cannot overwrite
- **GIVEN** session A whose registered connection moved to a newer socket
- **WHEN** the older socket sends a `context_breakdown` for A
- **THEN** the frame is dropped

### Requirement: Server SHALL strictly validate breakdown frames

The server SHALL drop a `context_breakdown` frame over 64 KiB in UTF-8 bytes, or one with unknown keys, strings over 200 characters, lists over their caps, or sizes that are not non-negative integers.

#### Scenario: Oversized frame rejected
- **GIVEN** a `context_breakdown` frame of 80 KiB
- **WHEN** the server receives it
- **THEN** the frame is dropped and the previous breakdown is kept

#### Scenario: Unknown key drops the frame
- **GIVEN** a registered bridge socket for session A
- **WHEN** it sends a `context_breakdown` for A with an extra key `promptText`
- **THEN** the frame is dropped and no browser receives it

### Requirement: Server SHALL keep only the latest breakdown in memory

The server SHALL keep the latest valid breakdown per session in a map separate from the session record and remove the entry when the session ends or is removed. It SHALL NOT append the breakdown to the session event history, include it in session snapshots, or persist it.

#### Scenario: Removed session is evicted
- **GIVEN** a session with a stored breakdown
- **WHEN** the session is removed
- **THEN** no breakdown is held for it

#### Scenario: Not in event history or snapshot
- **GIVEN** a session that sent a breakdown
- **WHEN** the session event history is replayed and a `sessions_snapshot` is built
- **THEN** neither contains the breakdown

### Requirement: Server SHALL deliver the latest breakdown to session viewers

The server SHALL relay each stored breakdown to the browsers that receive that session's `stats_update`, as a state frame that is not shed under browser back-pressure, and send the latest one to a browser on every path that attaches it to the session, including sessions with no stored events.

#### Scenario: Late browser receives the latest
- **GIVEN** a session that sent two breakdowns
- **WHEN** a browser attaches to the session
- **THEN** it receives only the second breakdown

#### Scenario: Attach to a session with no events
- **GIVEN** a session that sent a breakdown and has no stored events
- **WHEN** a browser attaches to it
- **THEN** the browser receives the breakdown
