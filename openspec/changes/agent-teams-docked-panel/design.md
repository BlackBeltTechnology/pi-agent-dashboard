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
- **Drill-down Phase A reuses the `MinimalChatView` adapter pattern.** Session-backed: transcript from the member's session events in the store; in-process: subagent history by `childAgentId`. One-liner: same data the route's members rows already link to.
- **Phase B live pane = member session mounted via the existing chat-embed seam inside the split workspace, as a new `chat` secondary pane type.** (durable) Hard to reverse because it adds a pane kind to `SplitWorkspace` state persistence. Alternative rejected: modal chat (loses side-by-side, the whole point). Gated behind its own task group and `doubt-driven-review`; Phase A ships without it.
- **Sidebar = TEAM card section, teammates folded (C2, accepted mock).** (durable) Uses the existing `cardSections` + slot claim path (FLOWS precedent), so the real `SessionCard` renders the subcard. Teammate cards are hidden by a host filter on the team plugin-ref when the lead is listed; lead absent => teammate card stays. Rejected: strip under the card (reads as a separate box), nested group of real cards (still tall). Seam found by the 6.1 spike: no hide-by-plugin-ref seam exists, so a small generic one is added (next decision). Fallback if it is rejected in review: C1.
- **Fold seam = `foldedUnder` session field, modelled on `backgroundRun` (spike 6.1, durable).** Core gets an optional typed `DashboardSession.foldedUnder?: string` (parent session id), filed by the spawning plugin in its `pluginRef` like `backgroundRun` (restored by `sessionFromMeta`), plus one pure client step after `filterSessions`: a session whose `foldedUnder` parent is in the listed set is not a card. Parent absent => the card stays (spec scenario). The team plugin files `foldedUnder = <lead session id>` at teammate spawn through its spawn contributor. Rejected: reuse `backgroundRun: hidden` (unconditional: hides a teammate whose lead is absent; also drops it from `filterSessions` callers that route questions, `route-question.ts`, `review-entries.ts`, so a teammate's question would stop surfacing); hard-coding the `agent-teams` ref in core (breaks the plugin-boundary allowlist). Search runs before the fold, so a query that matches a teammate shows its card. Attention is rolled up by the team plugin into the lead card (task 6.3).
- **Badge click behaviour is decided in the claim**, not in core: it expands the panel if docked, else `Link` to the route.

## Risks / Trade-offs

- [Two sticky panels (flows + team) squeeze the transcript] → rely on the shrinkable row (scrolls internally, bound 0); panel caps its own member list with internal scroll; collapse state helps.
- [Panel re-renders on every frame] → feeder already pushes only the newest frame; memoize member rows; compact rows only render status + task.
- [Teammate session without resolvable lead frames] → panel shows the explicit "team unavailable" state used by the route, never blank.
- [Phase B enlarges core split state] → separate task group, persisted state versioned/ignored when unknown, closing restores single chat.
- [Duplicated UI with the route] → shared view-model hook; route keeps the full board/log.

## Migration Plan

Additive. Client-only for Phase A: add claims to the plugin manifest, ship with the plugin. No data migration. Rollback: remove the two claims; badge falls back to its route link; route unchanged. Phase B: rollback by removing the secondary pane type; unknown persisted pane state is ignored.

## Seams under test

- `TeamPanel` rendered via its `content-header-sticky` claim with a scripted team-frame store (existing `team-view-harness` fake server): catches gating, states, collapse persistence; misses real pane height budgeting.
- Chip claim (`composer-context-group`) + panel together: catches toggle/`aria-expanded` sync; misses visual placement.
- `isTeamSession` / badge claim: existing seam; catches badge activation behaviour per viewport.
- Member drill-down adapter (props → `MinimalChatViewProps`): pure mapping, catches empty/in-process/session-backed cases.
- Chat-pane height budget with both sticky claims (new): one layout test using the real pane, catches clipping of the composer; misses other plugins' panels.
- Split workspace secondary chat pane (new, Phase B): reason - no existing seam mounts a second chat; catches open/close/restore; misses member-session lifecycle.

## Open Questions

- Stack order when flows and team both claim `content-header-sticky` (by plugin priority vs. insertion)? Verify during implementation what the slot does today; either result satisfies the specs.
- Should the chip also show pending plan-approval / unread mail counts? Deferrable polish; no spec impact.
