# chat-view Specification

## Purpose
Defines how the dashboard's chat panel renders the live and replayed event stream for a session: optimistic user cards, bash output, command feedback, collapsed-failed retries, and pairing of running tool calls with interactive prompts.

## Requirements

### Requirement: Optimistic pending card in chat
The chat view SHALL render an optimistic user message card at the bottom of the message list when `state.pendingPrompt` is set. The card SHALL use the same styling as a regular user message card but include an animated spinning icon to indicate processing.

#### Scenario: Pending card rendered
- **WHEN** `state.pendingPrompt` is defined
- **THEN** the chat view SHALL render a user-styled card at the bottom with the prompt text and a spinning loader icon

#### Scenario: Pending card removed on server event
- **WHEN** `state.pendingPrompt` becomes undefined (server confirmed or cancelled)
- **THEN** the optimistic card SHALL no longer be rendered

#### Scenario: Auto-scroll to pending card when following
- **WHEN** a pending card appears AND the user is at or near the bottom (within 50px)
- **THEN** the chat view SHALL auto-scroll to show the pending card

#### Scenario: No auto-scroll to pending card when scroll-locked
- **WHEN** a pending card appears AND the user has scrolled up (more than 50px from bottom)
- **THEN** the chat view SHALL NOT auto-scroll

### Requirement: Bash output event rendering
The chat view SHALL render `bash_output` events as styled cards in the message stream. Each card SHALL display:
- The command in monospace font
- The output in a pre-formatted scrollable block (max-height with overflow scroll)
- Exit code indicator: green for 0, red for non-zero
- A "silent" badge (e.g., "!!") when `excludeFromContext` is `true`, indicating output was not sent to the LLM

#### Scenario: Successful command rendered
- **WHEN** a `bash_output` event with `exitCode: 0` and `excludeFromContext: false` is in the event stream
- **THEN** the chat view SHALL render a card with the command, output, and green exit indicator

#### Scenario: Failed command rendered
- **WHEN** a `bash_output` event with `exitCode: 1` is in the event stream
- **THEN** the chat view SHALL render a card with a red exit code indicator

#### Scenario: Silent command badge
- **WHEN** a `bash_output` event with `excludeFromContext: true` is in the event stream
- **THEN** the card SHALL show a "!!" or "silent" badge to distinguish it from LLM-sent commands

### Requirement: Command feedback event rendering
The chat view SHALL render `command_feedback` events as inline status cards:
- `started`: Subtle info card with command name (e.g., "⏳ /compact in progress")
- `completed`: Success card
- `error`: Error card with the error message

#### Scenario: Started feedback rendered
- **WHEN** a `command_feedback` event with `status: "started"` is in the event stream
- **THEN** the chat view SHALL render an info-style card

#### Scenario: Error feedback rendered
- **WHEN** a `command_feedback` event with `status: "error"` is in the event stream
- **THEN** the chat view SHALL render an error-style card with the message

### Requirement: Failed-then-retried tool calls collapse into a pill
The chat view SHALL collapse a `toolResult` message with `toolStatus: "error"` into a one-line badge when the very next non-skip message is a `toolResult` of the same `toolName` whose `toolStatus` is NOT `"error"` (i.e. `"complete"` or `"running"`). The badge SHALL display the tool name and the text "failed — retried" with a small alert icon. Clicking the badge SHALL expand it to the full original error card (a standard `ToolCallStep` with `status: "error"` showing the validation error and `Received arguments:` JSON); clicking again SHALL collapse it back to the badge. Skip roles for the look-ahead are `assistant`, `thinking`, `turnSeparator`, `rawEvent`, and `commandFeedback`. The look-ahead aborts on `user`, a different-tool `toolResult`, or a chained same-tool `error` — those error cards continue to render in full.

#### Scenario: Empty-args ask_user followed by valid retry
- **WHEN** the message stream contains a `toolResult` for `ask_user` with `toolStatus: "error"` (validation message complaining about missing `method` / `title`) followed (after intervening `thinking` / `assistant` messages) by another `toolResult` for `ask_user` with `toolStatus: "complete"`
- **THEN** the chat view SHALL render the first `toolResult` as a single-line "ask_user failed — retried" pill instead of the full red validation card

#### Scenario: Standalone error stays expanded
- **WHEN** a `toolResult` has `toolStatus: "error"` AND no subsequent same-tool `toolResult` exists in the message stream
- **THEN** the chat view SHALL render it as the full standard `ToolCallStep` error card (no collapse)

#### Scenario: Chained errors stay expanded
- **WHEN** two consecutive same-tool `toolResult` messages both have `toolStatus: "error"`
- **THEN** the chat view SHALL render BOTH as full error cards (the first is not considered "retried" because the next attempt also failed)

#### Scenario: Different-tool boundary
- **WHEN** an error `toolResult` for tool A is followed by a complete `toolResult` for tool B
- **THEN** the chat view SHALL render the tool-A error as a full card (no collapse)

#### Scenario: User-message boundary
- **WHEN** an error `toolResult` is followed by a `user` message before any retry
- **THEN** the chat view SHALL render the error as a full card (no collapse) — a user reply ends the auto-retry window

#### Scenario: Expand and recollapse the pill
- **WHEN** the user clicks an expanded "failed — retried" pill
- **THEN** the chat view SHALL render the full original error `ToolCallStep` plus a "Hide failed attempt" toggle

- **WHEN** the user clicks the "Hide failed attempt" toggle
- **THEN** the chat view SHALL collapse the error back to the one-line pill

### Requirement: toolResult hidden during paired pending interactiveUi
The chat view SHALL hide (return `null` from the message renderer) any `toolResult` message whose very next non-skip message is an `interactiveUi` message with `args.status === "pending"`, regardless of the `toolResult`'s own `toolStatus`. Skip roles are the same as for the retry-pill helper (`assistant`, `thinking`, `turnSeparator`, `rawEvent`, `commandFeedback`).

The `toolStatus` is intentionally ignored because, after a server restart, the `toolResult` of a legitimately-pending `ask_user` can arrive terminal (a cold transcript replay or an older bridge synthesizes an orphan `tool_execution_end`) or `"running"` (a live bridge replay leaves the in-flight call open), while the prompt replayed from the in-memory pending-prompt cache is still `"pending"`. Both must collapse to a single Confirm card. Once the user answers, the `interactiveUi` flips to `"resolved"` / `"cancelled"` / `"dismissed"`, the helper stops hiding, and the chat shows the full tool card in history.

#### Scenario: Pending ask_user (live) shows only the interactive card
- **WHEN** an `ask_user` tool is mid-execution, a `toolResult` exists with `toolStatus: "running"`, and the next non-skip message is an `interactiveUi` with `status: "pending"`
- **THEN** the chat view SHALL render only the `InteractiveUiCard` (with Allow/Deny/Cancel buttons) and SHALL hide the running `toolResult`

#### Scenario: Pending ask_user (post-restart replay) shows only the interactive card
- **WHEN** the dashboard server has restarted while an `ask_user` was unanswered, the replayed `toolResult.toolStatus` is `"complete"`, `"error"`, or `"running"` (depending on whether the replay synthesized an orphan end), AND the next non-skip message is an `interactiveUi` with `status: "pending"` (replayed from the in-memory pending-prompt cache)
- **THEN** the chat view SHALL hide that `toolResult` and render only the `InteractiveUiCard`, so the user sees exactly one Confirm card per unanswered prompt

#### Scenario: Errored toolResult paired with pending interactiveUi is hidden
- **WHEN** a `toolResult` with `toolStatus: "error"` is followed (across skip roles) by an `interactiveUi` with `status: "pending"`
- **THEN** the chat view SHALL hide the errored `toolResult` (the pending UI takes precedence)

#### Scenario: Resolved tool history shows the full tool card
- **WHEN** the user has answered the `ask_user` prompt, the `interactiveUi.args.status` is `"resolved"`, and the corresponding `toolResult.toolStatus` is `"complete"`
- **THEN** the chat view SHALL render the full `ToolCallStep` (showing the question + `User responded:` result), and the `InteractiveUiCard` SHALL render its compact one-line resolved-state pill (e.g. `mdi-shield-alert ▸ Allowed`)

#### Scenario: Cancelled tool history shows the full tool card
- **WHEN** the `interactiveUi.args.status` is `"cancelled"` and the corresponding `toolResult.toolStatus` is `"complete"`
- **THEN** the chat view SHALL render the full `ToolCallStep` (no hide)

#### Scenario: Skip-roles do not break pairing
- **WHEN** a `toolResult` is followed by `thinking` and `assistant` messages and THEN a pending `interactiveUi`
- **THEN** the chat view SHALL still hide the `toolResult`

#### Scenario: Different intervening tool breaks pairing
- **WHEN** a `toolResult` for tool A is followed by a `toolResult` for tool B BEFORE any `interactiveUi`
- **THEN** the chat view SHALL render the tool-A card normally (no hide); the tool-B card may itself be hidden if it is followed by a pending `interactiveUi`

#### Scenario: Standalone tool with no interactive UI
- **WHEN** a `toolResult` has no subsequent `interactiveUi`
- **THEN** the chat view SHALL render the card normally regardless of `toolStatus`

