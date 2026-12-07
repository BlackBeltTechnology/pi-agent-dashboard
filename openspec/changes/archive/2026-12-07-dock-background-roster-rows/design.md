# Design: dock-background-roster-rows

## Context

See proposal.md — Why. Current state:

- The background branch of `useDockGroup` renders `BackgroundAgentRow` per live agent, asking rows first inside a `sticky top-0` wrapper with `data-testid="background-asking-pinned"` (`packages/subagents-plugin/src/client/SubagentDockGroup.tsx:185-200`, wrapper at `:191`); the module header documents that row (`:19-21`). Dock rows are only `created`/`running` agents (`isLive`).
- `BackgroundAgentRow` is rendered only by the dock (`SubagentDockGroup.tsx:193,198`); the chat cards import only its helpers `typeLabel`, `viewOfSubagent`, `BackgroundRowState` (`AgentControlRenderer.tsx:46`, `SubagentEntryCards.tsx:25`). It owns Stop via `useSubagentStopState` / `requestSubagentStop`, the stop feedback text `stopMeta` (`BackgroundAgentRow.tsx:152`), the `Stop` label with accessible names `dockStopNamed` / `dockRemoveFromQueueNamed` gated on `stoppable` (`:186-230`), `pending` meta for a not-yet-started row without a queue position (`:161-165`), and shows elapsed only for running/asking (`:205`), computed from `runStartedAt ?? slotGrantedAt ?? startedAt` (`:117`).
- `RosterRow({ sessionId, view, compact })` (`RosterRow.tsx:349`) draws the chat-card row. `RosterView.key` is required (`:105`), `type` seeds the avatar. The compact branch (`:355-379`) keeps title (`data-testid="roster-row-title"`), `bg-` id, pill and Open `shrink-0` and shows `[task, activity].join(" · ")`; the id shows when `view.bgId !== view.title` (`:352`). Open is the new-window icon link (`:247-255`); without `view.openAgentId` it is disabled, titled `rowNotLoaded`, aria-label `rowOpenNotLoaded` (`OpenControl`, `:242-272`). `resolveOpenAgent` implements the roster Open rule (`:154-173`). `ComposerDockRow`'s elapsed leaf `DockRowElapsed` / `formatElapsed` is private (`packages/dashboard-plugin-runtime/src/ComposerDockRow.tsx:54-77`).
- `LIVE_STATE` (`AgentControlRenderer.tsx:155-162`, 6 entries) translates `BackgroundRowState` to `RosterState`; `agentView` (`:181-230`) builds chat rows from a call's snapshot record plus live state.
- `sub.backgroundId` is set only by question/answer frames (`sessionEventReducer.ts:235,249`) and registry snapshots (`toolRowFinalizer.ts:537-547`); the bridge publishes a spawn-time quiet snapshot to link it (`packages/subagents-plugin/src/bridge/index.ts:303-322`). `asking` can be set without question text (`sessionEventReducer.ts:230-234`).
- Lane bodies cap at 200px and scroll (`LANE_BODY`, `packages/client/src/components/chat/ComposerDock.tsx:92`). `ComposerDockRow` enforces the action target floor with a private `ACTION_TARGETS` array joined to a class string (`packages/dashboard-plugin-runtime/src/ComposerDockRow.tsx:45-51`), applied to its actions span (`:124-129`).
- `packages/subagents-plugin/src/__tests__/i18n-dock-completeness.test.ts` checks that every `t("dock…")` key in `client/SubagentDockGroup.tsx` exists in both plugin locales (zh-CN, hu).
- `packages/subagents-plugin/src/client/__tests__/BackgroundAgentRow.test.tsx` holds the component tests (`#E14`, `:58`, incl. the not-yet-started asking case at `:103`), the dock-groups describe (`#E15`, `:108`: pinning plus a background-row title check at `:133`) and a dock-vs-chat test asserting the dock shows no `bg-` id (`#E32`, `:162`). `packages/subagents-plugin/src/client/__tests__/SubagentDockGroup.test.tsx` reads background rows through `composer-dock-row-*` test ids in `#E5` (`:246-251`), `#F3` (`:347-351`), `#F1/#F2/#X1` (`:454-491`) and the background cases of `#E31/#E32` (`:502-537`).
- The full-screen subagent view does not render the pending question (no `asking` read in `SubagentDetailView.tsx` / `SubagentDetailPage.tsx`).
- Playwright: `tests/e2e/background-subagents.spec.ts` finds foreground AND background dock rows through one helper on `composer-dock-row` (`:59-60`), checks the stream is not inside the row (`:134`), the fg/bg row order (`:154`), Stop by `/^Stop subagent /` (`:132,200,380`) and pinning via `background-asking-pinned` + `background-agent-row` (`:257-259`); `tests/e2e/subagent-queue-stop.spec.ts:264,272` reads `Stopping…` from `composer-dock-row-meta`; `tests/e2e/subagent-windowed-replay-carry.spec.ts:103` finds the row by `composer-dock-row`.

