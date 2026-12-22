# Tasks

Mock sources of truth: `mockups/2026-12-17-agent-teams-docked-panel` (panel, chip, drill-down, phone), `mockups/2026-12-18-agent-teams-card-section` (accepted C2). Tests name their seam from design.md `## Seams under test`.

## 1. Shared team view-model (preparatory)

Blocked by: none

- [x] 1.1 Extract the member/header derivation (live count, working count, done/total tasks, task-of-member, attention = disconnected/failed/degraded) from `TeamHeader` and the members grid into one hook in `packages/agent-teams-plugin/src/client`, used by the route; verify the existing Team view tests still pass unchanged.
- [x] 1.2 Unit-test the hook for every `MemberStatus` and `TeamStatus`, in-process members and an empty team (seam: member drill-down adapter / view-model); verify `npm test -- agent-teams-plugin` is green.

## 2. Docked team panel

Blocked by: 1

- [x] 2.1 Add a lazy `content-header-sticky` claim gated by `isTeamSession` rendering the panel (header: name, lifecycle pill, counts, Open full view, Shut down under the route's gating; member rows with status and task), fed by `TeamsFeeder`; verify with a claim-level test (seam: `TeamPanel` via its claim + scripted frame store) for lead, teammate, plain session and plugin-absent.
- [x] 2.2 Collapse control with `aria-expanded`/`aria-controls`, state persisted in `localStorage` keyed by session id; verify a test that collapse survives a remount and that collapsed shows one header line.
- [x] 2.3 Cap the member list height with internal scroll; verify a 10-member fixture scrolls inside the panel and the transcript keeps its minimum height.
- [x] 2.4 Narrow viewport: panel claim returns `null` using the existing chat-pane/viewport hook; verify a test at a phone width renders no panel and no empty band.
- [x] 2.5 Update the `agent-teams-plugin/src/client/AGENTS.md` rows and add a "Docked panel" section to `docs/agent-teams.md` (delegated to DocScribe, caveman style); verify `node scripts/check-conventions.mjs` passes.

## 3. Composer chip, badge and route fallback

Blocked by: 2

- [x] 3.1 Add a `composer-context-group` claim `Team · n working` toggling the panel (`aria-expanded`, keyboard operable); verify a test for toggle and state sync with the panel (seam: chip claim + panel).
- [x] 3.2 `TeamBadge` opens the panel when docked, otherwise links to `/session/<id>/team`; verify desktop and mobile cases in the badge test (seam: `isTeamSession` / badge claim).
- [x] 3.3 Chip on narrow viewports navigates to the route; verify with a phone-width test that activating the chip lands on `/session/:id/team`.
- [x] 3.4 Keep the route unchanged apart from the "Open full view" link target; verify the existing `agent-teams-team-view` scenarios still pass.

## 4. Sticky-row budget with the flows panel

Blocked by: 2

- [x] 4.1 Layout test with the real chat pane, a flows claim and the team panel together at a small pane height; verify the composer is not clipped and the sticky row shrinks and scrolls (seam: chat-pane height budget, new). Record the observed stacking order for the design's open question.
- [x] 4.2 If the stacking order is unusable (team above flows with no control), adjust by claim priority only; verify the same test passes. No core change.

## 5. TEAM card section (accepted mock C2)

Blocked by: 1

- [x] 5.1 Declare `cardSections: [{ id: "team", label: "TEAM", slot: "session-card-team" }]` in the plugin manifest and claim `session-card-team` gated by `isTeamSession`; verify the real `SessionCard` renders a TEAM subcard for lead and teammate sessions only (seam: `isTeamSession` + SessionCard section path).
- [x] 5.2 Collapsed view: counts, attention badge, first four chips and `+N`; expanded view: member rows with glyph, name, role and status text; `aria-expanded` on the toggle; verify a test per state and that status is never colour-only.
- [x] 5.3 Selecting a chip or row opens that member's session and marks it `aria-current`; an in-process member opens the read-only drill-down instead; verify both cases and keyboard operation.
- [x] 5.4 Teammate card variant: one-line `member of <team>` section linking to the lead; verify it renders for a teammate when the lead card is also present (C1 fallback shape).
- [x] 5.5 Document the TEAM section in `docs/agent-teams.md` and the client `AGENTS.md` rows (DocScribe); verify `node scripts/check-conventions.mjs` passes.

## 6. Fold teammate cards into the lead card

Blocked by: 5

- [x] 6.1 Spike: find or define the host seam that hides session cards by plugin-ref (today only the per-session `isHidden` flag and `filterSessions` exist); record the result in design.md and verify the decision (reuse, small seam, or fall back to C1 and stop this group). Result: small generic seam `foldedUnder`, see design.md.
- [x] 6.2 Add `foldedUnder: { sessionId, sectionId } | null` to `DashboardSession`/`SessionMeta` (persisted, restored in `sessionFromMeta`, filed in the teammate spawn `pluginRef`, cleared when the team closes) and a pure `foldedSessionIds` in `session-grouping.ts` used by `SessionList` when cards are rendered; implement the fold rule of design.md (parent card must render the section; off on phones and under filters; hiding never removes sessions from the store or search); verify with `session-grouping` and `SessionList` tests for lead present, lead absent, section off, ended counts, seek and search.
- [x] 6.3 Attention rollup: a hidden teammate that disconnects or fails increments the lead card badge; verify a test with a scripted status change.
- [x] 6.4 Run `doubt-driven-review` on the host seam before merging (touches core list rendering); verify its notes are attached to the change.

## 7. Member drill-down, read-only (Phase A)

Blocked by: 2

- [x] 7.1 Adapter mapping a team member to `MinimalChatViewProps` (session-backed: transcript from the member session events; in-process: subagent history by `childAgentId`), following `FlowAgentDetail`; verify mapping tests for session-backed, in-process and no-history (explicit empty state) (seam: drill-down adapter).
- [x] 7.2 Wire member rows and TEAM chips to the drill-down with a visible Back and no composer; verify Back restores the lead chat and Escape is not required.
- [x] 7.3 Mark the viewed member's row (`aria-current`) and make it non-navigating in that member's own chat; verify in a teammate-session test.

## 8. Live member pane (Phase B, optional)

Blocked by: 7

- [x] 8.1 Run `doubt-driven-review` on adding a secondary chat pane kind to the split workspace (new persisted state); verify the review note is recorded in design.md before any code.
- [x] 8.2 Mount a member session as a `team-chat:<sessionId>` tab on the `editor-pane-tab` slot with `ui:chat-view` (no new persisted state, see design.md); make `ui:chat-view` work for a session that is not selected (prompts, Stop, draft); verify open, close (split collapses when empty) and restore tests.
- [x] 8.3 "Open as chat" offered only for session-backed members; narrow viewports navigate to the member's session; verify in-process members never show it.
- [x] 8.4 Composer inside a pane narrower than 420 px folds its controls as today; verify the existing split-pane composer scenario still passes.

## 9. Integration and promotion

Blocked by: 2, 3, 4, 5, 6, 7

- [x] 9.1 Isolated verification (temp HOME, non-8000 ports, openspec poll disabled) of a real session-mode team: panel, chip, TEAM section, folding, drill-down in dark and light; verify `lsof -i:8000` shows the original live server PID unchanged.
- [x] 9.2 Run `mock-check` for both mocks and `npm run check:mockups -- --base origin/develop`; verify they report ok and `mock-decide list` shows the card-section mock accepted and the docked-panel mock decided.
- [ ] 9.3 Run `npm run quality:changed` and `npm test`; verify no new Biome ratchet violation and a green summary.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Out of scope, tracked separately: member cost totals (needs snapshot protocol change or client-side session sums) and per-member memory scope (context-manager design).