### Requirement: Polling-loop tool calls collapse across transparent intermediate rows
The `groupConsecutiveToolCalls` helper SHALL collapse 3 or more consecutive `toolResult` messages that share the same `toolName` AND have `argsSimilar` arguments (deep-equal JSON) into a single `ToolCallGroup` pill, even when the messages are separated by *transparent* intermediate rows: `assistant`, `thinking`, `turnSeparator`, `rawEvent`, and `commandFeedback`. "Hard" rows — `user`, a different-tool `toolResult`, `interactiveUi`, `bashOutput` — SHALL still terminate the run. Non-empty `assistant` prose between two identical calls is transparent (narration of a repeated action) and SHALL NOT prevent the collapse; the temporal burst pass never sees the run un-collapsed because the semantic pass runs FIRST over the full stream.

This is required because the event reducer inserts a `turnSeparator` after every tool-only assistant turn (no prose, just a tool call), so a polling loop that issues the same bash command N times produces a sequence `toolResult, turnSeparator, toolResult, turnSeparator, …` in which no two `toolResult`s are immediately adjacent. Without skipping transparents the grouper would never fire and N identical cards would render.

The `ToolCallGroup` SHALL carry, in addition to its `toolResult`-only `messages` array (which drives the `×N` count and summary), a `rendered` array holding the FULL walked slice `[start, lastToolEnd)` in original order — the tool results plus the absorbed transparent rows. The collapsed group's expanded view SHALL render `rendered`: each `toolResult` as a `ToolCallStep`, each `thinking` or non-empty `assistant` prose row as a lightweight inline text block, and empty/separator/`rawEvent`/`commandFeedback` rows skipped. The absorbed narration SHALL NOT render standalone at the top level and SHALL NOT appear in the collapsed (one-line) header. When fewer than 3 matching `toolResult`s accumulate, the helper SHALL emit every walked row verbatim — including the intermediate transparents — so layout for sub-threshold runs is identical to the pre-grouping output. A `toolStatus: "running"` `toolResult` SHALL never be absorbed into a collapsed group (it is always rendered as a live card). Trailing prose after the final grouped call SHALL NOT be absorbed (it belongs to the next row) so a turn's final reply renders at the top level.

#### Scenario: Polling loop with turnSeparators collapses
- **WHEN** the LLM issues 40 identical `bash` `toolResult` rows interleaved with `turnSeparator` rows (e.g. `curl -s http://localhost:8000/ | grep -oE 'src=...'` repeatedly waiting for a server restart)
- **THEN** the chat view SHALL render exactly one `×40` `CollapsedToolGroup` pill, expandable to reveal all 40 individual `ToolCallStep` rows

#### Scenario: Identical calls separated by thinking blocks collapse
- **WHEN** 3 identical `bash` `toolResult` rows are separated by `thinking` rows
- **THEN** the chat view SHALL render exactly one `×3` `CollapsedToolGroup`

#### Scenario: Identical calls separated by narration prose collapse
- **WHEN** 3 or more identical `bash` `toolResult` rows are separated by non-empty `assistant` prose (the agent narrates each polling attempt)
- **THEN** the chat view SHALL render exactly one `×N` `CollapsedToolGroup` (NOT N standalone rows), and expanding it SHALL show the absorbed prose interleaved with the tool calls in original order

#### Scenario: Mixed transparent rows do not break the run
- **WHEN** identical `toolResult` rows are interleaved with a mix of `assistant`, `thinking`, and `turnSeparator` rows (no "hard" rows between them)
- **THEN** the chat view SHALL collapse them into a single group

#### Scenario: User message terminates the run
- **WHEN** 3 identical `bash` rows are followed by a `user` message and then 3 more identical `bash` rows
- **THEN** the chat view SHALL render two separate `×3` groups with the `user` message between them

#### Scenario: Different tool terminates the run
- **WHEN** the sequence is `bash, turnSeparator, bash, read, bash, bash` (only 2 bashes before the `read`, then 2 more after)
- **THEN** the chat view SHALL render no group (each side has fewer than 3 matching calls); every `toolResult` and intermediate transparent SHALL render verbatim

#### Scenario: Sub-threshold run renders verbatim with intermediates
- **WHEN** only 2 identical `bash` rows are separated by a `turnSeparator`
- **THEN** the chat view SHALL render 3 rows in order — `toolResult`, `turnSeparator`, `toolResult` — with no group pill (matches pre-grouping behavior exactly)

#### Scenario: Trailing running tool not absorbed
- **WHEN** 3 identical `complete` `bash` rows are followed (across transparents) by a 4th identical `bash` row whose `toolStatus` is `"running"`
- **THEN** the first 3 SHALL collapse into a `×3` group and the running 4th SHALL render as a separate live card

### Requirement: ask_user resolved icon uses help-circle in sky-blue
The `ToolCallStep` header SHALL render a sky-blue `mdi-help-circle-outline` (`?`) icon instead of the standard green `mdi-check` icon when both of the following are true: the `toolName` is `"ask_user"` AND the `status` is `"complete"`. This visually distinguishes resolved user-interaction prompts from ordinary tool executions in the chat history. The override SHALL NOT apply when `status === "running"` (which continues to show the yellow `mdi-loading` spinner) or when `status === "error"` (which continues to show the red `mdi-alert-circle` icon), so existing in-flight and failure semantics are preserved.

#### Scenario: Resolved ask_user shows sky-blue help icon
- **WHEN** a `toolResult` with `toolName: "ask_user"` and `toolStatus: "complete"` is rendered by `ToolCallStep`
- **THEN** the header icon SHALL be `mdi-help-circle-outline` and the wrapper class SHALL include `text-sky-400`

#### Scenario: Running ask_user keeps yellow spinner
- **WHEN** a `toolResult` with `toolName: "ask_user"` and `toolStatus: "running"` is rendered (and is not hidden by the paired-pending-interactiveUi rule)
- **THEN** the header icon SHALL be `mdi-loading` (spinning) and the wrapper class SHALL include `text-yellow-400`

#### Scenario: Errored ask_user keeps red alert
- **WHEN** a `toolResult` with `toolName: "ask_user"` and `toolStatus: "error"` is rendered (either as a full card or expanded from a `RetriedErrorBadge`)
- **THEN** the header icon SHALL be `mdi-alert-circle` and the wrapper class SHALL include `text-red-400`

#### Scenario: Other tools unaffected
- **WHEN** a `toolResult` with `toolName !== "ask_user"` and `toolStatus: "complete"` is rendered
- **THEN** the header icon SHALL be `mdi-check` and the wrapper class SHALL include `text-green-400` (unchanged from the pre-existing behavior)

<!-- Appended by render-skill-invocations-collapsibly. -->

### Requirement: User message rendering routes skill invocations to SkillInvocationCard

The chat view SHALL render user messages whose `ChatMessage.skill` is populated using the `SkillInvocationCard` component. Plain user messages (those with `skill === undefined`) SHALL continue to render via the existing `MessageBubble` component. The container layout (right-justified flex, `mt-4 mb-4`, `bubbleMax` width constraint) SHALL be preserved across both branches.

This requirement supersedes the previous behavior in which all user messages rendered identically through `MessageBubble`.

#### Scenario: Skill user message renders as collapsed card
- **WHEN** the chat view encounters a user `ChatMessage` with `skill` populated
- **THEN** the rendered DOM SHALL contain a `<SkillInvocationCard>` element with the card's collapsed-by-default header showing `/skill:${name}${args ? " " + args : ""}` and a wrench icon

#### Scenario: Plain user message still renders as MessageBubble
- **WHEN** the chat view encounters a user `ChatMessage` with `skill === undefined`
- **THEN** the rendered DOM SHALL contain a `<MessageBubble>` element with the existing blue-bordered styling

#### Scenario: Mixed conversation renders both card types side-by-side
- **WHEN** the conversation includes one skill user message followed by one plain user message
- **THEN** the chat view SHALL render one `<SkillInvocationCard>` and one `<MessageBubble>` in chronological order

### Requirement: ToolCallStep collapsed summary preserves full argument strings

The chat view's collapsed tool-call row (`ToolCallStep` and the equivalent row inside `CollapsedToolGroup`) SHALL pass the full argument-derived summary string to its rendered `<span>` without applying any JavaScript-level `String.prototype.slice` to truncate it. Overflow handling SHALL be delegated entirely to CSS (`truncate` / `text-overflow: ellipsis`), so the visible length adapts to the available width and a proper ellipsis indicates that more text exists.

The row's clickable container element (the `<button>` that toggles the expanded panel) SHALL carry a `title` attribute whose value equals the full summary string, so that desktop user agents expose the un-truncated text as a native hover tooltip.

This requirement applies uniformly to every entry of the `toolSummaries` map, including but not limited to: `bash` (`command`), `Agent` (`description`), `ask_user` (`title`), `get_subagent_result` (`agent_id`), `steer_subagent` (`agent_id`). The `read` / `edit` / `write` / `grep` / `find` / `ls` entries already pass their argument strings through unsliced and SHALL continue to do so; they SHALL also gain the same `title=` affordance.

