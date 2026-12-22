# Design

## Context

See proposal.md - Why. Current state that shapes the approach:

- `agent-teams-plugin` registers the Team view as a lazy `shell-overlay-route` (`/session/:sessionId/team`), a `session-card-badge` (`TeamBadge`), `custom-entry-renderer` mail cards and `tool-renderer` cards. Live state reaches the view through `TeamsFeeder` (lead frames: prop → `leadSessionId` lookup → snapshot → route session) and `TEAMS_API`.
- pi-flows (`packages/flows-plugin`) is the precedent: `content-header-sticky` → `FlowDashboard`, `composer-context-group` → chip, agent card → `FlowAgentDetail`, a thin adapter over `MinimalChatView` fed by `detailHistory`. Read-only, no composer.
- The chat pane budgets height per row (`split-editor-workspace` spec): `content-header-sticky` is a **shrinkable** row that owns a scrollport, lower bound 0; fixed rows never shrink. A panel inside that row inherits correct deficit sharing and cannot clip the composer.
- The split workspace today is `chat | editor` (`SplitWorkspace`, `LayoutModeSwitch`). It has no "second chat" pane.

## Goals / Non-Goals

**Goals:**
- Reuse existing slots and the flows pattern; no core change for Phase A.
- The docked panel and the route render the same data through the same hooks, with no duplicated state logic.
- Plugin removable: absent plugin ⇒ no panel, no chip, no empty band.

**Non-Goals:**
- No change to team core, mail, hooks, plan approval or REST.
- No live chat for in-process members (no session exists).
- No multi-pane grid of N member chats.
- No new `content-header-sticky` ordering API in core.

## Decisions

