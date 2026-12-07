# Proposal: dock-background-roster-rows

## Why

Since `add-designed-subagent-cards` (#1259) the plugin's chat cards (`AgentControl`, `subagents:run`, `subagents:mail`) draw every background subagent with the roster row (`RosterRow`): avatar, title, mono `bg-` id, status pill, task, live activity and a question callout. The composer dock still draws the same agents with the older `BackgroundAgentRow` (state icon, name, task, one truncated latest line). One agent therefore looks different in the chat and in the dock, and an asking agent's question is cut to one line in the dock. The owner approved a mock in which the dock adopts the roster grammar (decision 2026-12-07, after a phone fix).

## What Changes

- **Background dock rows use the roster row.** `BackgroundSubagentDockGroup` (the `composer-dock-process-group` claim for background subagents) renders each live background subagent as a `RosterRow`, not a `BackgroundAgentRow`:
  - running: the one-line compact roster row (avatar, title, `bg-` id when linked, Running pill, `task · activity`, Open);
  - queued: compact row with a Queued pill and `task · #n in queue` when the position is known; Open disabled and titled "Waiting for a slot";
  - asking: the full roster row with the "Asks the parent" callout carrying the question id and question text (when known).
- **Open follows the roster rule.** Dock rows resolve Open with the same rule as chat-card rows; Open is the roster row's new-window icon link (the old "no new-window icon" dock rule is dropped).
- **The dock keeps its own controls.** Elapsed time (running and asking) and Stop (still reading `Stop`, accessible names `Stop subagent {name}` / `Remove subagent {name} from queue`) stay, rendered by the dock group next to the compact row and under the callout of the full row. `RosterRow` itself gains no Stop and no timer.
- **Target sizes kept.** Open, Stop and the phone question toggle meet the dock's action floor (24×24 px, 44×44 at phone width), as `ComposerDockRow` rows do.
- **Asking rows stay first and pinned** at the top of the background group while the lane scrolls (wide screens), as today.
- **Phone (`max-md`) layout:**
  - no mono `bg-` id, so the title is not truncated;
  - elapsed + Stop wrap to their own right-aligned line under a compact row instead of overlapping its status pill;
  - a name too long for the line ends in an ellipsis while Open stays reachable;
  - the asking row is not pinned and a question over 2 lines clamps with a "Show full question" / "Show less" toggle, so the 200px lane cap never fills with one asking row and hides every other row. (The full-screen subagent view does not show the question, so the toggle is the in-dock way to read it all.)
- **Unchanged:** the group's summary (`N background subagent(s)`), the lane, the claim contract, foreground subagent rows (`SubagentDockGroup`), the chat cards, and the `BackgroundAgentRow.tsx` helpers still used by the chat cards (`typeLabel`, `viewOfSubagent`, `BackgroundRowState`).
- Mockup: mockups/2026-12-07-bg-subagent-dock-repro (in this change) — frames 1–2 are the accepted design (desktop and phone), frames 3–5 are the render-vs-data bisect kept as evidence for the out-of-scope bug below, frames 6–10 are the decision options (1A and 2A chosen).

### Non-goals

- **Background rows missing from the live dock.** While designing this, background rows stopped showing in the live dashboard. The mock's frames 3–5 show the real dock renders them from correct reducer state, so the fault is upstream (bridge → server → shell reducer wiring). It needs its own change (not yet created); this change does not touch it.
- **Foreground subagent rows** keep `SubagentDockGroup`'s current row; moving them to the roster grammar was raised and not decided.
- **An actions slot on `RosterRow`** (shared Stop/elapsed for dock and chat) was raised as an alternative; the approved mock keeps the controls beside the row instead.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `background-subagent-display`: the dock row content requirement changes from the icon + latest-line row to the roster row (compact for running/queued, full with callout for asking) plus dock-owned elapsed and Stop; the asking-row pinning requirement is limited to wide screens; a new requirement adds the phone rules (no `bg-` id, wrapped controls, unpinned 2-line question with a toggle).
- `agent-control-rendering`: "Subagent rows open the subagent only when it is loaded" lets a roster row state its own disabled-Open reason (the queued dock row's "Waiting for a slot"); chat cards keep "Not loaded in this view".
- `dashboard-shell-slots`: "Process group rows use the dock row primitive" requires contributions to render rows with `ComposerDockRow`; it now also allows a contribution's own row grammar when every action keeps the same target floor (24×24 px, 44×44 at phone width) and elapsed time stays out of live regions. Spec-only; no runtime code changes.

## Impact

- `packages/subagents-plugin/src/client/SubagentDockGroup.tsx`: the background branch of `useDockGroup` renders the roster row + dock controls; header comment updated.
- New plugin module for `DockRosterRow` / `DockRowControls` / `dockRosterView`.
- `packages/subagents-plugin/src/client/RosterRow.tsx`: additive only, chat cards unchanged — optional `RosterView.openDisabledReason` (+ i18n key) and inert `data-roster-id` / `data-roster-title` / `data-roster-question` hooks.
- `packages/subagents-plugin/src/client/AgentControlRenderer.tsx`: imports `LIVE_STATE` from `BackgroundAgentRow.tsx` (moved there unchanged); no behaviour change.
- `packages/subagents-plugin/src/client/BackgroundAgentRow.tsx`: the dock-only `BackgroundAgentRow` component is removed, `LIVE_STATE` moves in; its component tests are deleted, the pinning test moves to `SubagentDockGroup.test.tsx`, the dock-vs-chat test is rewritten to the new rule.
- `packages/subagents-plugin/src/i18n.ts` + `src/__tests__/i18n-dock-completeness.test.ts`: new keys in both locales (zh-CN, hu); the completeness scan covers the new dock module and the new keys.
- Tests: subagents-plugin client tests (`SubagentDockGroup`, `BackgroundAgentRow`, `RosterRow`); Playwright specs that locate background dock rows by `ComposerDockRow` test ids (`tests/e2e/background-subagents.spec.ts`, `subagent-queue-stop.spec.ts`, `subagent-windowed-replay-carry.spec.ts`).
- Sequencing (owner decision 2026-12-07, option 2A): lands in this repo before the `externalize-flows-and-subagents` relocation. That change now declares `blocked_by: dock-background-roster-rows` and REMOVES the ADDED phone requirement in its `background-subagent-display` delta, carrying this change's requirement text to `pi-dashboard-subagents`.
- Wide-screen asking rows keep the whole question and stay pinned even when 2+ long questions fill the lane (owner decision 2026-12-07, option 1A; mock frames 6–8).
- Plugin-only code. No core package (`client`, `server`, `shared`, `extension`, `dashboard-plugin-runtime`), protocol or producer change.

## Discipline Skills

None apply: plugin-only presentational change; no auth, new untrusted-input parsing (question text keeps its existing plain-text rendering), endpoint, latency budget or irreversible step.
