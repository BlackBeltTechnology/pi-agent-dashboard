# UI plan: agent-teams-docked-panel

Mock: `2026-12-17-agent-teams-docked-panel/mock.tsx` (8 frames + Locate desktop/phone). Support files: `docked-parts.tsx`, `teams-*.ts(x)` (copied from `add-agent-teams-ui`, mock-only).

## Surfaces -> slots -> tokens

| Surface | Slot / host seam | Real or stand-in | Tokens |
|---|---|---|---|
| Team panel (header + member rows) | `content-header-sticky` (shrinkable row, bound 0, scrolls inside) | plugin component (mock) over real `SettingsStatusPill` | `--bg-secondary`, `--border-secondary`, `--text-primary`, `--text-secondary`, severity families via status pills |
| Composer chip `Team · n working` | `composer-context-group` | plugin component (mock) | `--bg-tertiary`, `--border-secondary`, `--bg-hover`, `--accent` (focus) |
| Member row | inside panel | plugin | `--bg-tertiary` (selected), `--bg-hover` |
| Member drill-down (Phase A) | replaces transcript area of the lead chat, Back button | real `MinimalChatView` | its own tokens |
| Live member pane (Phase B) | new secondary chat pane in the split workspace | real `ChatView` + composer stand-in | `--border-secondary` seam |
| Phone | no panel; chip and badge navigate to `/session/:id/team` | real `TeamView` (from add-agent-teams-ui) | unchanged |
| Chat, mail cards, sidebar cards, header | host | REAL (`ChatView`, `SessionCard`, `ResizableSidebar`, claim path for mail cards) | host |

Stand-ins, marked in code: composer strip (`CommandInput` needs a live socket) and the flows strip (`FlowDashboard` needs flow events). Colours are cited by token name only; no raw hex in the mock.

## UX decisions to review

1. **Panel default = expanded** for a lead with an active team; collapsed state persists per session. Alternative: collapsed by default, chip reveals. Review frame 3.
2. **Drill-down in place** (Phase A): the member's read-only history replaces the transcript below the panel, with Back; the composer stays addressed to the lead. Alternative: open beside the chat (Phase B). Review frames 5 and 6.
3. **Phase B only for session-backed members.** In-process members never offer "Open as chat" (no session). Frame 6 uses alice (session-backed).
4. **Two sticky panels** (flows + team): both live in the shrinkable row, member list capped (`maxHeight`, internal scroll). Review frame 4.
5. **Phone**: no docked panel; chip/badge go to the existing route. Frame 7.
6. **Status never by colour alone**: reuse the D12 table (glyph + text + pill) from add-agent-teams-ui.

## States covered

expanded, collapsed, lead ended (orphaned), 10 members with scrolling list, flows+team stacked, drill-down read-only, live pane, phone chip -> route, keyboard script (collapse, chip toggle, open row).

## Accessibility notes

- Chip: `aria-expanded`, `aria-controls="team-panel"`, >= 24 px height, visible focus ring.
- Collapse button: `aria-expanded` + `aria-controls`, label flips Expand/Collapse.
- Member row is a button with `aria-label="Open <name>, <role>"`, `aria-current` on the selected one.
- Drill-down has a visible Back; no Escape dependency.
- Panel is a labelled `section` (`Team <name>`).

## Known gaps / open for decision

- Pane stacking order between flows and team panel is a stand-in order (flows first); real order is an open design question.
- Resize/drag between lead chat and live pane not drawn (reuses `SplitDivider`).
- Unread mail / plan-approval counts on the chip are not drawn (deferred in design).

## Sidebar treatment (mock `2026-12-18-agent-teams-sidebar-card`)

Session mode puts one top-level card per teammate (flat). Two ways to fold them, both drawn against today's flat list:

- **A: one lead card + team strip.** Collapsed: counts, attention badge, member chips (glyph + name, status in aria-label). Expanded: member rows with status text. Selecting a member opens that teammate's session. Teammate cards are not listed. Needs a small core grouping seam (hide cards by team ref, route selection).
- **B: nested group.** Lead card + a foldable group of the real teammate cards (indent + rail). Header shows `n teammates · k working · ⚠ attention`. No core hide seam; the plugin renders the group and the host would filter the same cards out of the flat list.

Open: A vs B; attention (disconnected/failed/degraded) must surface while collapsed in both; strip chip cap (4 + `+N`).
