# agent-control-rendering Specification

## Purpose
TBD - created by archiving change background-subagent-ux. Update Purpose after archive.

## Requirements

### Requirement: AgentControl results render as background agent rows

The subagents plugin SHALL claim the `tool-renderer` slot for `AgentControl`. It SHALL render the tool call as a header (the action verb with its icon, its scope and the elapsed time) followed by one roster row per agent or result the call concerns, built from the tool's `details`. When the result is not an error, not a `messages` call, and `details` carries no `results`, `agents` or `progress` array, the result text SHALL render as plain preformatted text instead. A background agent SHALL never render as the full Agent card.

#### Scenario: wait returns an asking and a finished agent
- **WHEN** an `AgentControl` `wait` on ids [Audit, DocScribe] completes with Audit asking and DocScribe finished
- **THEN** the result SHALL show exactly two rows
- **AND** Audit's row SHALL show the Asking pill and a question callout with its question and question id
- **AND** DocScribe's row SHALL show the Done pill and its outcome

#### Scenario: Unknown details shape falls back
- **WHEN** an `AgentControl` result's `details` has none of the recognised shapes
- **THEN** the result text SHALL render as plain text

### Requirement: Only the agents the call names are shown

When the call names agents (`ids` or `id`), a `wait` or `list` result SHALL show only those agents; a named id matches a result agent when it equals, or is a prefix of exactly one of, the result agents' `id` or `agentId` values; matches are deduplicated by canonical agent. A `wait` or `list` without ids SHALL cover every agent the result reports. While a `wait` blocks, the renderer SHALL show the agents it waits for with their live activity from session state. Agent ids in the result MAY be the producer's `bg-` ids; they SHALL resolve to rows through the background id the client keeps. While a `wait` blocks, its progress names agents by id only; an id that does not resolve SHALL take its state, type and task from the producer's progress line for that id (`<id>: <status> (<type> — <task>) …`), and an id with no such line, or whose line carries a status word the client does not know, SHALL render as running. A progress row SHALL NOT render as stopped, completed or failed unless its session state or progress line says so; an id the progress line lists as queued SHALL be counted, not shown. Outside a blocking wait, an id that does not resolve SHALL render a row titled with its type when the result gives one, else with the id, in the state the result gives it (its result or outcome word, else its status record), and in the Unknown state when the result gives none; it SHALL NOT default to Stopped.

#### Scenario: Other running agents are not listed
- **GIVEN** agents Audit, DocScribe and Explore are background agents of the session
- **WHEN** `AgentControl wait` names only Audit and DocScribe
- **THEN** no row for Explore SHALL render in that result

#### Scenario: Blocking wait shows a running agent as running
- **GIVEN** background agent `spike` was spawned as `bg-cd0b64` and is running
- **WHEN** `AgentControl wait` on `bg-cd0b64` is still blocking
- **THEN** its row SHALL show `spike` in the running state
- **AND** it SHALL NOT show `stopped`

#### Scenario: Unresolved progress id reads the progress line
- **GIVEN** the client cannot resolve `bg-cd0b64` to a session subagent
- **WHEN** the blocking wait's text has the line `bg-cd0b64: running (spike — Tool spike) turn 4`
- **THEN** the row SHALL be titled `spike`, show task `Tool spike`, and be in the running state

#### Scenario: Ended wait without final details
- **GIVEN** a wait whose call was aborted while blocking, so it keeps only its progress ids
- **WHEN** an id in that progress does not resolve
- **THEN** its row SHALL be titled with the id and show the Unknown pill, not Running and not Stopped

#### Scenario: Wait by unique prefix
- **WHEN** `wait` is called with `ids: ["bg-38"]` and the result lists only `bg-3817a3`
- **THEN** the row for `bg-3817a3` SHALL render

#### Scenario: Wait by agent id
- **WHEN** `wait` is called with `ids: ["c6cbe8a9"]` and the result lists `bg-3817a3` with `agentId` `c6cbe8a9-4623-…`
- **THEN** the row for `bg-3817a3` SHALL render

#### Scenario: Unresolved progress id without a line
- **WHEN** a blocking wait's progress names `bg-zz` and its text has no line for it
- **THEN** the row SHALL render titled `bg-zz` in the running state

### Requirement: Rows are ordered and running rows are capped