#### Scenario: Long bash command in collapsed row preserves full text in DOM
- **WHEN** a `bash` tool call has `args.command` of length > 60 characters (e.g. `test -e openspec/changes/archive/2026-05-28-bump-pi-compat-to-0-75/proposal.md`)
- **THEN** the rendered summary `<span>` text content SHALL be the complete command (prefixed by `$ `), not the first 60 characters
- **AND** the surrounding row element SHALL carry the CSS class `truncate` so overflow ellipsizes against the available width
- **AND** the row's `<button>` SHALL carry a `title` attribute equal to the full summary string

#### Scenario: Desktop hover exposes full summary
- **WHEN** a user hovers a collapsed tool-call row on a desktop browser
- **THEN** the browser SHALL display the full summary string as the native tooltip from the row's `title=` attribute, regardless of how much of the text the CSS ellipsis hid

#### Scenario: CollapsedToolGroup row applies the same rule
- **WHEN** consecutive same-tool calls collapse into a `CollapsedToolGroup` and the group's first-args summary exceeds 50 characters
- **THEN** the visible row SHALL contain the full summary in its DOM text and SHALL carry a `title=` attribute with the same full text
- **AND** the previous hard `slice(0, 50)` behavior SHALL NOT be applied

#### Scenario: Short summaries are unaffected
- **WHEN** a tool call's summary fits within the row's rendered width (no overflow)
- **THEN** the row SHALL render identically to the pre-change behavior (the `title=` attribute is present but the tooltip is harmless / redundant)

### Requirement: Bash tool expanded renderer shows the full command

The chat view's expanded `BashToolRenderer` panel SHALL display the entire `args.command` string without applying CSS truncation. The command `<span>` SHALL use wrapping classes (`whitespace-pre-wrap break-all` or equivalent) so commands longer than the panel width break across multiple lines instead of being clipped with an ellipsis. The `$` prefix and any optional timeout pill SHALL remain on the first wrapped line; subsequent lines SHALL contain only the continuation of the command text.

#### Scenario: Long command wraps in expanded view
- **WHEN** a user clicks the chevron on a collapsed `bash` tool-call row whose `args.command` is longer than the panel width
- **THEN** the expanded panel SHALL render the full command across as many wrapped lines as needed
- **AND** the rendered `<span>` SHALL NOT carry the CSS class `truncate`
- **AND** the full command string SHALL be present in the DOM text content

#### Scenario: Short command is unchanged
- **WHEN** the command fits on a single line within the panel width
- **THEN** the expanded panel SHALL render the command on a single line, visually identical to the pre-change behavior

### Requirement: Consecutive tool-call bursts collapse into a progress-aware group

The chat view SHALL collapse a maximal run of consecutive tool-like items into a single **group** whenever the run contains 1 or more members. Composition is **semantic-INNER-first, burst-OUTER-second**: the identical-call collapse (`groupConsecutiveToolCalls`) runs FIRST over the ENTIRE message stream, producing a mixed list of `ChatMessage` and `ToolCallGroup` items; the group pass then walks that list. A **tool-like** item is a `toolResult` row OR a `×N` `ToolCallGroup` (which counts as ONE member). The run walks across TRANSPARENT rows (`thinking`, `turnSeparator`, `rawEvent`, `commandFeedback`, and **empty** `assistant` rows with no text) without breaking; a HARD row (`user`, **non-empty** `assistant` prose, `interactiveUi`, `bashOutput`, `inlineTerminal`, or any other role) terminates the run.

Grouping is **turn-scoped**: the group window SHALL extend BACKWARD across LEADING transparent rows that precede the first tool-like member (up to but not including the previous HARD row or start of stream) AND FORWARD across TRAILING transparent rows that follow the last tool-like member (up to but not including the next HARD row or end of stream). All such transparent rows — most importantly `thinking` — are ABSORBED into the group slice. This makes a turn's *opening plan* reasoning (before the first tool) AND its *concluding* reasoning (after the last tool) part of the group rather than standalone rows above or below it. Leading/trailing transparents are absorbed but SHALL NOT count toward member counting; a group still forms on ≥ 1 tool-like member.

A group with a SINGLE tool-like member is valid and SHALL render in the same frame as a multi-member group. Because the semantic pass runs first, identical calls separated by narration prose fold into a nested `×N` BEFORE group formation; the group pass sees that group as a single member. EXCEPTION: a single-member group whose one member is itself a `×N` `ToolCallGroup` SHALL stay a bare `×N` group (rendered un-reframed) WHEN its absorbed leading/trailing transparents are all STRUCTURAL (`rawEvent`/`turnSeparator`/`commandFeedback`/empty `assistant`); those transparents render standalone around it. Such a lone `×N` SHALL be reframed into a group ONLY when it absorbed a non-empty `thinking` row (so its reasoning folds inside); a single `toolResult` member always reframes. Non-empty `assistant` prose remains a HARD boundary, so a turn's substantive reply between distinct investigation steps stays visible at the top level and splits groups. Group formation SHALL NOT replace or alter the identical-call collapse helper's boundary logic.

#### Scenario: Single tool call forms a group
- **GIVEN** one `toolResult` row bounded by HARD rows on both sides
- **WHEN** the chat renders
- **THEN** a group SHALL form over that one member and render in the unified group frame (NOT a bare top-level row)

#### Scenario: Leading reasoning before the first tool is folded into the group
- **GIVEN** a `user` row, then a `thinking` row, then 3 heterogeneous `toolResult` rows, then a non-empty `assistant` reply
- **WHEN** the chat renders
- **THEN** the group SHALL absorb the leading `thinking` row as its first body item, and NO standalone `thinking` row SHALL render between the `user` row and the group

#### Scenario: Heterogeneous multi-member group collapses
- **GIVEN** 8 consecutive `toolResult` rows of mixed tools (`grep`, `Read`, `git`) with differing args, none running
- **WHEN** the chat renders
- **THEN** a single group SHALL render in place of the 8 rows, and no individual member row SHALL appear at the top level

#### Scenario: Trailing reasoning after the last tool is absorbed into the group
- **GIVEN** 3 heterogeneous `toolResult` rows followed by two `thinking` rows and then a `user` row
- **WHEN** the chat renders
- **THEN** the group SHALL absorb both trailing `thinking` rows into its body, and NO standalone `thinking` row SHALL render between the group and the `user` row

#### Scenario: Group split by a turn-final reply
- **GIVEN** 4 heterogeneous `toolResult` rows, then a non-empty `assistant` reply, then 4 more heterogeneous `toolResult` rows
- **WHEN** the chat renders
- **THEN** two separate groups SHALL form, split at the reply row, and the reply SHALL render between them at the top level

#### Scenario: Identical calls across prose nest as a ×N inside a group
- **GIVEN** a `grep`, a `Read`, then a run of 24 identical `curl` calls each separated by narration prose
- **WHEN** the chat renders
- **THEN** the 24 `curl` calls SHALL fold into one nested `×24` line (prose absorbed), and expanding the `×24` SHALL show the absorbed narration

### Requirement: Running bursts group live, auto-expanded, with an honest count

While a group contains a member whose `toolStatus` is `running`, the group SHALL form INCLUDING that running member (overriding the identical-call rule that never groups running tools) and SHALL render in the EXPANDED state so the live tool stays visible, UNLESS the group has more than 8 visible members (then it SHALL render COLLAPSED with its live header and stop control; see the size bound below). The header SHALL show an animated indeterminate spinner, the title `Working`, a `"N done"` count of COMPLETED visible members only, and the summary of the currently-running member. The header SHALL render an **indeterminate** shimmer/pulse animation to signal liveness. The header SHALL NOT display a total-count denominator or a determinate progress bar. When `prefers-reduced-motion: reduce` is set, animation SHALL be suppressed while the static `Working` / `N done` / live-command text remains.

The automatic expansion of a running group SHALL be bounded by size: a group with more than 8 visible members (counting the running member) SHALL NOT auto-expand when a member starts running, so a large collapsed group is never mounted in full by a new tool call. A user's manual toggle SHALL still expand it.

When the group boundary is reached and no member is running, the group SHALL render in the COLLAPSED state, unless it is held open by the Keep last mode (requirement "The newest tool group can stay open during the turn"). A SINGLE-member group SHALL show a completion check, the member's tool icon, the member's one-line summary, and its duration (NOT the literal text `"1 tool calls"`). A MULTI-member group SHALL show a completion check, `"N tool calls"`, a per-tool-kind icon+count breakdown, and an aggregate duration. When any member has `toolStatus: "error"`, the completed header SHALL additionally render a `"N failed"` badge in the error color. A user's manual toggle of a specific group instance SHALL override the automatic expanded/collapsed default for that instance.

#### Scenario: Running group is expanded with an animated header
- **GIVEN** a group of 5 completed members followed by a 6th member with `toolStatus: "running"`
- **WHEN** the chat renders
- **THEN** the group SHALL render expanded, the header SHALL read `Working` with `5 done` and the running member's summary, an indeterminate animation SHALL play, and no total denominator SHALL appear

#### Scenario: Running group at the cap stays expanded
- **GIVEN** a group of 7 completed members followed by an 8th with `toolStatus: "running"` (8 visible members including the running one)
- **WHEN** the chat renders
- **THEN** the group SHALL render expanded

