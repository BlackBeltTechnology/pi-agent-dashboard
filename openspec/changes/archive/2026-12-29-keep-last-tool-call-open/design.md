## Context

- A group's open state is `override ?? autoOpen`; `autoOpen` is false when `toolGroupDefaultCollapsed` or on mobile, else `isRunning && visibleMembers.length <= 8` (`packages/client/src/components/chat/ToolBurstGroup.tsx`, `ToolBurstGroup`).
- Rows inside a group start folded, except for images, running agents, `ask_user`, `canvas` and claims that ask to open (`packages/client/src/components/chat/ToolCallStep.tsx`, the `expanded` state).
- `useDisplayPrefs(sessionId?)` merges a session override only when it gets an id (`packages/client/src/hooks/useDisplayPrefs.ts`). `ToolBurstGroup`, `BurstBodyItem` and `CollapsedToolGroup` call it without one, although `ToolContext` carries `sessionId` (`packages/client/src/components/tool-renderers/types.ts`).
- `ChatView` is not remounted when the selected session changes (`packages/client/src/App.tsx` renders it without a `key`), and its rows are virtualized, so a row can unmount and remount at any time.
- A group can span turns: `turnSeparator` rows are absorbed (`packages/client/src/lib/chat/group-tool-bursts.ts`, `BURST_TRANSPARENT_ROLES`).

## Goals / Non-Goals

**Goals:** the finished tool call stays readable when the user asks for it; two settings that compose predictably; a View menu that can be scanned.

**Non-Goals:** see the proposal.

## Decisions

### D1: Two booleans in storage, one three-way choice on screen

`keepLastToolGroupOpen` is added beside `toolGroupDefaultCollapsed`. The control maps to the pair:

| Choice | `toolGroupDefaultCollapsed` | `keepLastToolGroupOpen` |
|---|---|---|
| Auto | false | false |
| Keep last | false | true |
| Folded | true | false |

Picking a choice writes BOTH fields. If both are true (hand-edited file, or an old client that flips only the first), Folded wins, in one shared helper `toolGroupMode(prefs)` in `packages/shared/src/display-prefs.ts` that the menu, Settings and the chat all use.

*Alternative:* one enum field replacing the boolean. Rejected: it needs a migration, and an older client would lose the user's folded setting.

The pair is ONE entry in the View menu's change count and has one override dot, shown when the effective mode differs from the global mode.

### D2: ChatView derives which group is held

`ChatView` computes the held group from session state on every render and passes `held` to that `ToolBurstGroup`. A group is held when all are true:

1. the mode is Keep last, `state.status` is `streaming`, and the session has not ended (`ChatView` gets a new `sessionEnded` prop from `App.tsx`: a process that dies mid-turn never sends the event that leaves `streaming`);
2. it is the newest row that contains a VISIBLE tool call (tool-kind gating applied); a bare `×N` row counts as newest but is never opened, and `ask_user` calls are ignored (their tool row is replaced by the question card, which would fold and reopen the group);
3. its last tool call belongs to the current run and no `user` row follows it;
4. the user has not folded it (see D3b).

Rule 3 reads the raw `state.messages`, not the filtered display rows: `filteredMessages` in `ChatView.tsx` drops `user` rows that were retried.

The current run is identified by the event reducer. A real `agent_start` sets `state.runId` to that event's timestamp, and every tool row created afterwards is stamped with the current `runId` (`packages/client/src/lib/chat/event-reducer.ts`, cases `agent_start` and `tool_execution_start`). When `state.runId` is known, a call belongs to the run only if its `runId` is equal. When it is unknown, every call counts and only the `user` row rule separates turns.

- It is needed because `agent_start` sets `streaming` before the `user` row arrives, which would reopen the previous group for a moment. It also covers a run that starts without a `user` row.
- A synthetic `agent_start`, which the bridge sends when it reconnects mid-turn (`packages/extension/src/bridge.ts`), keeps the current `runId`.
- Message ids are not used: they are positional and repeat after a history backfill (`packages/client/src/lib/chat/prompt-rail.ts` documents this). A backfilled row carries the timestamp of its own run, or none when its page starts later; it can never match a different known run.
- Limit: history that the bridge rebuilds after a reconnect has no run boundaries (`packages/shared/src/state-replay.ts`), so `runId` stays unknown until the next real start. If an extension started the current run without a prompt, the previous group is then open until the first tool call. Accepted.
- Limit: `state.status` becomes `streaming` only through an `agent_start`. A session opened with a replay window that starts after it does not look like it is running, so nothing is held until the next run. The reasoning hold has the same limit today.

`autoOpen` becomes: false when Folded, on mobile, or above 8 visible members; in Keep last mode `(isRunning || held)` and not folded by the user (D3b); in Auto mode `isRunning`. A manual toggle still wins. Reasoning absorbed in the group gets `turnActive = isRunning || held`, so "keep reasoning open until the turn ends" lasts as long as the group is held.

*Alternatives:* a latch inside `ToolBurstGroup`, as in `ThinkingBlock`: lost when virtualization unmounts the row, and a call that starts and ends in one commit is never seen running. A baseline taken in `ChatView` when `status` changes: it is reused across sessions and misses edges of sessions that are not on screen.

*Trade-off:* the third identical call merges its group into a `×N` row (`packages/client/src/lib/chat/group-tool-calls.ts`), which stays folded. Accepted: polling output is what `×N` exists to hide.

### D3: The opened row is derived; existing openers are untouched

`ToolBurstGroup` passes `openByDefault` to one direct row: the one of the newest visible member whose status is `complete` or `error`. `running` and `elided` members are skipped. No row gets it when that member is inside a nested `×N`, is an `ask_user` row (which has its own rule), or when `toolResults` is off. `CollapsedToolGroup` never passes it.

