## ADDED Requirements

### Requirement: AgentControl rows render as an action card

The subagents plugin SHALL register a lazy `tool-renderer` claim for `toolName: "AgentControl"` with `expandWhileRunning: true` and `expandWhenComplete`. When tool results are shown, the card SHALL show the action verb with its icon, the call scope (ids or "every live child", `until`, effective timeout, steer mode) and, when `details.counts` is present, a counts strip. An unknown action SHALL render its raw name as the verb and the text result as the body.

#### Scenario: Wait call header
- **WHEN** a completed `AgentControl` row has args `{action:"wait", ids:["bg-12f7db"], until:"all", timeout_s:600}` and `details.counts {running:1, queued:0, idle:1, finishedUnread:0}`
- **THEN** the row SHALL render `data-testid="agent-control-card"` with verb "Wait", scope "bg-12f7db · until all · ≤ 600s" and the counts strip "1 running · 0 queued · 1 idle · 0 unread"

#### Scenario: 0.8.0 status action
- **WHEN** a row has args `{action:"status"}` and a text result
- **THEN** the card SHALL show the verb "status" and the text result, without error

#### Scenario: Plugin disabled
- **WHEN** the subagents plugin is disabled
- **THEN** `AgentControl` rows SHALL render with `GenericToolRenderer`

### Requirement: Collapsed AgentControl rows name the action

The chat tool summary SHALL describe an `AgentControl` call as `<Verb>[ <target>][ · <qualifier>]`: target is `id`, the `ids` list, "all" for `ids:"all"`, "every live child" for a wait without ids, "<n> replies", or omitted (`list`); an unknown action uses its raw name. Qualifier: "until <until or any>" for wait, the steer mode for steer. Burst chips and single-member burst headers SHALL use `mdiRobotOutline`. The summary SHALL not depend on the subagents plugin.

#### Scenario: Collapsed wait row
- **WHEN** a collapsed row has args `{action:"wait", ids:["bg-12f7db"], until:"all"}`
- **THEN** its label SHALL read "Wait bg-12f7db · until all"

#### Scenario: Collapsed wait without ids or until
- **WHEN** a collapsed row has args `{action:"wait"}`
- **THEN** its label SHALL read "Wait every live child · until any"

#### Scenario: Batch reply
- **WHEN** a collapsed row has args `{action:"reply", replies:[{…},{…}]}`
- **THEN** its label SHALL read "Reply 2 replies"

### Requirement: Child status keys are derived from producer fields

The card SHALL derive a status key per agent entry before lookup: an `asking` field → `asking`; `completed` → `done`; `error` → `failed`; `idle` with `error` → `failed`; `idle` with `result` → `done`; in `list`, `idle` with `unread: true` → `done`; otherwise the raw status.

#### Scenario: Derivations
- **WHEN** entries arrive as `{status:"completed"}`, `{status:"error"}`, `{status:"idle", result:"ok"}`, `{status:"idle", error:"429"}` and `{status:"running", asking:"q?"}`
- **THEN** their pills SHALL read "✓ Done", "✖ Failed", "✓ Done", "✖ Failed" and "◆ Asking"

### Requirement: Status pills carry a glyph and a label

Every status and result SHALL render through the runtime's shared status pill view: an `aria-hidden` shape glyph, a capitalised label that is the accessible name, and a tone; never colour alone. The plugin SHALL keep one table for child status keys (`BG_STATUS`) and one for steer / reply / cancel results and wait misses (`BG_RESULT`), glyphs pairwise distinct inside each. An unknown value SHALL render `?` with the raw value, underscores as spaces and not capitalised, in the muted tone.

#### Scenario: Table coverage
- **WHEN** the tables are loaded
- **THEN** `BG_STATUS` SHALL cover running, queued, idle, done, failed, asking, stopped and aborted
- **AND** `BG_RESULT` SHALL cover started, queued, answered, stopped, disposed, already_finished, not_started, not_pending, not_found, not_alive, foreground and ambiguous

