## ADDED Requirements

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

## MODIFIED Requirements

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