In a `wait` or `list` result, rows SHALL be ordered by group: asking, finished in this result, running, older finished. The group comes from the row's state (per the snapshot rule) and whether this result lists the agent as finished. Within a group, rows SHALL keep the order the result lists the agents (spawn order for a wait, list or cancel of all agents; otherwise the order of the call's `ids` or `replies`). A row SHALL move only when its group changes: a state change, or the final result listing the agent as finished. A frame, entry, delta or elapsed-time tick that leaves the state unchanged SHALL NOT move a row. Queued agents (not started yet) SHALL NOT render as rows; the header summary SHALL count them (for example `2 queued`). Asking rows SHALL keep their question callout and finished rows their outcome. Running rows SHALL render on one line each. With more than 5 running agents, the result SHALL show the first 5 and a "N more running" line with Show all, which reveals the rest in place. Asking agents SHALL never be hidden by the cap. With more than 3 agents the header SHALL add a summary of counts per state.

#### Scenario: 12 running agents
- **WHEN** a `wait` without ids returns 1 asking, 1 finished and 12 running agents
- **THEN** the result SHALL show the asking row, the finished row, 5 running rows and "7 more running · Show all"
- **AND** the header SHALL read "1 asking · 1 done · 12 running"

#### Scenario: 22 running agents
- **WHEN** a `wait` without ids returns 1 asking, 1 finished and 22 running agents through the default event store
- **THEN** the store's array cap applies and the card SHALL follow the roster-fallback rule ("Too many agents to list here")

#### Scenario: Queued agents are only counted
- **WHEN** a `wait` without ids returns 2 running and 2 queued agents
- **THEN** the result SHALL show 2 rows
- **AND** the header SHALL include "2 queued"

#### Scenario: Parallel agents streaming do not swap
- **GIVEN** a blocking `wait` lists running agents R1 then R2
- **WHEN** R2 and R1 alternately receive frames milliseconds apart
- **THEN** the rows SHALL stay R1 above R2 on every render

#### Scenario: A state change moves the row, and moves it back
- **GIVEN** running agents R1 then R2 are listed
- **WHEN** R2 starts asking
- **THEN** R2's row SHALL move above R1
- **WHEN** R2 is answered and resumes running with a newer frame than R1
- **THEN** R2's row SHALL return below R1

#### Scenario: Agent finishes during a blocking wait
- **GIVEN** a blocking `wait` lists running agents R1 then R2
- **WHEN** R1's end frame arrives before the wait returns
- **THEN** R1's row SHALL move to the older-finished group, below R2
- **WHEN** the final result lists R1 as finished
- **THEN** R1's row SHALL move to the finished-in-this-result group, above R2

#### Scenario: Running row stays one line
- **WHEN** a running agent with type, task and activity renders under the cap
- **THEN** its row SHALL occupy one line with title, id, pill, then task and activity truncated, and no stats line

### Requirement: Stop all running asks first

When 2 or more listed running agents in a `wait` or `list` result can be stopped (their agent resolves per the open rule), the header SHALL offer "Stop all running". Activating it SHALL first show an inline confirmation naming that count ("Stop N running?") with Stop all and Cancel. Only Stop all SHALL request a stop for each of those agents through the existing per-subagent stop; unresolved running rows SHALL NOT be counted or stopped.

#### Scenario: Cancel stops nothing
- **WHEN** the user activates Stop all running and then Cancel
- **THEN** no stop request SHALL be sent

#### Scenario: Unresolved running rows are not counted
- **GIVEN** a `wait` lists 3 running agents and one of them does not resolve
- **WHEN** the user activates Stop all running
- **THEN** the confirmation SHALL read "Stop 2 running?" and Stop all SHALL send 2 stop requests

### Requirement: Collapsed AgentControl rows name the action

The chat tool summary SHALL describe an `AgentControl` call as `<Verb>[ <target>][ · <qualifier>]`: target is `id`, the `ids` list, "all" for `ids:"all"`, "every live child" for a wait without ids, "<n> replies", or omitted (`list`); an unknown action uses its raw name. Qualifier: "until <until or any>" for wait, "follow-up" or "steer now" for steer. Burst chips and single-member burst headers SHALL use `mdiRobotOutline`. The summary SHALL not depend on the subagents plugin.

#### Scenario: Collapsed wait row
- **WHEN** a collapsed row has args `{action:"wait", ids:["bg-12f7db"], until:"all"}`
- **THEN** its label SHALL read "Wait bg-12f7db · until all"

#### Scenario: Collapsed wait without ids or until
- **WHEN** a collapsed row has args `{action:"wait"}`
- **THEN** its label SHALL read "Wait every live child · until any"