#### Scenario: Large running group stays collapsed
- **GIVEN** a collapsed group of 47 completed members, and a new tool call joins it with `toolStatus: "running"`
- **WHEN** the chat renders
- **THEN** the group SHALL stay collapsed, no historical member row SHALL mount, and the header SHALL read `Working` with `47 done`, the running member's summary and the stop control

#### Scenario: Manual toggle expands a large running group
- **GIVEN** a running group of 47 visible members rendered collapsed
- **WHEN** the user clicks the group header
- **THEN** the group SHALL expand and stay expanded until toggled again

#### Scenario: Reduced motion suppresses animation
- **GIVEN** a running group and `prefers-reduced-motion: reduce`
- **WHEN** the chat renders
- **THEN** no shimmer/pulse animation SHALL play, and the `Working` / `N done` / live-command text SHALL still render

#### Scenario: Single completed group shows its own summary
- **GIVEN** a single completed `Read` group bounded by HARD rows
- **WHEN** the chat renders
- **THEN** the collapsed header SHALL show the `Read` icon and the file summary and duration, NOT the text `"1 tool calls"`

#### Scenario: Multi completed group shows an icon breakdown
- **GIVEN** a completed group of 9 members (`3× grep`, `5× Read`, `1× git`)
- **WHEN** the chat renders
- **THEN** the collapsed header SHALL show `"9 tool calls"`, a per-kind icon+count breakdown, and an aggregate duration

#### Scenario: Failed member surfaces an error badge
- **GIVEN** a completed group where 1 of 6 members has `toolStatus: "error"`
- **WHEN** the chat renders
- **THEN** the collapsed header SHALL render a `"1 failed"` badge in the error color

#### Scenario: Count excludes the running member
- **GIVEN** a group with 5 completed members and 1 running member
- **THEN** the header count SHALL read `5 done`, not `6`

### Requirement: Burst expansion grows in flow and honours display preferences

An expanded group SHALL render every visible member in DOCUMENT FLOW and grow to whatever height its content needs — there SHALL be NO fixed max-height and NO inner `overflow-y` scroll container on the group body. Long groups extend the page and scroll with the chat timeline like any other content, rather than trapping scroll inside a bounded box. There SHALL be NO inner elision or windowing (every visible member is in the DOM). Members gated off by the tool-kind display preferences (`chat-display-preferences`) SHALL be excluded before counting and rendering, using the same gating as the identical-call collapse; a group whose every member is gated off SHALL render nothing. Header counts SHALL be over VISIBLE underlying tool calls (a nested `×N` contributes N), while the formation threshold SHALL count `toolResult` members (a nested `×N` counts as one member).

#### Scenario: Counting is over underlying calls, threshold over members
- **GIVEN** a group of two distinct `toolResult` rows plus a run of 24 identical calls
- **THEN** the group SHALL form AND the done header SHALL read `26 tool calls`, not `3`

#### Scenario: Expanded group grows to full height with no inner scroll
- **GIVEN** an expanded group of 30 members
- **WHEN** it renders
- **THEN** all 30 visible members SHALL be present in the DOM in document flow, the group body SHALL have NO fixed max-height and NO inner `overflow-y` scroll, and no "N more" elision band SHALL appear

#### Scenario: Auto-collapse does not jump the scroll position
- **GIVEN** a running group rendered expanded while the user has scrolled up into history (not pinned to bottom)
- **WHEN** the last running member completes and the group auto-collapses to a one-line summary
- **THEN** the chat SHALL preserve the user's scroll anchor so the visible content does not jump

#### Scenario: Fully-gated group renders nothing
- **GIVEN** a group whose every member is a tool kind toggled off in display preferences
- **WHEN** the chat renders
- **THEN** the group SHALL render `null` (no header, no container)

#### Scenario: Gating adjusts the visible count
- **GIVEN** a group of 10 members where 3 are a tool kind toggled off
- **THEN** the header count SHALL reflect 7 visible members, not 10

### Requirement: Reasoning blocks stay open for the active turn when enabled

The chat view SHALL expose a `keepReasoningOpenUntilTurnEnds` display preference (boolean, default `false`) at both global scope and per-session override. When `true`, a live-streamed reasoning block (`streamedLive`) SHALL remain EXPANDED for the whole duration of the active turn and SHALL collapse on the turn-end edge — the session status transitioning out of `streaming` (`turnActive` true→false) — bypassing the per-block `reasoningAutoCollapseMs` timer. When `false`, behavior is unchanged: live blocks mount expanded and `reasoningAutoCollapseMs` governs per-block collapse. The two preferences coexist (the ms timer is the sole governor only when `keepReasoningOpenUntilTurnEnds` is false). The preference SHALL apply only to live-streamed blocks; replayed/cold-loaded blocks (`streamedLive` falsy) SHALL mount collapsed regardless. A manual toggle SHALL freeze the block thereafter (user owns it — no auto-collapse, no re-open). Legacy `displayPrefs` files lacking the field SHALL backfill to `false` at load.

#### Scenario: Enabled — live block held open past the ms timer while the turn runs
- **GIVEN** `keepReasoningOpenUntilTurnEnds` is true and `reasoningAutoCollapseMs` is 30000
- **WHEN** a live reasoning block finishes streaming but the turn is still active (`turnActive`)
- **THEN** the block SHALL stay expanded past 30000 ms (the ms timer is suppressed)

#### Scenario: Enabled — collapses on the turn-end edge
- **GIVEN** `keepReasoningOpenUntilTurnEnds` is true and a live reasoning block is expanded while the turn is active
- **WHEN** the session status transitions out of `streaming` (`turnActive` true→false)
- **THEN** the block SHALL collapse

#### Scenario: Disabled — per-block ms timer governs (unchanged)
- **GIVEN** `keepReasoningOpenUntilTurnEnds` is false and `reasoningAutoCollapseMs` is 30000
- **WHEN** a live reasoning block finishes streaming
- **THEN** the block SHALL collapse 30000 ms after it finishes, independent of the turn boundary

#### Scenario: Disabled — turn-end does not restart the ms timer
- **GIVEN** `keepReasoningOpenUntilTurnEnds` is false and a live reasoning block's `reasoningAutoCollapseMs` countdown is in flight
- **WHEN** the turn ends (`turnActive` transitions true→false) before the countdown elapses
- **THEN** the countdown SHALL keep its ORIGINAL schedule (fire relative to when the block finished), NOT be cleared and re-armed relative to the turn-end edge

### Requirement: Reasoning renders consistently inside and outside a group

Absorbed `thinking` rows inside an expanded group SHALL render through the same `ThinkingBlock` component used at the top level — a labeled, collapsible "Reasoning" block — NOT a flat, unlabeled narration paragraph. Reasoning SHALL be visually indistinguishable whether it lands inside a group (interior or trailing) or as a standalone top-level row. Absorbed reasoning SHALL honour the `thinking` display preference (hidden when reasoning is toggled off). Non-empty `assistant` prose absorbed as a nested member is NOT reasoning and MAY continue to render as narration text.

#### Scenario: Interior reasoning keeps the Reasoning affordance
- **GIVEN** an expanded group whose members are separated by a `thinking` row
- **WHEN** the group body renders
- **THEN** the `thinking` row SHALL render as a `ThinkingBlock` with its "Reasoning" header and collapse control, identical to a top-level reasoning block

#### Scenario: Trailing reasoning keeps the Reasoning affordance
- **GIVEN** a group that absorbed a trailing `thinking` row after its last tool call
- **WHEN** the group body renders
- **THEN** that trailing `thinking` row SHALL render as a `ThinkingBlock`, NOT as demoted grey narration text

### Requirement: A display preference controls the tool-group default collapse state

The chat view SHALL expose a `toolGroupDefaultCollapsed` display preference (boolean, default `false`). It SHALL be settable at TWO scopes through the existing display-prefs plumbing: (1) a GLOBAL default, set in the `SettingsPanel` chat-display section (same surface as `reasoning` / `keepReasoningOpenUntilTurnEnds`), persisted to `~/.pi/dashboard/preferences.json#displayPrefs` and inherited by every session; and (2) a per-session OVERRIDE, toggleable from the `ChatViewMenu` "View" popover, persisted to `<session>.meta.json#displayPrefsOverride`. Effective value = `mergeDisplayPrefs(global, override)`; the group components SHALL resolve it for the session they render, including tool-kind gating inside groups and nested `×N` groups. When `false` (default, unchanged behavior), a group's automatic open state follows run status — expanded while any member runs and the group has at most 8 visible members, collapsed otherwise, except for a group held open by `keepLastToolGroupOpen` (`expanded = override ?? (!isMobile && (isRunning || held) && visibleMembers <= 8)`). When `true`, a group SHALL default to COLLAPSED in every automatic state, INCLUDING while a member is running (`expanded = override ?? false`), and SHALL win over `keepLastToolGroupOpen`; the live/running animation and header remain, but the body starts closed. A user's per-instance manual toggle SHALL still override the preference for that instance. Legacy `displayPrefs` files lacking the field SHALL backfill to `false` at load. The `DISPLAY_PRESETS` (`simple`/`standard`/`everything`) SHALL each define the field. The preference SHALL NOT affect reasoning-block collapse (governed by `reasoningAutoCollapseMs` / `keepReasoningOpenUntilTurnEnds`), nor the nested `×N` `CollapsedToolGroup` (always manual, starts closed).