In `ToolCallStep` the shown state is `expanded || (openByDefault && !dismissed)`. `expanded`, `userToggled` and every existing opener (images, running agents, claim stop, `expandWhenComplete`) stay as they are. The header click acts on what is SHOWN: shown → `expanded = false`, `dismissed = true`; hidden → `expanded = true`, `dismissed = false`. `dismissed` is React state, so folding a row whose `expanded` was already false still re-renders. Without `openByDefault` the result is today's toggle exactly.

*Alternative:* one `userOpen ?? …` override. Rejected: it would mask later automatic openings such as the stop feedback of `subagent-stop-control`.

Newest FINISHED, not newest: a running call has little to show, and switching at start would hide the previous output at once.

The flag applies in every open group, also one the user opened by hand long after the turn. With `toolResults` off the control is disabled and the stored value is kept.

### D3b: A manual choice survives scrolling

Rows unmount when they leave the virtualized window, and `ChatView` itself unmounts when a diff or preview replaces it; local toggle state goes with them. For the new automatic openings that would undo the user's choice. A module-level map keyed by session id, next to the existing `scrollStateMap` in `ChatView.tsx`, therefore keeps:

- folded groups: folding a group stores the call ids of its members with the current `runId`; opening it removes them. A group counts as folded when it contains a stored id of the CURRENT run, so calls that join later or are loaded in front do not lose the choice, and a later run starts fresh. Read in Keep last mode only, where it blocks `isRunning` as well as `held`.
- toggled rows: each header click stores call id → open or closed. Read only while `openLastToolCall` is on: closed seeds `dismissed`, open seeds `expanded`.

With both settings off nothing is read, so today's behaviour does not change. The map lives in memory only.

### D4: How the two settings combine

| Groups | Open last | While running | After the call, turn still running | After the turn | Opened by hand |
|---|---|---|---|---|---|
| Auto | off | list | folded | folded | list |
| Auto | on | list + newest finished output | folded | folded | list + last output |
| Keep last | off | list | list | folded | list |
| Keep last | on | list + newest finished output | list + last output | folded | list + last output |
| Folded | off / on | folded | folded | folded | list / list + last output |

### D5: Session scope for group components

`ToolBurstGroup`, `BurstBodyItem` and `CollapsedToolGroup` call `useDisplayPrefs(toolContext.sessionId)`. A context without a session id keeps the global values, as today. Users who set a tool-type or folded override in View see it take effect for the first time; this is the intended behaviour of the existing specs.

### D6: View menu built from native controls

- Toggle: a visually hidden native checkbox in a grid-cell label. Native semantics keep keyboard behaviour, the `fieldset disabled` lock during "Set as global", and role-based test lookups.
- Picker: the settings kit's `Segmented`, with a new `fill` option for equal-width segments and 44 px height below `sm`.
- The accessible name contains the visible short label (WCAG 2.5.3) and is the same text, except for the two toggles shown as "Other": their names are "Other tools" and "Other entries". The long wording is the `title`. The notification stop `success` is "Outcomes", so it does not clash with the "Results" toggle.
- Shipped event groups get short labels through i18n; a group with a user-defined label shows that label, truncated, with the full text as `title`. Plugin tool categories use their own label the same way.
- The menu grows from 288 px to 320 px (`w-80`), as in the mock; `estimatedWidth` for `usePopoverFlip` changes with it.
- `HelpTip` is imported from its own file, not the kit barrel, to keep the lazy View chunk small.

### D7: HelpTip

- Tap: focus opens the help and the click of the same tap toggled it closed. `pointerdown` records whether the help was open and the click sets the opposite. A keyboard click (`event.detail === 0`) toggles the current state, as today.
- Escape: while the help is open, a capture listener on `window` closes it and stops the event, whatever opened it (hover does not move focus to the button). The menu's own `document` listener then never sees that key press.
- Placement: a new `fill` option makes the tip span the menu's width. Its containing block is the heading row (`relative`), which lies inside the scrolling list, so the tip scrolls with the list; the help's own wrapper is not positioned in this mode. The tip opens below the heading. It opens above only when it fits completely between the top of the list's content and the heading, and does not fit below in the visible area. Below, it extends the scroll range, so it can always be reached. Opened by tap or focus it also scrolls itself into view; opened by hover it does not, because moving the `?` away from the pointer would close it again.

## Seams under test

- `toolGroupMode`, presets and `mergeDisplayPrefs` in shared.
- The event reducer's session state.
- The preferences store's load and `setDisplayPrefs`.
- Rendered `ToolBurstGroup` / `ToolCallStep`, and rendered `ChatView` driven by session state changes.
- Rendered `ChatViewMenu` and the messages it sends.
- Rendered `DisplayPrefsSection` and `HelpTip`.
- The browser, against the docker harness.

## Risks / Trade-offs

- [Rows change height when a call finishes with Open last on] → opt-in; the existing scroll anchor rule for automatic folding covers a user who has scrolled up.
- [Existing View overrides that did nothing start to work, also with both new settings off] → named in the changelog.
- [Many tests find View rows by the old label] → they move to the new names in the group that changes the menu; roles stay the same.
- [One more field in client session state] → derived from existing events, not sent or stored.
- [`status` can leave `streaming` briefly during a retry] → the group folds, as reasoning blocks do; the next call opens a group again.

## Migration Plan

Missing fields load as `false`. Rollback: older versions ignore the fields; `setDisplayPrefs` in an old server drops them, which returns to Auto.

## Open Questions

None.