The accepted mock (`mockups/2026-12-07-bg-subagent-dock-repro`, frames 1–2) is the visual contract. Deliberate deviations from it are listed in D8.

## Goals / Non-Goals

Goals: one row grammar for a background agent in chat and dock; no phone overlap; code changes stay in the plugin.
Non-goals (design-level): no change to the claim contract, summary mode, stop protocol, foreground rows, or `AgentControlRenderer` behaviour.

## Decisions

### D1. The dock composes the roster row + dock-owned controls; no actions slot on `RosterRow` (durable)

Context: the chat-card roster row (from `add-designed-subagent-cards`) has no Stop and no timer; the dock needs both. Choice: a plugin-local `DockRosterRow` (new module `packages/subagents-plugin/src/client/DockRosterRow.tsx`, inside the host build's `@source` path) takes the subagent itself (not only the view, so `agentId` and `stoppable` reach the controls) and wraps `RosterRow` and a sibling `DockRowControls` leaf in one element `data-testid="background-dock-row"` with `data-state` (the row + its controls, the e2e/test handle). `DockRowControls`: elapsed (running/asking only, from `runStartedAt ?? slotGrantedAt ?? startedAt`, not in a live region, formatted by a plugin copy of `formatElapsed` pinned like D7), stop feedback text from `stopMeta` (`data-testid="background-dock-row-stop-feedback"`), and Stop (only when `stoppable === true`) reading `Stop` with the existing accessible names `dockStopNamed` / `dockRemoveFromQueueNamed`. Compact rows sit in a `flex flex-wrap` line: the row takes `flex-[1_1_18rem] min-w-0 overflow-hidden`, the controls `ml-auto shrink-0`; when they do not fit (phone lanes are below 18rem + controls) the controls wrap to their own right-aligned line, so phone compact rows take two lines, as in the mock. The full asking row puts the controls on a right-aligned line under the callout. Rejected: an `actions` slot on `RosterRow` shared with the chat cards — cleaner long-term but changes the row for every chat surface and was not chosen in the accepted mock; it stays possible later without undoing this.

### D2. Mapping

Move `LIVE_STATE` unchanged into `BackgroundAgentRow.tsx` (next to `BackgroundRowState`, which it maps) and import it in `AgentControlRenderer.tsx` and the dock, so the dock claim does not import the chat renderer. `dockRosterView(sub, subagents)` builds from `v = viewOfSubagent(sub)`: `key = sub.id`, `title = v.title`, `type = sub.type`, `task = v.task`, `state = LIVE_STATE[v.state]`, `bgId = sub.backgroundId` (absent until linked → no id); running `activity = v.latest`; queued `activity = "#n in queue"` when `v.queuePos`, else `pending` (keeps `composer-dock` "Not-yet-started subagent is marked"), and `openDisabledReason` "Waiting for a slot" (i18n `dockQueuedOpenReason`); asking `question = { id: asking.questionId, text: asking.question }`; non-queued `openAgentId = resolveOpenAgent(subagents, { agentId: sub.id, bgId: sub.backgroundId })`.

### D3. Stated disabled reason for Open

Additive optional `RosterView.openDisabledReason`: when set, `OpenControl` renders Open disabled whatever `openAgentId` holds, titled with the reason, aria-label from a new i18n key `rowOpenDisabledReason` ("Open subagent {name}: {reason}"); absent keeps today's behaviour. MODIFIED `agent-control-rendering` delta authorises it.

### D4. Inert hooks on `RosterRow`; phone rules on the dock wrapper only

`RosterRow` gains inert attributes: `data-roster-id` on both id spans, `data-roster-title` on both title spans, `data-roster-question` on the callout text node (`RosterRow.tsx:434`, not the callout wrapper, so the "Asks the parent" header is never clamped). Only the dock wrapper targets them (each utility carries the arbitrary variant, e.g. `[&_[data-roster-title]]:min-w-0 [&_[data-roster-title]]:shrink [&_[data-roster-title]]:truncate`): the title truncates at every width, so a long name ends in an ellipsis and Open stays visible even in a narrow desktop lane; at `max-md` (the plugin already uses `max-md:`, `AgentControlRenderer.tsx:597`, `SubagentDockGroup.tsx:132`) `max-md:[&_[data-roster-id]]:hidden`. Asking rows are pinned with `md:sticky md:top-0 md:z-[1] bg-[var(--bg-secondary)]` (today's z-index and opaque background kept); the pinned wrapper must not sit inside an `overflow-hidden` ancestor (it becomes the scroll container and kills `sticky`); use `overflow-clip` where clipping is needed (found in the mock).

### D5. Phone question clamp + toggle, rendered only when it clamps

At `max-md` the asking wrapper applies `line-clamp-2` to `[data-roster-question]` while collapsed. A dock-owned toggle (`aria-expanded`, i18n `dockShowFullQuestion` / `dockShowLess`) renders while the clamped question overflows (`scrollHeight > clientHeight`) OR while expanded, so "Show less" stays reachable; it never shows for a short question, a missing text, or on a wide screen (no clamp, no overflow). Overflow is re-measured when the text node mounts or its text changes (effect keyed on the question text) and on resize (`ResizeObserver`). No CSS hiding is involved, which avoids the target-floor `inline-flex` beating a `md:hidden` (D7). The toggle exists because Open does not show the question (Context).

### D6. Remove the `BackgroundAgentRow` component, keep its module and re-home its tests

Delete the component; keep the helpers. The file keeps its name (renaming churns every importer); its header says it holds the background row helpers. Tests: in `BackgroundAgentRow.test.tsx` delete `#E14` (incl. `:103`), move the `#E15` describe (pinning rewritten for `md:sticky` + asking-first, `:133` rewritten for the roster title) into `SubagentDockGroup.test.tsx`, rewrite `#E32` to the new rule (same `bg-` id on a wide screen); in `SubagentDockGroup.test.tsx` rewrite the background-row reads of `#E5`, `#F3`, `#F1/#F2/#X1` and `#E31/#E32` from `composer-dock-row-*` to `background-dock-row` / roster test ids, keeping each intent. Deleting the component also removes its now-unused locals and imports (`OPEN_CLASS`, `rowIcon`, `stateMeta`, `formatRowDuration`, `BackgroundAgentRowProps`, …), checked by `npm run quality:changed`. Update the `RosterRow.tsx:3` and `SubagentDockGroup.tsx:19-21` headers.

### D7. Action target floor without `ComposerDockRow`

`RosterRow`'s Open is `p-0.5` (`RosterRow.tsx:239-240`) around a 0.55 icon (`:254,267`), below the dock floor. The dock row wrapper applies a plugin-local `DOCK_ACTION_TARGETS` holding the same class strings as `ComposerDockRow`'s `ACTION_TARGETS` (`button`, `a`, `[role=button]` selectors, centring). It is applied at the row wrapper, not an actions span, because Open lives inside `RosterRow`; in a dock row the only interactive descendants are Open, Stop and the toggle (no outcome block, no title button). A source-pin test extracts the quoted strings of the `ACTION_TARGETS` array literal from `ComposerDockRow.tsx` and compares them to the plugin copy. The `dashboard-shell-slots` delta widens the requirement to own-grammar rows.

### D8. Deliberate deviations from the mock

- Queued Open title "Waiting for a slot" (mock: "Not loaded in this view"; the mock cannot change `RosterRow`).
- Open uses the roster rule (`resolveOpenAgent`) instead of the mock's direct agent id; it can only disable Open when two subagents share one `bg-` id.
- Question toggle only while the question is clamped and overflowing, or expanded (mock: every phone asking row).
- Long names end in an ellipsis at every width with Open kept visible (mock: compact title `shrink-0`, clipped by the wrapper).

## Seams under test

- `BackgroundSubagentDockGroup` rendered with a `useSessionPluginState` provider (existing `SubagentDockGroup.test.tsx` harness): catches row grammar, queued/asking/unlinked variants, controls, labels and accessible names, elapsed guard, ordering, pin classes, target-floor classes, Open resolution and disabled reason, stop wiring; misses real CSS layout (jsdom has no layout, so overflow-driven toggle needs a stubbed measurement).
- `RosterRow` + chat-card renderers (existing `RosterRow`, `AgentControlRenderer`, `SubagentEntryCards` tests): catches that `openDisabledReason` and the data hooks change nothing for chat cards; misses dock composition.
- Plugin i18n completeness test (existing `i18n-dock-completeness.test.ts`, extended to the new dock module and the new keys): catches a key missing from a locale.
- Source-pin tests (new seam, existing `@structural-pin` convention as in `SubagentDockGroup.test.tsx:400-410`; confirmed by the owner 2026-12-07): read `ComposerDockRow.tsx` and the plugin copies as text; catches drift of the copied `ACTION_TARGETS` classes and `formatElapsed` body; misses rendering.
- Playwright dock specs (existing `tests/e2e/background-subagents.spec.ts`, docker harness) at desktop and a 375 px viewport: catches the wrap/no-overlap, unpinned-on-phone, hidden id, ellipsis, toggle and 44 px targets that jsdom cannot measure; slow and opt-in.

## Risks / Trade-offs

- [`max-md` is viewport-based, not lane-width-based] → a narrow split pane on desktop keeps the id and pinning; the D1 wrap still prevents overlap at any width.
- [Wide screen: pinned asking rows show the whole question, so 2+ long questions can fill the 200px lane and running rows scroll under them (mock frame 6)] → accepted by the owner 2026-12-07 (option 1A over clamping or capping, mock frames 7–8); revisit if it bites.
- [Phone compact rows take two lines (row + controls, 44 px targets)] → about 2 rows fit the 200px lane before it scrolls; accepted in the mock.
- [Background rows are currently missing from the live dock (separate bug)] → this change cannot be verified live until that fix lands; verify in jsdom, the mock and the docker harness.

## Migration Plan

Plugin client only; ships with the next build. Rollback = revert the commit.