#### Scenario: Default off keeps status-following behavior
- **GIVEN** `toolGroupDefaultCollapsed` is false and a group of at most 8 visible members has a running member
- **WHEN** the chat renders
- **THEN** the group SHALL render expanded (unchanged)

#### Scenario: On keeps a running group collapsed
- **GIVEN** `toolGroupDefaultCollapsed` is true and a group has a running member
- **WHEN** the chat renders
- **THEN** the group SHALL render collapsed with its running header/animation, and its body SHALL be closed until clicked

#### Scenario: On keeps a completed group collapsed
- **GIVEN** `toolGroupDefaultCollapsed` is true and a completed group
- **WHEN** the chat renders
- **THEN** the group SHALL render collapsed (same as default-off completed behavior)

#### Scenario: Manual toggle still overrides the preference
- **GIVEN** `toolGroupDefaultCollapsed` is true and a running group rendered collapsed
- **WHEN** the user clicks the group header to expand it
- **THEN** that instance SHALL stay expanded regardless of the preference until toggled again

#### Scenario: Global default applies to sessions without an override
- **GIVEN** the global `toolGroupDefaultCollapsed` is set true in `SettingsPanel` and a session has NO per-session override for the field
- **WHEN** that session's chat renders
- **THEN** its groups SHALL default to collapsed (the global value is inherited)

#### Scenario: Per-session override beats the global default
- **GIVEN** the global `toolGroupDefaultCollapsed` is true and a session sets its per-session override to false in the View popover
- **WHEN** that session's chat renders
- **THEN** its groups SHALL follow run status (override wins over the global default)

#### Scenario: Tool-type override reaches grouped calls
- **GIVEN** global `toolCalls.read = true` and a session override `toolCalls.read = false`
- **WHEN** that session's chat renders a group with 2 `Read` calls and 1 `Bash` call
- **THEN** the group SHALL count and show only the `Bash` call
- **AND** another session without the override SHALL still show all 3 calls

#### Scenario: Folded wins over Keep last
- **GIVEN** `toolGroupDefaultCollapsed` and `keepLastToolGroupOpen` are both true
- **WHEN** a group runs and finishes
- **THEN** the group SHALL stay collapsed throughout

### Requirement: Group frame is unified across states with a completion transition

Running, completed, single-member, and multi-member groups SHALL share ONE visual frame (accent left-rail, rounded surface, hover affordance, chevron). The transition from running→completed SHALL play a brief, GPU-cheap completion cue (transform/opacity only; no layout-affecting animation) and then settle into the collapsed summary, or stay expanded when the group is held open by the Keep last mode. Expand/collapse SHALL use a bounded height transition. All animations SHALL be suppressed under `prefers-reduced-motion: reduce`. The frame SHALL NOT change the existing scroll-anchor behavior on auto-collapse (the shrink must not jump the viewport).

#### Scenario: Completion cue plays once on finish
- **GIVEN** a running group that is not held open, whose last running member completes with no HARD-row change to membership
- **WHEN** the running→completed flip occurs
- **THEN** a single completion cue SHALL play and the group SHALL settle into the collapsed summary, using only transform/opacity animation

#### Scenario: Auto-collapse does not jump the scroll position
- **GIVEN** a running group rendered expanded while the user has scrolled up into history (not pinned to bottom)
- **WHEN** the last running member completes and the group auto-collapses
- **THEN** the chat SHALL preserve the user's scroll anchor so the visible content does not jump

### Requirement: Streaming response carries the same liveness animation as a running group

While the assistant response bubble is actively streaming (`streamingText` present, turn active), the bubble SHALL render the SAME indeterminate liveness cue used by a running group — an edge-pulse glow and a shimmer sweep — to signal the turn is alive, in addition to the existing streaming caret. The animation SHALL be indeterminate (no progress denominator), GPU-cheap (`box-shadow`/`opacity`/`background-position` only), and SHALL stop the instant streaming ends, leaving the settled bubble static with no residual glow. When `prefers-reduced-motion: reduce` is set, the glow and shimmer SHALL be suppressed while the streaming caret remains.

#### Scenario: Streaming bubble animates
- **GIVEN** an assistant response is streaming while the turn is active
- **WHEN** the chat renders
- **THEN** the response bubble SHALL show the edge-pulse + shimmer liveness cue and the streaming caret

#### Scenario: Settled bubble is static
- **GIVEN** an assistant response that has finished streaming (turn ended)
- **WHEN** the chat renders
- **THEN** the bubble SHALL render with NO glow, NO shimmer, and NO caret

#### Scenario: Reduced motion suppresses the streaming animation
- **GIVEN** a streaming response bubble and `prefers-reduced-motion: reduce`
- **WHEN** the chat renders
- **THEN** no glow or shimmer SHALL play, and the streaming caret SHALL still render

### Requirement: Chat view importable by sibling workspace packages
The live chat UI SHALL be importable by other packages in the monorepo through a curated subpath export `"./chat-embed"` on `@blackbelt-technology/pi-dashboard-web`, without requiring the consumer to reach into deep source paths. The export surface SHALL expose the full-fidelity chat surface (larger than `ChatView` alone): the `ChatView` component + props type, the per-session display-preferences menu component, the steer/abort/fork input+action surface, the `SessionState` and `ToolContext` types, and the context providers a host must mount. Because `packages/client` publishes only `dist/`, the `"./chat-embed"` subpath SHALL be treated as **workspace-only** (usable by monorepo siblings via the workspace symlink, NOT by an npm-registry install). The export SHALL be additive: it SHALL NOT alter the dashboard app's own runtime behaviour or Vite build output.

#### Scenario: Sibling imports the chat surface via subpath
- **WHEN** a sibling workspace package imports from `@blackbelt-technology/pi-dashboard-web/chat-embed`
- **THEN** the import SHALL resolve `ChatView`, the display-preferences menu, and `useSessionState`, and type-check against their exported types
- **AND** no deep relative source path SHALL be required

#### Scenario: package.json resolution preserved (build-safety)
- **WHEN** the `exports` map is added to `packages/client/package.json`
- **THEN** `"./package.json"` SHALL remain resolvable so that `packages/server/src/server.ts` and `packages/electron/scripts/bundle-server.mjs` continue to resolve `@blackbelt-technology/pi-dashboard-web/package.json`

#### Scenario: App behaviour and build unchanged by the export surface
- **WHEN** the dashboard app is built and run after the subpath export is added
- **THEN** its runtime behaviour and Vite build output SHALL be identical to before the export existed

### Requirement: Headless session-state hook driven by the dashboard protocol
The event→state reduction that produces `SessionState` SHALL be available as a headless hook `useSessionState` that consumes the same pi dashboard event stream and returns the current `SessionState`, with no JSX or UI-primitive dependencies. The reduction primitives (`createInitialState`, `reduceEvent`) already exist as pure functions in `event-reducer.ts`; the hook SHALL wrap them and SHALL replicate the `event_replay` sequence-reset semantics (the `maxSeqMapRef`/`shouldReset` decision made before folding) so that replay correctness is preserved.

#### Scenario: Hook reduces the event stream to SessionState
- **WHEN** `useSessionState` is driven by a sequence of dashboard events equivalent to a real session
- **THEN** it SHALL return a `SessionState` identical to what the app's existing driver produces for the same sequence

#### Scenario: Replay resets state correctly
- **WHEN** an `event_replay` arrives whose sequence indicates a reset relative to the tracked max sequence
- **THEN** `useSessionState` SHALL reset before folding the replayed events, matching the app's existing behaviour

### Requirement: Image-bearing rows keep true height in the virtualized transcript

The virtualized chat transcript SHALL correct an image-bearing row's measured height after each attached image finishes decoding, so the row never stays collapsed at its pre-decode estimate. The image element SHALL reserve a bounded layout box while loading so the initial measurement is not near-zero.