#### Scenario: Glyphs are distinct
- **WHEN** the tables are loaded
- **THEN** no two entries in `BG_STATUS` SHALL share a glyph, and no two entries in `BG_RESULT` SHALL share a glyph

#### Scenario: Unknown status from a newer producer
- **WHEN** an agent row has `status:"paused_by_host"`
- **THEN** its pill SHALL read "? paused by host" in the muted tone and the card SHALL render without error

### Requirement: Agent-teams keeps its look on the shared pill view

The runtime SHALL export the pill states, a glyph-and-tone entry type and the pill component through `public.ts`; the label SHALL be a component prop. The agent-teams plugin SHALL keep its tables and `textKey` entries in `status-map.ts` and render them through the shared component with unchanged markup (tone, glyph, label, test ids).

#### Scenario: Member pill unchanged
- **WHEN** the Team view renders a `busy` member before and after the move
- **THEN** the pill's rendered markup SHALL be identical

### Requirement: Wait rows show the roster with figures when present

For `wait`, the card SHALL list each `details.agents` entry that has an `agentId`: subagent type, bg id, status pill, description, and when present run, turns, tokens, duration and (while running) activity, plus an Open link to `/session/<sessionId>/subagent/<agentId>` built only from the encoded `agentId`.

#### Scenario: Running child figures
- **WHEN** a wait entry is `{id:"bg-3817a3", agentId:"c6cb…", status:"running", run:1, turns:84, activity:"running bash", tokens:"347.7k"}`
- **THEN** the row SHALL show "run 1 · turn 84 · 347.7k tokens", the activity "running bash" and the pill "● Running"

### Requirement: List rows show age and unread

For `list`, the card SHALL list each `details.agents` entry with subagent type, bg id, status pill, description, run, age, tokens when present and an unread marker when `unread` is true, plus the Open link. It SHALL say "No background subagents in this session." for an empty list.

#### Scenario: Unread finished child
- **WHEN** a list entry is `{id:"bg-12f7db", status:"idle", run:1, ageMs:1860000, tokens:"139.4k", unread:true}`
- **THEN** the row SHALL show "run 1 · 139.4k tokens · 31m 0s old", an unread marker and the pill "✓ Done"

#### Scenario: Empty list
- **WHEN** a completed `list` has `details.agents: []`
- **THEN** the card SHALL say "No background subagents in this session."

### Requirement: Wait misses render once

A wait `agents` entry without `agentId` SHALL render as a miss line (`<id> · <result pill>` from `BG_RESULT`), merged with the `details.misses` entry for the same id, so each missing id appears once; the stub's status SHALL win.

#### Scenario: Unknown id in an explicit wait
- **WHEN** a wait has `agents:[{id:"bg-77aa01", status:"not_alive"}]` and `misses:[{id:"bg-77aa01", status:"not_alive"}]`
- **THEN** the card SHALL show one line "bg-77aa01" with the pill "⊘ Not alive" and no roster row for it

#### Scenario: Stub and miss disagree
- **WHEN** the stub says `not_alive` and `misses` says `not_found` for the same id
- **THEN** the card SHALL show one line with the pill "⊘ Not alive"

### Requirement: Outcomes and questions attach to their agent

A finished child's result SHALL render under its agent as sanitised markdown from `agents[].result` (else the outcome entry's `text`, which the producer caps at 500 characters), clamped at whichever of 6 lines or 420 characters comes first, with a "Show full result" toggle; `failed` outcomes or `agents[].error` SHALL use the error tone. A question SHALL render under its agent as a callout with its `question_id`.

#### Scenario: Outcome attaches to its agent
- **WHEN** `details.entries` holds `{id:"bg-12f7db", kind:"outcome", outcome:"done", text:<500 chars>}` and `details.agents` holds `bg-12f7db` idle with `result:<900 chars>`
- **THEN** the `bg-12f7db` row SHALL show the pill "✓ Done", the 900-character result clamped, and a "Show full result" button that expands it

#### Scenario: Already-read result in an explicit wait
- **WHEN** a wait for `ids:["bg-12f7db"]` returns no entries and `agents:[{id:"bg-12f7db", agentId:"265…", status:"idle", result:"Done: wrote notes"}]`
- **THEN** the row SHALL show "✓ Done" and the result markdown