#### Scenario: Batch reply
- **WHEN** a collapsed row has args `{action:"reply", replies:[{…},{…}]}`
- **THEN** its label SHALL read "Reply 2 replies"

### Requirement: Finished rows show the call's own snapshot

A finished agent's row in an `AgentControl` result SHALL take its state, group, outcome and stats from that call's `details` (its `agents` record or mail `entries`) when present. Session state SHALL supply live activity during a blocking wait, Open resolution, and missing fields only when its run equals the snapshot's run.

#### Scenario: Replayed result after a later run
- **GIVEN** a `wait` result whose snapshot shows `bg-3817a3` done in run 1 with outcome "Run 1 done"
- **AND** session state shows the same agent running run 2
- **WHEN** that result renders
- **THEN** its row SHALL show Done and "Run 1 done", not run 2's activity

### Requirement: Subagent rows show the full outcome on demand

A roster row with an outcome SHALL render it through the host `markdownContent` UI primitive under the `client-untrusted-content-sanitization` markdown policy. An outcome over 6 lines or 420 characters SHALL start collapsed as a plain-text preview of its first 6 lines with a "Show full result" toggle (`aria-expanded`). A failed outcome SHALL use an error callout; an outcome carrying the store's `…[N chars hidden]…` marker SHALL show "Cut in transit".

#### Scenario: Long review result expands in place
- **WHEN** a finished agent's outcome is a 40-line markdown review
- **THEN** the row SHALL show the clamped start of the review with "Show full result"
- **WHEN** the user activates "Show full result"
- **THEN** the whole review SHALL render in the row
- **AND** the toggle SHALL read "Show less" with `aria-expanded="true"`

#### Scenario: Short outcome is not clamped
- **WHEN** an outcome is "Review written: 2 blockers, 4 majors, 7 minors with evidence"
- **THEN** it SHALL render in full with no toggle

#### Scenario: Collapsed preview is plain readable text
- **GIVEN** a collapsed outcome whose markdown contains a link after line 6
- **WHEN** the row renders
- **THEN** the preview SHALL be plain text with no link element, readable by assistive technology
- **AND** focus SHALL move from the toggle onward without entering hidden content

#### Scenario: Unsafe markup in an outcome is neutralised
- **WHEN** an outcome contains `<img src=x onerror=alert(1)>` and `[x](javascript:alert(1))`
- **THEN** no element SHALL carry an `onerror` attribute and no link SHALL have a `javascript:` href

### Requirement: Subagent rows open the subagent only when it is loaded

A roster row SHALL enable Open only when exactly one subagent in session state is selected: with an `agentId`, that subagent, provided no other subagent carries the row's `bg-` id; without one, the single subagent carrying the row's `bg-` id as background id, else a state key equal to the id. Otherwise Open SHALL be disabled, titled "Not loaded in this view". A row MAY instead state a disabled reason, even for a selected agent; Open SHALL then be disabled with that reason as its title (a queued composer-dock row: "Waiting for a slot"). Open SHALL navigate in the same tab to the selected agent's path-encoded page.

#### Scenario: Loaded agent opens
- **GIVEN** `bg-3817a3` resolves through its background id to subagent `c6cbe8a9-…`
- **WHEN** its row renders
- **THEN** Open SHALL link to `/session/<sessionId>/subagent/c6cbe8a9-…`

#### Scenario: Agent missing from state
- **GIVEN** a `subagents:run` entry for `bg-f30fa1` with `agentId` `f9944afd-…` that is not in session state
- **WHEN** its card renders
- **THEN** the row SHALL show its type, task, stats and outcome
- **AND** Open SHALL be disabled with the title "Not loaded in this view"

#### Scenario: Missing explicit agent id does not fall back
- **GIVEN** a row with `bg-a1` and `agentId` X, X is not in state, and subagent Y has background id `bg-a1`
- **WHEN** the row renders
- **THEN** Open SHALL be disabled

#### Scenario: Ambiguous background id does not open
- **GIVEN** two subagents in state both carry background id `bg-99`
- **WHEN** a row for `bg-99` without `agentId` renders
- **THEN** Open SHALL be disabled

#### Scenario: Same type never resolves another agent
- **GIVEN** two `general-purpose` subagents in state and a result row titled `general-purpose` for an unresolved `bg-99`
- **WHEN** the row renders
- **THEN** Open SHALL be disabled

#### Scenario: Conflicting aliases do not open
- **GIVEN** a row with `bg-a1` and `agentId` X, and a different subagent Y in state has background id `bg-a1`
- **WHEN** the row renders
- **THEN** Open SHALL be disabled