Rationale: image data-URLs decode asynchronously. Under TanStack virtualization a
row is first measured at mount (before decode) and only corrected by measurement.
Without a decode-driven re-measure the row can be cached at a collapsed height and
overlap its neighbour — the message with the image visually disappears (issue #267).

#### Scenario: Row re-measures after an image decodes
- **WHEN** a user `ChatMessage` with one or more `images` renders in the virtualized
  transcript AND an attached `<img>` fires `onLoad`
- **THEN** the virtualizer SHALL re-measure that row so its recorded height reflects
  the decoded image, not the pre-decode estimate

#### Scenario: Image-bearing message survives session switch and scroll
- **WHEN** the user switches away from and back to a session (ChatView is reused,
  not remounted) whose transcript contains an image-bearing message, or scrolls the
  message out of and back into the viewport
- **THEN** the image-bearing row SHALL remain visible at its true height and SHALL
  NOT collapse or overlap adjacent rows

#### Scenario: Multiple images do not cause a measure storm
- **WHEN** a single message carries multiple images that decode in the same frame
- **THEN** the row SHALL be re-measured at most once per row per animation frame

### Requirement: One morphing send/stop action button
The composer SHALL render a single action button whose glyph and behaviour derive from session state, replacing the previous four-button cluster. The only additional control in the action cluster is the mid-turn send affordance described below.
- WHEN idle with a non-empty draft, or with an empty draft and at least one pending image, it SHALL render a send affordance (enabled).
- WHEN idle with an empty draft and no pending image, it SHALL render the send affordance disabled.
- WHEN the session is working (`streaming` or `retrying`), it SHALL render a stop affordance. A first activation SHALL request abort and a second activation SHALL escalate to force-stop, preserving the existing `idle → aborting → killing` escalation semantics.

While working, the `stop-after-turn` affordance SHALL render immediately before the stop affordance, and the two SHALL form one labelled group (`Stop options`), not separate controls elsewhere in the composer. When the composer is narrow, the `after turn` label MAY collapse to an icon, which SHALL keep its accessible name. Every icon-only state SHALL carry an `aria-label`. The action cluster SHALL render at the trailing end of the composer's toolbar row (see "Composer card has an input row and one toolbar row"), SHALL be at least 44×44 CSS px, and SHALL paint its send and stop states from theme tokens rather than fixed palette colours. The force-stop state SHALL differ from the stop state by glyph as well as colour.

On every device, while the session is working, the action button shows the stop affordance in its first (abort) state, and the draft is sendable (non-empty text, or a pending image where image-only sending is allowed), the composer SHALL additionally render a mid-turn send affordance immediately after the stop affordance, at the toolbar's trailing end, at least 44×44 CSS px, visibly separated from the stop affordance by extra spacing and distinguished from it by glyph and accessible name; both affordances keep their filled style. Like the action button, it SHALL NOT be clipped at a narrow width; the model chip truncates first. Activating it SHALL send the draft with the delivery the Steer/Queue control selects (steer by default). It SHALL NOT render while the draft is not sendable, once Stop has been activated in the current turn (aborting, force-stop/killing, or an abort already requested), or when the action button is not a stop affordance (no abort handler, or the idle-pending state). Pressing Return keeps its own behaviour per capability `composer-enter-key`.

#### Scenario: Send disabled while empty
- **WHEN** the draft is empty, no image is pending and the session is idle
- **THEN** the action button SHALL render a disabled send affordance

#### Scenario: Send enabled with text
- **WHEN** the draft is non-empty and the session is idle
- **THEN** the action button SHALL render an enabled send affordance
- **AND** activating it SHALL send the draft

#### Scenario: Send enabled with an image only
- **WHEN** the draft is empty, one image is pending and the session is idle
- **THEN** the action button SHALL render an enabled send affordance
- **AND** activating it SHALL send the image with empty text
- **AND** the optimistic pending-prompt bubble SHALL show the image and SHALL NOT render an empty text row

#### Scenario: Morph to stop while working
- **WHEN** the session status is `streaming`
- **THEN** the action button SHALL render a stop affordance
- **AND** a first activation SHALL request abort
- **AND** a second activation SHALL escalate to force-stop

#### Scenario: Stop-after-turn joins the stop control
- **WHEN** the session status is `streaming`
- **THEN** a stop-after-turn control SHALL render immediately before the stop affordance, in one group named `Stop options`
- **AND** activating it SHALL request stop-after-turn, not an abort

#### Scenario: Action button sits at the toolbar's trailing end
- **WHEN** the composer renders at any width
- **THEN** the action cluster SHALL end the toolbar row, the action button being its last control except while the mid-turn send affordance renders after it
- **AND** no action control SHALL render in the input row

#### Scenario: Force-stop is not colour-only
- **WHEN** the stop state escalates to force-stop
- **THEN** the action button's glyph SHALL change as well as its colour

#### Scenario: Touch device can steer while working
- **GIVEN** a coarse-pointer device and the session status is `streaming`
- **WHEN** the draft reads `Also add the AGENTS.md row` and the Steer/Queue control is `Steer`
- **THEN** a send affordance SHALL render immediately after the stop affordance
- **AND** activating it SHALL send the draft with `delivery: "steer"` and clear the draft
- **AND** the stop affordance SHALL remain and keep its abort behaviour

#### Scenario: No extra Send without a draft
- **GIVEN** any device and the session status is `streaming`
- **WHEN** the draft is empty and no image is pending
- **THEN** no mid-turn send affordance SHALL render

#### Scenario: No extra Send once Stop escalates
- **GIVEN** the session status is `streaming` with a non-empty draft
- **WHEN** the user has activated Stop once (aborting) or the stop affordance shows force-stop
- **THEN** no mid-turn send affordance SHALL render

#### Scenario: Desktop shows the same Send and keeps Return
- **GIVEN** a fine-pointer device and the session status is `streaming`
- **WHEN** the draft is non-empty
- **THEN** a send affordance SHALL render immediately after the stop affordance
- **AND** clicking it SHALL send the draft with the selected delivery
- **AND** pressing Return SHALL still send with the selected delivery, as before

### Requirement: Delivery mode is a visible Steer/Queue control
The composer SHALL render a delivery control with two states, `Steer` and `Queue`, defaulting to `Steer`. The control SHALL be a chip that shows the current state and opens a menu offering both states, each with a one-line description and its key. Below a 420 px composer container, the delivery states SHALL be offered inside the `＋` menu instead of a chip. The control SHALL map to the existing keyboard contract: the send gesture delivers per the selected state (`Steer` = steer, `Queue` = follow-up) and `Alt+Enter` delivers as follow-up regardless. The send gesture is `Enter` on a desktop (fine-pointer) device, and Cmd/Ctrl+Enter or a Send button on a touch (coarse-pointer) device, where `Enter` inserts a newline (capability `composer-enter-key`). Selecting a state and using the send gesture SHALL produce the same `delivery` value the keyboard contract produces; a Send button click SHALL produce the same value.

#### Scenario: Queue selected routes Enter to follow-up
- **GIVEN** a fine-pointer device
- **WHEN** the delivery control is set to `Queue`
- **AND** the user presses `Enter` on a non-empty draft
- **THEN** the composer SHALL send with `delivery = "followUp"`

#### Scenario: Steer selected routes Enter to steer
- **GIVEN** a fine-pointer device
- **WHEN** the delivery control is set to `Steer`
- **AND** the user presses `Enter` on a non-empty draft
- **THEN** the composer SHALL send with `delivery = "steer"`

#### Scenario: Queue selected routes the touch Send to follow-up
- **GIVEN** a coarse-pointer device
- **WHEN** the delivery control is set to `Queue`
- **AND** the user activates the Send button on a non-empty draft
- **THEN** the composer SHALL send with `delivery = "followUp"`

#### Scenario: Delivery menu describes both states
- **WHEN** the user opens the delivery chip
- **THEN** the menu SHALL offer `Steer` and `Queue` as radio items, the current one checked, each with its description and key

#### Scenario: Delivery folds into the add menu when narrow
- **WHEN** the composer container is 375 px wide
- **THEN** no delivery chip SHALL render in the toolbar row
- **AND** the `＋` menu SHALL offer `Steer` and `Queue` as radio items

### Requirement: Footer hint line revealed on focus
The composer SHALL render a footer hint line listing the key affordances (`⏎` send, `⇧⏎` newline, `/` commands, `@` files, `!` shell). On a touch (coarse-pointer) device the two Return entries (`⏎` send, `⇧⏎` newline) SHALL be replaced by `⏎` newline plus the Send glyph with "send", per capability `composer-enter-key`. The footer SHALL be hidden while the composer is unfocused and empty, and SHALL appear on focus or first keystroke, so the resting composer height stays within ~15% of the pre-redesign height. Footer text SHALL meet WCAG-AA contrast against its background.

#### Scenario: Footer hidden at rest
- **WHEN** the composer is unfocused and the draft is empty
- **THEN** the footer hint line SHALL NOT be visible

#### Scenario: Footer revealed on focus
- **WHEN** the composer receives focus
- **THEN** the footer hint line SHALL become visible

#### Scenario: Footer on a touch device
- **GIVEN** a coarse-pointer device
- **WHEN** the composer receives focus
- **THEN** the footer SHALL show `⏎` newline and the Send glyph with "send", and SHALL NOT show `⏎` send

### Requirement: Attach menu entry point
The composer SHALL render a `＋` control that opens a menu offering, at minimum, attach image, attach file, and inline preview (`/view`). Selecting attach-image SHALL follow the same image-attachment path as paste; selecting inline preview SHALL follow the existing `/view` local-interception path.

#### Scenario: Attach menu opens
- **WHEN** the user activates the `＋` control
- **THEN** a menu SHALL render with image, file, and preview entries

### Requirement: Mobile composer adaptation
The composer SHALL fold based on the composer container width (container query), NOT the viewport width, so a narrow split chat pane on a wide viewport folds identically to a phone. The toolbar row SHALL fold in steps:
- below 55rem (880 px at the default 16 px root): the stop-after-turn label and the labels of other toolbar controls MAY collapse to icons, keeping their accessible names;
- below 40rem (640 px): the working-status word becomes visually hidden but stays exposed to assistive technology, its status shape stays visible, and the delivery chip drops its text label;
- below 26.25rem (420 px): the delivery states move into the `＋` menu, and the merged model chip drops the thinking level from its face (keeping it in its accessible name).

The `＋` menu SHALL be the toolbar's only fold host; no `⋯` overflow control SHALL render. A toolbar control that folds below 420 px SHALL be offered inside `＋`. Thinking level stays reachable from the merged model chip and the inline terminal from `＋` at every width. The send/stop action button SHALL be at least 44×44 CSS px and SHALL never be clipped by the pane.

#### Scenario: Overflow hosts folded controls on mobile
- **WHEN** the composer renders at phone width
- **THEN** the toolbar row SHALL contain `＋`, the merged model chip and the action button
- **AND** thinking level SHALL be reachable from the merged model chip, and delivery and the inline terminal from `＋`, which hosts the folded controls
- **AND** no `⋯` overflow control SHALL render

#### Scenario: Narrow split pane folds controls on a wide viewport
- **WHEN** the composer renders inside a split chat pane narrower than 420 px, while the browser viewport is wide
- **THEN** the delivery states SHALL be offered from `＋`
- **AND** the send/stop action button SHALL remain fully visible within the pane (no clipping by `overflow-hidden`)

#### Scenario: Wide composer keeps controls inline
- **WHEN** the composer container is at least 880 px wide
- **THEN** the delivery chip with its label and the working-status word (while working) SHALL render inline in the toolbar row
- **AND** no `⋯` overflow control SHALL render

#### Scenario: Action button meets touch-target minimum
- **WHEN** the composer renders at phone width
- **THEN** the send/stop action button SHALL be at least 44×44 CSS px

### Requirement: Notify visibility SHALL be applied at both virtualization gate sites

The chat view derives `displayRows` by filtering grouped messages through
`isRowVisible` and then collapsing runs of adjacent identical notify rows (see
`notify-message-channel`: "Adjacent identical notify rows render collapsed with a
repeat count"). Both steps happen inside the single `displayRows` derivation, so
the virtualizer's `count` is `displayRows.length`, and every index-keyed consumer
(size estimates, the turn map, selection spans, scroll anchors, and the render
lookup) reads the same collapsed array. A separate render branch then produces
each row's element. The `notifyMinLevel` gate SHALL
be applied at BOTH sites, using the same shared predicate, so the two never
disagree.

The two sites are not symmetric. Gating only the render branch is a defect even
though the row appears to disappear: `count` still counts a row that renders
`null`, drifting measurement and clipping the transcript tail. Gating only
`isRowVisible` is functionally sufficient on its own — a filtered row is neither
counted nor mounted — so the render-branch gate is defensive, matching the
established `rawEvent` precedent in the same file.

Because of that asymmetry, the row-count invariant SHALL NOT be treated as
coverage of both sites: it is satisfied when either site alone is gated. The
render-branch site SHALL be pinned by a direct assertion that a sub-floor notify
contributes no rendered element. Absence of measured height SHALL be required
only of the combined behaviour, where `isRowVisible` also filters the row: once
`isRowVisible` admits a row the virtualizer has already counted it, so returning
`null` from the render branch cannot reclaim that estimated slot.

The gate SHALL be display-only. A hidden notify SHALL remain in session state so
that lowering the floor re-reveals it without a reload or refetch.

#### Scenario: Row count matches rendered rows
- **GIVEN** a transcript containing notify rows at each of `info`, `success`, `warning` and `error`
- **WHEN** the chat view renders at `notifyMinLevel = "warnings"`
- **THEN** the number of rows the virtualizer counts SHALL equal the number of rows that render a non-null element
- **AND** no blank measured gap SHALL appear where a hidden notify was

#### Scenario: Render branch independently drops a sub-floor notify
- **GIVEN** `notifyMinLevel = "errors"`
- **WHEN** the render branch is evaluated for an `info`-level notify row
- **THEN** it SHALL produce no element
- **AND** no measured height SHALL be reserved for that row
- **AND** this SHALL hold independently of whether `isRowVisible` already filtered it

#### Scenario: Raising and lowering the floor is reversible without reload
- **GIVEN** a transcript whose `info`-level notifies are hidden at `notifyMinLevel = "errors"`
- **WHEN** the user changes the preference to `"all"`
- **THEN** the previously hidden notify rows SHALL render again in their original positions
- **AND** no session reload or history refetch SHALL be required

#### Scenario: Per-session override applies without touching global
- **GIVEN** global `notifyMinLevel = "all"`
- **WHEN** the user sets `"errors"` from the chat View popover for one session
- **THEN** only that session's transcript SHALL hide sub-error notifies
- **AND** the popover SHALL show its modified marker for the session

#### Scenario: Collapsed runs share one index space
- **GIVEN** a transcript with a run of 10 identical adjacent `warning` notifies between two assistant messages
- **WHEN** the chat view renders at `notifyMinLevel = "all"`
- **THEN** `displayRows` SHALL contain 3 rows for that span
- **AND** the virtualizer count, the per-row size estimates, and the turn map SHALL all be derived from that same 3-row array

### Requirement: Running burst exposes a shared stop control

While a burst group contains a visible member (a member not hidden by the per-tool-kind display preference) whose `toolStatus` is `running` and the chat view supplies an abort handler, the burst SHALL render a stop control in its header row regardless of whether the burst is expanded or collapsed. The burst SHALL own exactly ONE stop state (`idle` → `arming` → `aborting` → `killing`) shared by the header control and by the stop control of every running member row in its body.

Clicking Stop (in `idle`) SHALL send an `abort` message for the session. When a force-kill handler is also supplied, the shared state SHALL move to `arming`, where every control SHALL render a disabled "Stopping…" state for 600 ms, then to `aborting`, where every control SHALL render Force Stop. Without a force-kill handler the control SHALL stay Stop. The arming window prevents the second click of an accidental double-click from landing on Force Stop. Clicking Force Stop SHALL send a `force_kill` message and move the shared state to `killing`, where every control SHALL render a disabled Killing state. The shared state SHALL survive collapsing and re-expanding the burst body; it is not required to survive the burst row being virtualized off-screen. When no visible member is running, no stop control SHALL render, any pending arming timer SHALL be cancelled, and the shared state SHALL reset to `idle`.

Stop and Force Stop controls SHALL be real focusable buttons with an accessible name. The Stopping… and Killing states SHALL be disabled buttons with an accessible name. All stop controls SHALL be placed OUTSIDE the header/row toggle button, so that activating a stop control SHALL NOT toggle the burst's or row's expanded state. The header toggle button SHALL keep its existing `tool-burst-header` test id.

Each state SHALL be distinguishable by glyph shape, not colour alone:

| State | Glyph |
|---|---|
| Stop | square |
| Stopping… | hourglass |
| Force Stop | triangle |
| Killing | spinner |

Stop SHALL use the error severity token family and Force Stop the warning severity token family. The header control SHALL show a visible text label next to the glyph on desktop, and SHALL be glyph-only on mobile viewports. Row controls SHALL be glyph-only. Every control's own hit area SHALL be at least 24×24 CSS px on desktop and at least 44×44 CSS px on mobile viewports.

Rows whose `toolStatus` is not `running` SHALL render no stop control. When the abort handler is absent, no stop control SHALL render.

#### Scenario: Collapsed running burst shows Stop in the header

- **GIVEN** a burst whose only member is a `bash` tool with `toolStatus: "running"`
- **AND** the `toolGroupDefaultCollapsed` display preference is on
- **WHEN** the chat renders
- **THEN** the burst header row SHALL render a Stop control
- **AND** the burst body SHALL remain collapsed

#### Scenario: Header Stop aborts, arms, then offers Force Stop without toggling

- **GIVEN** a collapsed running burst with both handlers
- **WHEN** the user clicks the header Stop control
- **THEN** exactly one `abort` message SHALL be sent for the session
- **AND** the header SHALL render a disabled Stopping… state
- **AND** after 600 ms the header SHALL render Force Stop
- **AND** the burst body SHALL remain collapsed

#### Scenario: Double-click on Stop never force-kills

- **GIVEN** a running burst with both handlers
- **WHEN** the user double-clicks the Stop control
- **THEN** exactly one `abort` message SHALL be sent
- **AND** no `force_kill` message SHALL be sent

#### Scenario: Force Stop kills and Killing does not toggle

- **GIVEN** a running burst whose header renders Force Stop
- **WHEN** the user clicks Force Stop
- **THEN** exactly one `force_kill` message SHALL be sent for the session
- **AND** the header SHALL render a disabled Killing state
- **AND** the burst body's expanded state SHALL be unchanged

#### Scenario: Expanded running member row shares the header state

- **GIVEN** an expanded burst with two completed members and one member with `toolStatus: "running"`
- **WHEN** the user clicks the running row's Stop control
- **THEN** exactly one `abort` message SHALL be sent
- **AND** both the header and the running row SHALL render the same state (Stopping…, then Force Stop)
- **AND** the completed rows SHALL render no stop control

#### Scenario: Shared state survives collapse and re-expand

- **GIVEN** a running burst in the `killing` state, expanded
- **WHEN** the user collapses and re-expands the burst body while the member is still running
- **THEN** the running row SHALL render the Killing state, not Stop

#### Scenario: Controls disappear when the burst completes

- **GIVEN** a running burst in the `arming` or `aborting` state
- **WHEN** the running member's `toolStatus` becomes `complete` or `error`
- **THEN** no stop control SHALL render in the header or any row
- **AND** no later timer SHALL re-render a Force Stop

#### Scenario: Header label on desktop, glyph-only on mobile

- **GIVEN** a running burst with both handlers
- **WHEN** the chat renders on a desktop viewport
- **THEN** the header stop control SHALL show the visible text "Stop"
- **WHEN** the chat renders on a mobile viewport
- **THEN** the header stop control SHALL show no visible text, SHALL keep its accessible name, and its own bounding box SHALL be at least 44×44 CSS px

### Requirement: Composer card has an input row and one toolbar row
The composer SHALL render as one bordered card holding an optional attachments row, an input row containing only the textarea, one toolbar row, and the existing focus-revealed footer hint line. The toolbar's leading cluster SHALL hold `＋` and the delivery control; its trailing cluster SHALL end with the action cluster. The inline terminal SHALL be a `＋` menu item named `Open inline terminal`. The card border SHALL be the only focus indicator, at 3:1 non-text contrast.

#### Scenario: Composer renders as one container with toolbar controls
- **WHEN** the chat view is bound to a session and the composer container is at least 880 px wide
- **THEN** the composer SHALL render a single card containing an input row and a toolbar row
- **AND** the input row SHALL contain the textarea only
- **AND** the toolbar row SHALL contain `＋`, the delivery control, the merged model chip and, at its trailing end, the action button

#### Scenario: Inline terminal is reached from the add menu
- **WHEN** the user opens the `＋` menu
- **THEN** the menu SHALL offer an item with accessible name "Open inline terminal"
- **AND** no inline-terminal chip SHALL render in the toolbar row

#### Scenario: Toolbar row never overflows
- **WHEN** the composer container is 1 px wider than a fold threshold and the longest model id is selected
- **THEN** the merged model chip SHALL truncate the model id with an ellipsis, keeping its full value in its accessible name
- **AND** the toolbar row SHALL NOT overflow horizontally

#### Scenario: Action button stays at the draft's bottom edge
- **WHEN** the user types a four-line draft
- **THEN** the action button SHALL remain at the bottom-right of the card, below the textarea's last line

#### Scenario: Single focus indicator
- **WHEN** the textarea receives keyboard focus
- **THEN** the card border SHALL show the focus colour at no less than 3:1 contrast
- **AND** the textarea SHALL NOT render a separate focus ring

### Requirement: Composer toolbar shows working status and one model chip
While working, the toolbar SHALL show the working status as text in `--text-secondary` beside an `aria-hidden` status shape; no standalone status row SHALL render. Model and thinking level SHALL share one chip that shows and names both, opening one non-modal popover with the model list and the thinking levels. The toolbar SHALL NOT render a context gauge; the session header owns context usage.

#### Scenario: Working status lives in the toolbar
- **WHEN** the session is streaming and running a bash tool
- **THEN** the toolbar SHALL show `Running bash…` beside an `aria-hidden` status shape
- **AND** no standalone working-status row and no standalone StatusBar model row SHALL render

#### Scenario: Merged model chip names both values
- **WHEN** the session runs `anthropic/claude-opus-5-5` at thinking level `xhigh`
- **THEN** one chip SHALL show the model id and `xhigh`, and its accessible name SHALL contain both
- **AND** activating it SHALL open one popover offering the model list and the thinking levels

#### Scenario: No context gauge in the toolbar
- **WHEN** the composer renders for a session with 46% of its context used
- **THEN** the toolbar row SHALL render no context ring or bar

### Requirement: The newest tool group can stay open during the turn

With `keepLastToolGroupOpen` true and `toolGroupDefaultCollapsed` false, the newest tool group of the running turn SHALL stay expanded after its last call finishes. It SHALL fold when a newer row with a visible tool call appears, when a user message follows it, when the turn ends, or when the session ends. Text or reasoning that follows the group, tool calls hidden by the display preferences, `ask_user` calls, and a reconnect of the session during the turn SHALL NOT fold it. Older groups, and groups whose last call belongs to an earlier run of the agent, SHALL NOT be held; when the loaded history does not show where the current run started, only a user message separates turns. A `×N` row SHALL NOT be opened by the hold, also when the held group merges into one. The hold SHALL survive the row leaving and re-entering the virtualized window. A group that may not open automatically (mobile viewport, more than 8 visible members) SHALL NOT be opened by the hold. A manual fold SHALL win for the rest of the turn, also after the row was scrolled out of view or the chat was covered by a diff or preview. Reasoning inside a held group SHALL treat the turn as active.

#### Scenario: Finished group stays open
- **GIVEN** Keep last is on and the turn is running
- **WHEN** the last running call of the newest group finishes and the assistant writes text
- **THEN** the group SHALL stay expanded

#### Scenario: A call that starts and ends in one update is held
- **GIVEN** Keep last is on and the turn is running
- **WHEN** a new call is first rendered already finished
- **THEN** its group SHALL render expanded

#### Scenario: Next group releases the previous one
- **GIVEN** a held group
- **WHEN** a newer tool group starts after assistant text
- **THEN** the held group SHALL fold and the newer group SHALL be expanded

#### Scenario: Turn end folds the group
- **GIVEN** a held group
- **WHEN** the turn ends
- **THEN** the group SHALL fold

#### Scenario: A new turn does not reopen the previous turn's group
- **GIVEN** the last group of a finished turn, folded
- **AND** the start of the new run is received by this client
- **WHEN** a new run starts, from this browser, another one or an extension, and no tool has run yet
- **THEN** that group SHALL stay folded at every moment, also before the new user message is shown

#### Scenario: Opening a session in the middle of a turn
- **GIVEN** Keep last is on and a session whose turn is running, its start is part of the loaded history, and its newest call is already finished
- **WHEN** the user opens that session
- **THEN** the finished group SHALL render expanded, as if the user had watched the turn

#### Scenario: Steering message releases the group
- **GIVEN** a held group
- **WHEN** a user message is added while the turn runs
- **THEN** the group SHALL fold

#### Scenario: Hidden tool call does not release the group
- **GIVEN** a held `Read` group and `Bash` calls hidden for the session
- **WHEN** a `Bash` call runs after assistant text
- **THEN** the `Read` group SHALL stay expanded

#### Scenario: Identical calls merge
- **GIVEN** a held group of two identical calls
- **WHEN** a third identical call finishes and the three merge into a `×3` row
- **THEN** the `×3` row SHALL be folded

#### Scenario: Manual fold wins
- **GIVEN** Keep last is on and the newest group is open, with or without a running call
- **WHEN** the user folds it, scrolls it out of view and back, and another call joins the group
- **THEN** it SHALL still be folded while the turn runs

#### Scenario: Session dies during the turn
- **GIVEN** a held group
- **WHEN** the session's process ends without finishing the turn
- **THEN** the group SHALL fold

#### Scenario: Reconnect during the turn
- **GIVEN** a held group
- **WHEN** the session's connection drops and returns while the same turn runs
- **THEN** the group SHALL be expanded after the history is restored

#### Scenario: Off keeps today's behaviour
- **GIVEN** `keepLastToolGroupOpen` is false
- **WHEN** the last running call of a group finishes
- **THEN** the group SHALL fold

### Requirement: The last finished call can show its output

With `openLastToolCall` true, an expanded tool group SHALL show the output of its newest finished visible call (`complete` or `error`). When a later call finishes, the previous one SHALL return to its own default and the later one SHALL open. While a later call is running, the newest finished call SHALL stay open. Running calls and calls whose result was not loaded SHALL be skipped. A row the user toggled SHALL NOT be opened or folded by this rule, also after it was scrolled out of view. `ask_user` rows SHALL keep their own rule. The rule SHALL apply to every expanded tool group, including one opened by hand, and SHALL NOT expand a folded group. It SHALL NOT apply to `×N` rows or the calls inside them; when a nested `×N` holds the newest finished call, no row is opened. All other reasons for a row to open SHALL keep working. With `toolResults` false the rule SHALL open nothing.

#### Scenario: Output follows the newest finished call
- **GIVEN** the preference is on and an expanded running group whose first call is finished and open
- **WHEN** the second call starts and then finishes
- **THEN** the first output SHALL stay visible while the second runs
- **AND** after it finishes only the second output SHALL be visible

#### Scenario: Opening an old group by hand
- **GIVEN** the preference is on and a folded group of 3 finished calls from an earlier turn
- **WHEN** the user expands the group
- **THEN** the third call's output SHALL be visible

#### Scenario: Failed call shows its error
- **GIVEN** the preference is on and an expanded group
- **WHEN** its newest call finishes with an error
- **THEN** the error output SHALL be visible

#### Scenario: User-toggled row is left alone
- **GIVEN** the newest finished call was opened by this rule
- **WHEN** the user clicks its header once
- **THEN** its output SHALL be hidden
- **AND** a row the user folded and opened again SHALL stay open when a newer call finishes
- **AND** the folded output SHALL stay hidden when the chat re-renders or the row is scrolled out of view and back

#### Scenario: Group setting decides visibility
- **GIVEN** `openLastToolCall` is true and the group mode is Auto
- **WHEN** the group's last running call finishes
- **THEN** the group SHALL fold and no output SHALL be visible