#### Scenario: Question callout
- **WHEN** an entry has `kind:"question", question_id:"q1"` for `bg-5c21e0`
- **THEN** that row SHALL show "Asks the parent · q1" with the question text and the pill "◆ Asking"

### Requirement: Steer, reply and cancel show per-id results

`steer` and `reply` SHALL show one block per target: recipient id, `question_id` when present, the `result` pill and the sent text (steer `message`, reply `answer` or `replies[].answer`) clamped to 6 lines. `cancel` SHALL list each id with its `outcome` pill and the counts strip, or "Nothing to cancel." when `results` is empty.

#### Scenario: Steer follow-up started
- **WHEN** args are `{action:"steer", id:"bg-3817a3", mode:"followUp", message:<text>}` and `details.results [{id:"bg-3817a3", result:"started"}]`
- **THEN** the card SHALL show scope "bg-3817a3 · follow-up", "to bg-3817a3", the pill "● Started" and the message

#### Scenario: Cancel all with mixed outcomes
- **WHEN** `details.results` holds outcomes `stopped`, `disposed` and `not_found`
- **THEN** the card SHALL list three rows with pills "■ Stopped", "⊖ Disposed" and "✖ Not found"

### Requirement: Running wait shows its budget and degrades without a roster

A running `wait` card SHALL show the waited ids, the counts strip when present and, when the row's `startedAt` is known, an elapsed-of-timeout bar with "Ns of Ms", using the effective timeout `min(timeout_s > 0 ? timeout_s : 300, 600)` seconds. With `details.agents` on a progress frame it SHALL render the live roster; with only `progress` and `counts` it SHALL list the waited ids. The bar SHALL not animate under reduced motion.

#### Scenario: Producer without agents on progress frames
- **WHEN** a running wait without `timeout_s` receives `details {progress:["bg-3817a3"], counts:{running:1,…}}` 212 s after `startedAt`
- **THEN** the card SHALL show "bg-3817a3", the counts strip and the bar "212s of 300s", and SHALL NOT show an empty roster

#### Scenario: Requested timeout above the cap
- **WHEN** a running wait has `timeout_s: 900`
- **THEN** the bar SHALL read against 600s

#### Scenario: Producer with agents on progress frames
- **WHEN** the frame also carries `agents:[{id:"bg-3817a3", agentId:"c6cb…", status:"running", turns:49, activity:"thinking", tokens:"238.2k"}]`
- **THEN** the card SHALL show that roster row with "turn 49", "238.2k tokens" and the activity "thinking"

#### Scenario: Running wait before its first progress frame
- **WHEN** a running wait with `ids:["bg-3817a3"]` has no details yet
- **THEN** the card SHALL show "bg-3817a3" and the bar, with no counts strip and no text fallback

### Requirement: Wait end states are stated in a footer

A completed `wait` SHALL add a footer line for each flag present: `timedOut` ("No news within Ns · nothing was cancelled", N = effective timeout), `interrupted` ("Wait interrupted · nothing was cancelled"), `nothingToWait` when `until` is not `none` ("Nothing to wait for: nothing queued, running, asking or unread") and `clampedTimeoutS` ("timeout_s clamped to Ns").

#### Scenario: Timed-out wait
- **WHEN** a wait completes with `details.timedOut: true` and args `timeout_s: 600`
- **THEN** the footer SHALL read "No news within 600s · nothing was cancelled"

#### Scenario: Snapshot wait
- **WHEN** a wait with `until:"none"` completes with `nothingToWait: true`
- **THEN** no "Nothing to wait for" footer SHALL render

### Requirement: Messages pages render as a debug list with reduced forms

A `messages` card SHALL show "entries <from>–<next_from−1> of <total>", the bg id and status, and one line per entry. `total` 0 SHALL show "No entries"; empty `entries` with `total` above 0 SHALL show "No entries in this range". When `entries` is not an array, the card SHALL show "Entries not available here", the text result when present, and an Open link when `details.agentId` is a string.

