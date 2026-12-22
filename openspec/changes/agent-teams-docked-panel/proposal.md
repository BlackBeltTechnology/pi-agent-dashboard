## Why

The Agent Teams view (`/session/:sessionId/team`, `shell-overlay-route`, `presentation: "content"`) **replaces** the chat. To see the team you leave the lead's conversation; you cannot watch the lead and the members together. Team work is parallel and conversational (lead delegates, members reply by mail), the same shape as pi-flows.

pi-flows already solves this without leaving the chat: `FlowDashboard` is a `content-header-sticky` claim (panel pinned above the chat), a `composer-context-group` chip controls it, and an agent card opens `FlowAgentDetail`, a thin shim over `MinimalChatView` fed by `detailHistory` (read-only history, not a live composer).

Reuse that pattern: team status docked in the chat column, member drill-down beside or over the chat, full-screen route kept as the mobile / deep-link fallback.

## What Changes

- **Docked team panel**: new `content-header-sticky` claim in `agent-teams-plugin`. Compact header (name, lifecycle pill, counts, Shut down) plus member rows/cards. Collapsible, persisted per session. Renders for lead and teammate sessions (frames from the lead, as `TeamsFeeder` does today).
- **Composer chip**: `composer-context-group` claim showing `Team · n working`, toggles the panel. Mirrors `FlowsContextGroup`.
- **Member drill-down** (phased):
  - *Phase A*: read-only `MinimalChatView` of the member (session-backed: transcript from its session; in-process: `childAgentId` subagent history). Same adapter idea as `FlowAgentDetail`.
  - *Phase B (optional)*: session-backed member opens as a **live chat pane** through the existing split workspace (`SplitWorkspace` / `chat-embed`), with composer.
- **TEAM card section** (decided, mock `2026-12-18-agent-teams-card-section` C2): the team is one collapsible TEAM subcard inside the lead's session card (manifest `cardSections` + `session-card-team` claim, as FLOWS). Teammate cards are folded into it; members are picked there. Needs a host seam to hide cards by team ref (open: verify).
- **Route kept**: `/session/:sessionId/team` stays for narrow viewports, deep links and the badge link. Panel header has "Open full view".
- **Badge / links**: `TeamBadge` click toggles/focuses the docked panel on desktop, navigates on mobile.
- No change to core team model, mail, hooks, plan approval, or REST (`/api/plugins/agent-teams`).

### New Capabilities

- `agent-teams-docked-panel`: sticky panel, chip, collapse persistence, responsive fallback.
- `agent-teams-member-chat`: member drill-down (A read-only, B live pane).
- `agent-teams-card-section`: TEAM section in the lead card, member selection, teammate cards folded.

### Modified Capabilities

- `agent-teams-team-view`: route becomes fallback; reachable from the panel.
- `agent-teams-session-badge`: click behaviour by viewport.

## Impact

- `packages/agent-teams-plugin/src/client` (new claims, panel, chip; reuse `TeamsFeeder`, `TeamHeader` pieces) and its manifest.
- Phase B touches `packages/client/src/components/split` (a non-editor second pane) — core change, gated behind its own task group.
- Mockups required (mock loop): panel states, chip, drill-down, narrow viewport.
- Compatibility: additive; plugin absent => no panel. Rollback: remove the claims, route unchanged.
- Open questions: panel height budget with the flows panel also sticky; one `content-header-sticky` stack order; in-process members have no live chat (read-only only).

## Discipline Skills

- `doubt-driven-review`: before Phase B (changes the core split layout).
- No auth, secrets, untrusted-input, performance-budget or migration triggers.