- **Panel = `content-header-sticky` claim, not a new shell region.** (durable) The slot already has the shrink/scroll contract and a precedent consumer; a new region would need its own budget rules in the pane. Rejected: a right-hand side column (needs core layout work and breaks narrow panes).
- **Share one view-model with the route.** Extract the member/header derivation from `TeamHeader`/members grid into a hook used by both panel and route; panel is the compact renderer. One-liner: avoids two sources of truth for lifecycle/counts.
- **Chip toggles panel; collapse state in `localStorage` keyed by session id.** Same mechanism flows uses for its panel; no server persistence.
- **Desktop vs narrow decided by the existing chat-pane width/viewport hook, not a new breakpoint.** On narrow, the panel claim returns `null` and chip/badge navigate to the route.
- **Drill-down = `content-view` claim (one-active, module-state predicate, blackhole precedent).** The view renders the compact panel on top and the member's `MinimalChatView` below. Difference from the mock: the session header and the lead composer are not on screen while the drill-down is open, because a plugin cannot replace only the transcript row without a core change; Back restores them and the draft survives. On phones the host mounts no `content-view`, so members open by route.
- **Drill-down Phase A reuses the `MinimalChatView` adapter pattern.** Session-backed: transcript from the member's session events in the store; in-process: subagent history by `childAgentId`. One-liner: same data the route's members rows already link to.
- **Phase B live pane = `team-chat:<memberSessionId>` tab on the existing `editor-pane-tab` slot, body = host primitive `ui:chat-view`.** (durable) Decided in the 8.1 review: the split workspace already mounts plugin-owned tabs beside the chat, persists and restores them, and shows a placeholder for an unknown prefix, so no new pane kind and no new persisted state are needed. Rejected: a `chat` secondary pane kind in `SplitState` (irreversible state shape for something the slot already does); modal chat (loses side-by-side).
- **Sidebar = TEAM card section, teammates folded (C2, accepted mock).** (durable) Uses the existing `cardSections` + slot claim path (FLOWS precedent), so the real `SessionCard` renders the subcard. Teammate cards are hidden by a host filter on the team plugin-ref when the lead is listed; lead absent => teammate card stays. Rejected: strip under the card (reads as a separate box), nested group of real cards (still tall). Seam found by the 6.1 spike: no hide-by-plugin-ref seam exists, so a small generic one is added (next decision). Fallback if it is rejected in review: C1.
- **Fold seam = `foldedUnder: { sessionId, sectionId } | null` session field (spike 6.1, revised by the 6.4 review, durable).** Core gets one optional typed field: the parent session and the declared card section that stands in for the folded card. Filed by the spawning plugin in its `pluginRef` like `backgroundRun`; persisted and restored by `sessionToMeta` / `sessionFromMeta`. The team plugin files `{ <lead id>, "team" }` at teammate spawn and clears it (`null`) when the team closes. The client folds a card only while the parent card really renders that section: parent listed, not itself folded, not ended under a live child, section declared by an enabled plugin with a claim that matches the parent, and visible in the card-section settings. Any other case shows the card, so a teammate can never become unreachable. The fold is off on phones (the phone card has no subcards) and while a search, tag or folder filter is active. It is applied when cards are rendered, not before grouping, so folder status, attention, selection and drag order still see every session. Rejected: reuse `backgroundRun: hidden` (unconditional: hides a teammate whose lead is absent; also drops it from `filterSessions` callers that route questions, so a teammate's question would stop surfacing); hard-coding the `agent-teams` ref in core (breaks the plugin-boundary allowlist).
- **Badge click behaviour is decided in the claim**, not in core: it expands the panel if docked, else `Link` to the route.

## Review notes

`doubt-driven-review` by an independent model (Gemini), before any fold or live-pane code. Verdict on both: stands with changes.

Fold seam (task 6.4):
- Folded cards were unreachable when the lead card shows no TEAM section (phone, Focus mode, section switched off, plugin disabled, team closed) -> fold only while the parent card renders the section.
- Folding before the tag / folder filters hid matching teammates -> fold is off while any filter is active.
- "Show N ended" counted folded ended teammates; folder status, attention peek and the selected-folder rule lost them -> fold at card render, subtract folded ended cards from the count.
- Seeking to a folded session must not change the selection -> only the revealed card is the parent's, the chat stays on the teammate.
- Accepted: the ref registry gives a key to the first plugin that files it, so a second plugin cannot file `foldedUnder` today (same limit as `backgroundRun`). Lift it when a second consumer exists.

Live pane (task 8.1):
- Closing the last tab keeps the split open by spec (`internal-monaco-editor-pane`) -> the pane's own Close control asks the host to collapse the split when no tab is left; the tab-strip close keeps the existing rule.
- `ui:chat-view` dropped interactive prompts, history gaps and Stop for a session that is not selected -> it reads the shell's session state when present, and wires respond and abort.
- Subscribe must repeat after a reconnect -> keyed on the connection status.
- Tablet widths replace the chat instead of splitting -> "Open as chat" navigates below 1024 px.
- Tab switch lost the composer draft; composer popovers clipped in the editor pane -> draft kept per session, popover boundary added.
- Accepted: opened while the editor fills the whole area, the pane opens there; the existing CHAT tab restores the split.

## Risks / Trade-offs

- [Two sticky panels (flows + team) squeeze the transcript] → rely on the shrinkable row (scrolls internally, bound 0); panel caps its own member list with internal scroll; collapse state helps.
- [Panel re-renders on every frame] → feeder already pushes only the newest frame; memoize member rows; compact rows only render status + task.
- [Teammate session without resolvable lead frames] → panel shows the explicit "team unavailable" state used by the route, never blank.
- [Phase B touches the shared `ui:chat-view` primitive] → no plugin used it before this change; without a shell state it keeps folding the event stream (standalone embed).
- [Duplicated UI with the route] → shared view-model hook; route keeps the full board/log.

## Migration Plan

Additive. Client-only for Phase A: add claims to the plugin manifest, ship with the plugin. No data migration. Rollback: remove the two claims; badge falls back to its route link; route unchanged. Phase B: rollback by removing the `editor-pane-tab` claim; a persisted `team-chat:` tab then shows the existing "Tab unavailable" placeholder. `foldedUnder` left on sessions is ignored once no plugin declares the section.

## Seams under test

- `TeamPanel` rendered via its `content-header-sticky` claim with a scripted team-frame store (existing `team-view-harness` fake server): catches gating, states, collapse persistence; misses real pane height budgeting.
- Chip claim (`composer-context-group`) + panel together: catches toggle/`aria-expanded` sync; misses visual placement.
- `isTeamSession` / badge claim: existing seam; catches badge activation behaviour per viewport.
- Member drill-down adapter (props → `MinimalChatViewProps`): pure mapping, catches empty/in-process/session-backed cases.
- Chat-pane height budget with both sticky claims (new): one layout test using the real pane, catches clipping of the composer; misses other plugins' panels.
- `editor-pane-tab` claim + `ui:chat-view` (existing slot, Phase B): catches open/close/restore and prompt/abort wiring for a non-selected session; misses member-session lifecycle.

## Open Questions

- Resolved (task 4.1): the slot orders claims by `(priority, pluginId)`. Both plugins use priority 100, so the team panel (`agent-teams`) sits above the flows panel. Both have their own collapse control and stay reachable by scrolling the row; no priority change needed (task 4.2).
- Should the chip also show pending plan-approval / unread mail counts? Deferrable polish; no spec impact.