#### Scenario: Truncated entries
- **WHEN** a `messages` row has `details {agentId:"c6cb…", total:212, entries:"[array truncated]"}` and a text result
- **THEN** the card SHALL show the notice, an Open link to `/session/<sessionId>/subagent/c6cb…` and the text result in a monospace block

#### Scenario: Page past the end
- **WHEN** a `messages` row has `total: 30`, `from: 40` and `entries: []`
- **THEN** the card SHALL show "No entries in this range" and no range line

#### Scenario: Empty page
- **WHEN** a `messages` row has `total: 0` and `entries: []`
- **THEN** the card SHALL show "No entries" and no range line

### Requirement: Reduced details fall back to the text result

When `details` is missing, or a field the active layout needs is not the expected type (for example `"[array truncated]"` or `"[truncated: deep]"`), the card SHALL keep its header and render the producer's text result in a monospace block instead of that layout. Running waits, the `messages` forms and the stale-progress form are exceptions. It SHALL never throw.

#### Scenario: Truncated roster
- **WHEN** a `list` result has `details.agents: "[array truncated]"`
- **THEN** the card SHALL render the header and the text result, with no roster and no error

### Requirement: Error results name the cause

An `isError` row SHALL render the header with an error border and the producer text in an error callout. When `details.reason` is `"managed_child"`, the callout SHALL add "Managed by <owner>; use its view." with `details.owner` as plain text ("another plugin" when absent) and SHALL NOT offer any control.

#### Scenario: Wait already in progress
- **WHEN** a wait returns `isError` with `details.error:"wait_in_progress"` and text "Another AgentControl wait is already in progress in this session."
- **THEN** the card SHALL show that text in the error callout

#### Scenario: Managed child refusal
- **WHEN** a steer returns `isError` with `details {reason:"managed_child", owner:"agent-teams"}`
- **THEN** the callout SHALL show the producer text and "Managed by agent-teams; use its view."

### Requirement: Completed rows with results start expanded

The plugin's `expandWhenComplete` predicate SHALL return true when `details.entries` contains an `outcome` or `question` entry, or `details.agents` contains an entry with `asking`, `result` or `error`; it SHALL return false when `details.healedBy` is set, for the stale-progress form, and for missing or malformed details. It SHALL be a sync, side-effect-free export of the client entry.

#### Scenario: Wait with an outcome
- **WHEN** a completed wait's details hold one `outcome` entry
- **THEN** the predicate SHALL return true and the row SHALL be expanded inside its opened burst

#### Scenario: Live wait that times out collapses
- **GIVEN** a wait row expanded while running and never toggled by the user
- **WHEN** it completes with `timedOut: true`, no entries and no asking agent
- **THEN** the row SHALL collapse

### Requirement: Healed rows show result not received

When `details.healedBy` is `turn_settled` or `session_ended`, the card SHALL render its header and "Result not received" and SHALL NOT build a roster, outcome or footer from the row's last progress frame. A non-running row whose details are a progress frame (`progress` array, no `entries`) SHALL render the header only (stale-progress form). The claim SHALL NOT declare `resultPending`.

#### Scenario: Turn settled during a wait
- **WHEN** a running wait row is healed with `healedBy:"turn_settled", resultMissing:true` and details from its last progress frame
- **THEN** the card SHALL show "Result not received" and no roster

#### Scenario: Superseded row keeps its progress frame
- **WHEN** a completed row carries `healedBy:"superseded"` and details `{progress:["bg-3817a3"], counts:{…}, agents:[{status:"running",…}]}`
- **THEN** the card SHALL render the header only, the shell's superseded badge SHALL be the only heal marker, and the predicate SHALL return false

### Requirement: Card strings are localised

Visible card strings SHALL use the subagents plugin's `useT` keys with the English text as the code fallback and `hu` and `zh-CN` entries in `src/i18n.ts` at key parity; producer text, ids and markdown SHALL be shown as sent.

#### Scenario: Hungarian locale
- **WHEN** the dashboard locale is `hu`
- **THEN** the verb, footer and pill labels SHALL render from the `hu` entries