#### Scenario: Stated disabled reason
- **GIVEN** a queued background subagent Explore that is in session state, in the composer dock
- **WHEN** its roster row renders
- **THEN** Open SHALL be disabled although the agent resolves, titled "Waiting for a slot", with the accessible name "Open subagent Explore: Waiting for a slot"
- **AND** chat-card rows without a stated reason SHALL still read "Not loaded in this view"

### Requirement: AgentControl action results render one row per result

A `steer`, `reply` or `cancel` result SHALL render one row per `details.results` entry, in result order (two entries with the same id and question id are two rows), with a result pill for its result or outcome word (unknown words → Unknown pill). These rows SHALL NOT be filtered by the call's `ids`.

#### Scenario: Batch reply to one agent
- **WHEN** a `reply` result lists `bg-5c21e0` twice, for `q1` answered and `q2` not_pending
- **THEN** two rows SHALL render, with the Answered and Not pending pills

#### Scenario: Repeated reply to the same question
- **WHEN** a `reply` result lists `bg-5c21e0` / `q1` twice, answered then not_pending
- **THEN** two rows SHALL render, with the Answered and Not pending pills

#### Scenario: Steer by prefix
- **WHEN** `steer` is called with `id: "bg-38"` and the result lists `bg-3817a3` started
- **THEN** one row for `bg-3817a3` SHALL render with the Started pill

### Requirement: AgentControl messages render as an entry list

A call with action `messages` SHALL render by precedence: an error result as the error callout; a non-empty `details.entries` array as a monospace entry list with the range and status in the header; an empty array as "No entries" when `total` is 0, else "No entries in this range"; otherwise the plain result text with the note "Entries not available here" and Open per the open rule.

#### Scenario: Page of entries
- **WHEN** a `messages` result has `from: 40`, `total: 212` and 6 entries including one error
- **THEN** the header SHALL read "entries 40–45 of 212" and 6 lines SHALL render, the error line in the error tone

#### Scenario: Empty range
- **WHEN** a `messages` result has `total: 212`, `from: 212` and an empty `entries` array
- **THEN** the card SHALL read "No entries in this range"

#### Scenario: Empty transcript
- **WHEN** a `messages` result has `total: 0` and an empty `entries` array
- **THEN** the card SHALL read "No entries"

#### Scenario: Entries reduced by the store
- **WHEN** a `messages` result's `details` has `agentId` but no `entries` array
- **THEN** the card SHALL show the result text and the note "Entries not available here"

#### Scenario: Failed messages call
- **WHEN** a `messages` call returns an error result without `entries`
- **THEN** only the error callout SHALL render

### Requirement: AgentControl errors and wait outcomes are stated

An error result SHALL render as an error callout with the result text; reason `managed_child` SHALL add the line "Managed by another plugin; use its view." A finished `wait` SHALL add a footer when its details say it timed out, was interrupted, had nothing to wait for, or had its timeout clamped.

#### Scenario: Managed child error
- **WHEN** a `steer` result is an error with reason `managed_child`
- **THEN** the card SHALL show the error callout and the line "Managed by another plugin; use its view."

#### Scenario: Timed-out wait
- **WHEN** a `wait` returns with `timedOut: true` and the agent still running
- **THEN** the card SHALL show the running row and a footer saying nothing arrived within the timeout and nothing was cancelled

### Requirement: A roster the store could not keep falls back with a note

When a `wait` or `list` result's `agents` or `progress`, or an action result's `results`, arrives as a string instead of an array (the store's array cap), the card SHALL render the result text as plain text with the note "Too many agents to list here".

#### Scenario: 25 agents
- **WHEN** a `wait` result's `details.agents` is the string `[array truncated]`
- **THEN** the result text SHALL render with the note "Too many agents to list here"

### Requirement: A blocking wait shows its time budget

While a `wait` blocks and the row's start time is known, the card SHALL show a bar of elapsed seconds over the effective timeout (`timeout_s`, default 300, at most 600) with the text "<elapsed>s of <timeout>s". Without a start time no bar SHALL render. Under reduced motion the bar SHALL NOT animate.

#### Scenario: Default budget
- **GIVEN** a blocking `wait` without `timeout_s` that started 212 seconds ago
- **THEN** the bar SHALL read "212s of 300s"

#### Scenario: No start time
- **WHEN** a blocking `wait` renders without a start time
- **THEN** no budget bar SHALL render
