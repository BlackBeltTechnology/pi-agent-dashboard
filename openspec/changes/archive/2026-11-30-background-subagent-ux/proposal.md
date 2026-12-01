# Proposal

## Why

Background subagents outgrew the dashboard's view of them.

- **The asking state is missing.** The bridge does not forward `idle`, `question`, `answer`, `steer` or `disposed`. The dashboard cannot show an agent that waits for an answer, which is the one state that needs the user.
- **Ghost rows.** The registry is reconciled only when the bridge initializes, so a row whose end frame was lost spins until the next reload.
- **AgentControl and the producer's chat entries are raw text.** An `AgentControl` result is a generic tool row of text. The `subagents:mail` push and every `subagents:run` entry render through the generic custom-entry card, either as raw text addressed to the model or as raw fields.
- **Two different detail views.** The dock's Open goes to the full-screen page, while the chat card's Open shows a 70vh dialog with the same content.

## What Changes

- **Asking state (plugin bridge + reducer).** The bridge additionally forwards `subagents:question` and `subagents:answer` as ordered streams, so a background row shows when its agent waits for an answer. A question that arrives after the row ended is ignored, and any end clears it.
- **Steered runs move to a follow-up.** Showing a steered run 2 live (instead of "Completed") needs an order-aware design across the reducer and the plugin server. It is planned as its own change, `subagent-multi-run-liveness`.
- **Quiet-row reconcile.** A live background agent with no frame for 30 s triggers a `subagents:list` query, in addition to the existing bridge-ready reconcile. It costs at most one query per 30 s per session, applies only the statuses the answer lists, and never ends a row by absence. A `steer` answered `not_alive` triggers the same query. Snapshot entries add the `bg-` id and the parsed question.
- **One row for a background agent, everywhere.**
  - The row is built from `ComposerDockRow` with one latest line. Its icon shows the state: tray while running, `?` when asking (with the question), a tick when finished, a stop mark when stopped, a red mark when failed (with the error line).
  - The dock's background rows lose the `type · N steps` meta and the new-window icon.
  - A row that needs the user (asking) comes first and stays pinned at the top of the background group while the lane scrolls.
  - The full Agent card stays only for foreground `Agent` calls.
- **AgentControl renderer (plugin `tool-renderer` claim for `AgentControl`).**
  - One row per agent the call names, read from the tool's `details`. A call without ids covers all agents.
  - Order: asking, then finished, then running.
  - Running agents collapse to one line each, capped at 5, with "N more running · Show all".
  - The header shows the action, the elapsed time and a summary such as "1 asking · 1 done · 22 running".
  - "Stop all running" asks for confirmation before it stops anything.
- **Producer chat entries (plugin `custom-entry-renderer` claims).**
  - `subagents:mail` renders as "Background subagent updates · N events" followed by one row per event, parsed from the producer's line format. A body that does not parse falls back to the generic card.
  - `subagents:run` renders as one row per run end.
- **One full-screen detail page.**
  - The chat card's Open navigates to `/session/:sessionId/subagent/:agentId`, the same page the dock opens. The 70vh card dialog is removed.
  - Identifiers that still say "popout" are renamed (`onOpenPopout`, `canPopout`, `mode="popout"`, `SubagentPopoutPage`, `SubagentPopoutClaim`, the `agentPopout` i18n key). The old exported names and the `"popout"` mode stay one release as deprecated aliases. The route path is unchanged.
- **Producer stays read-only.** Every change is in `packages/subagents-plugin/`. The plugin consumes producer events and fields that already exist (`pi-dashboard-subagents` 0.8.x).
- Mockup: mockups/2026-11-30-agent-control-ux (in this change). Its frames "Subagent states", "Bug repro" and the detail page's run-2 Proposed pane illustrate the follow-up `subagent-multi-run-liveness`, not this change.

## Capabilities

### New Capabilities

- `subagent-run-lifecycle`: the run state of a background subagent; this change adds the asking state from the forwarded question and answer channels (the follow-up adds steered runs).
- `agent-control-rendering`: how an `AgentControl` tool result renders in chat (rows scoped to the named agents, ordering, cap, Stop all).
- `subagent-chat-entries`: how the producer's `subagents:mail` and `subagents:run` chat entries render.

### Modified Capabilities

- `background-subagent-display`: background row content, state icons, the latest line, pinning asking rows in the background group, and dropping `type · N steps` (also in the started-frame-only scenario).
- `subagent-liveness-reconcile`: adds the quiet-row reconcile on top of the bridge-ready reconcile.
- `subagent-popout-view`: every Open (dock and chat card) reaches the full-screen page; the registration and chrome wording drop "popout".
- `subagent-live-detail-reliability`: the inspector no longer includes a card dialog.
- `agent-tool-rendering`: the card's detail affordance navigates to the page instead of opening a dialog.
- `subagents-plugin-state`: the overlay claim is renamed `SubagentDetailClaim`.
- `url-routing`: the App.tsx import ban names the renamed page and claim.
- `subagent-queue-state`: Open (the detail page) is disabled while queued; wording only.

## Impact

- **Code:** `packages/subagents-plugin/src/` (bridge channels, `sessionEventReducer.ts`, `subagent-types.ts`, `SubagentDockGroup.tsx`, `AgentToolRenderer.tsx`, `SubagentDetailView.tsx`, `SubagentPopoutPage.tsx`, `SubagentPopoutClaim.tsx`, new AgentControl and chat-entry renderers, `i18n.ts`, `package.json` claims).
- **Core:** no hand-written core change. The plugin uses the existing `tool-renderer`, `custom-entry-renderer`, `composer-dock-process-group` and `shell-overlay-route` slots. The rename regenerates the committed `packages/client/src/generated/plugin-registry.tsx` and updates a runtime test, a settings baseline and a kb eval fixture that name the old identifiers.
- **Wire:** two more forwarded channels (`question`, `answer`), owned by the subagents plugin. There is no producer change.
- **Tests:**
  - Plugin unit tests (reducer, bridge, dock group, renderers).
  - The `tests/e2e/background-subagents.spec.ts` family.

## Discipline Skills

- `doubt-driven-review`: the quiet-reconcile rules change a cross-boundary state contract (reconcile verdicts, bridge lifecycle).
- `security-hardening`: parsing producer-authored `subagents:mail` text, which is untrusted input. It renders as text only.
- `performance-optimization`: rows and renderers with up to about 29 agents; the quiet-row reconcile cadence.
- `observability-instrumentation`: the new periodic reconcile job.
- `systematic-debugging`: if a bug surfaces mid-implementation.
