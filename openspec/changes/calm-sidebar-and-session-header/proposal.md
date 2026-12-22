# Proposal

## Why

The sidebar is hard to scan. At 340 px the selected session card is 436 px tall and holds seven boxes, six tool tiles sit between a folder name and its first session, and branch, change and status each appear two or three times. The user asked for a cleaner, more compact, still readable design that loses no function, and accepted a live mock on 2026-12-22.

## What Changes

Mockup: mockups/2026-12-22-calm-sidebar (in this change)

- **Session rows.** Cards become flat rows that always read title, what is happening (one sentence), then quiet facts. Only the selected row opens details, one icon-led line per kind: branch, OpenSpec change, tasks, process, tags. A session with an attached change always names it.
- **Warnings and origin in words.** Unresponsive host, old pi, missing folder and failed resume are one line each under the title. How the session was started is in the status tooltip, and in words on the row when it is not a plain terminal session.
- **"Waiting on you".** A section on top lists open questions, failures and unread results from every folder. It replaces the question pill and its panel.
- **Directory.** A folder is a flat section: name, status counts and menu on one line, then branch, OpenSpec, notices and the start buttons. The folder tab, tint, rails and CREATE / SESSIONS dividers go. The parent path moves to the tooltip, and shows only when two listed folders share a name.
- **Sidebar header.** Two rows instead of four. Search scope, archived, hidden, tags and phase share one filter panel. Add folder and New workspace share one add menu.
- **Workspaces, lanes, search, ended and archived, Focus mode, phone** follow the same row and line shapes.
- **Chat header.** One row: title menu, context ring, clock, attached change, tags, then the existing tools. The Reveal button goes; Reveal stays in the title menu.
- **BREAKING (visual default):** the animated status gradients and the glow on the selected card are off by default. Both switches stay in Settings. A stored value is kept; the dashboard stores nothing for users who left a switch at its default, so for them the effects stop.
- **Needs a selection now.** For a session that is not selected, the desktop row no longer shows its uncommitted file count, pull request, OpenSpec phase, document links, worktree tools, tags, and the controls to stop a running tool or a background process. Its branch is in a tooltip when the row names a change. Selecting the row shows all of it; the number of background processes stays visible. Phone rows keep tags, stop and process controls.
- **Moved or dropped:** the grouping chip (lanes show the grouping, Folder settings changes it as today), the separate question and review counts (one total, each entry shows its kind), the folder icon, the tag and phase chips in the chat header (a tag count opens the tag editor; the phase is in the tooltip of the change name), and the static card tint when the status animation is off.
- **Bug fixes found on the way:** status colours are too weak in 8 of 9 light themes and one dark theme (as low as 1.8:1) and get their stronger variant everywhere, tag text is unreadable in light theme (1.2 to 1.6:1), the "upgrade pi" warning is cut off at 340 px, and folders inside a workspace render `<li>` inside `<li>`.

Not in this change, by the user's decision: plugin tiles and boxes (knowledge base, MCP, code graph, automations, goals, flows, status badges) keep their own look and move to one shared line in `declarative-plugin-card-lines`. Until that ships, the folder still shows the tile grid, so the sidebar is less compact than the mock.

## Capabilities

### New Capabilities

- `sidebar-session-row`: what one session row shows in the sidebar, in which order, and what opens when it is selected.

### Modified Capabilities

- `pending-question-stack`: the pill and panel become the "Waiting on you" section, which also lists failures.
- `sidebar-header`: two rows, one filter panel, one add menu, no question pill.
- `sidebar-folder-header`: folder lines replace the gutter and content layout.
- `directory-card-layout`: flat folder section; no tab, tint or enclosing body.
- `directory-path-display`: folder name first, full path in the tooltip.
- `folder-status-capsule`: the idle count shows only on a folded folder.
- `folder-action-banner`: the notice sits directly under the folder name; a folded folder names the state in words.
- `openspec-folder-section`: a line instead of a pill.
- `folder-workspaces`: a workspace renders as one heading line.
- `session-list-group-by`: no grouping chip; lanes are plain headings.
- `session-card-header`: only the rules for the facts line stay; the rest moves to `sidebar-session-row`.
- `session-card-subcards`: core subcards replaced by lines; plugin subcards stay.
- `session-actions-menu`: the trigger moves into the title line.
- `session-card-status`: status rail removed; retry wording.
- `sleek-card-design`: one outline marks the selected row; the pulse is removed.
- `card-visual-effects`: both effects off by default.
- `context-usage-bar`: ring and percent instead of a bar.
- `session-header`: one row that names the attached change.
- `session-tags`: tag colours readable in every theme; tag filters live in the filter panel.
- `session-card-section-visibility`: the phase is named once, on the change line.
- `archived-session-listing`: one-line archived rows, toggles side by side.
- `session-card-selection`: one static outline; the glow is optional.
- `session-search`: the search scope is chosen in the filter panel.
- `ask-user-card-indicator`: the row shows the question; the purple tint becomes the needs-you shape.
- `panel-elevation`: session rows, folder and workspace headings are flat.
- `dashboard-add-buttons`: adding starts from the header or a workspace heading.
- `session-grouping`: folders and workspaces lose their containers; the folder line shows git facts for any number of sessions.
- `session-list-filters`: the filter row holds one add button.
- `session-filtering`: the filter count includes tags and phases.
- `pinned-directories-ui`: the pin mark stays, in a quiet colour; the folder icon goes.
- `folder-action-bar`: compact start buttons.
- `folder-focus`: no grouping row in any mode.
- `session-uncommitted-indicator`: one commit action on the branch line instead of a warning capsule.
- `session-card-seek`: Reveal is a title menu item only.
- `openspec-attach-combo`: the lifecycle segments are laid out as two lines on the selected row; phone rows name the change on a line.
- `openspec-task-toggle`: the task count reads in words on a row.
- `spawn-error-persistence`: a failed resume is a warning line on the row.
- `ui-animation-energy`: no static tint on sidebar rows when the animation is off.
- `openspec-board-status-visuals`: board rows keep their static tint.
- `session-archive`: the archive button is one of the row controls.
- `session-listing`: the start time is in the tooltip of the name and the age.
- `kb-folder-slot`: a worktree's knowledge base row shows when its session is selected.
- `theme-system`: the token-only rule names the new parts.
- `theme-gallery`: the text accents also colour the status shapes.
- `session-process-tracking`, `session-activity-bar`: the process line of a desktop row shows when it is selected.
- `automation-content-view`: the stripe on a running automation animates only while the effect is on.
- `folder-actions-menu`: the OpenSpec line may offer its recovery action.
- `session-sidebar`: the Discord link moves within the header row.

## Impact

- Code: `packages/client/src/components/session/` (`SessionCard.tsx`, `SessionList.tsx`, `SessionHeader.tsx`, `LaneHeader.tsx`, `ArchivedSessionRow.tsx`), `components/folder/`, `components/workspace/WorkspaceHeader.tsx`, `components/questions/`, `components/tags/`, `components/openspec/`, `packages/shared/src/card-sections.ts` (effect defaults), `packages/shared/src/tags.ts` (light palette), `packages/client/src/index.css` (status colour tokens), i18n catalogs (`en`, `hu`, `zh-CN`), `ui-contract.md`.
- The effect defaults also apply where the same effects are used today: OpenSpec board rows and the automation board stop animating unless the user turns the effect on.
- The built-in welcome tutorial (`packages/welcome/src/i18n/`, three languages) names the add buttons, the Tags row and the purple question button; its texts and pictures change.
- No protocol, REST or stored-data change. Client and shared code only; rollback is a revert.
- Tests: 71 client unit test files and 84 Playwright specs mention these surfaces. Test ids are kept, so most should pass unchanged; the ones that pin layout, colour, pill or bar are updated.
- Docs: packages/docs-site/src/content/docs/sessions/session-list.mdx
- Docs: packages/docs-site/src/content/docs/sessions/folders.mdx
- Docs: packages/docs-site/src/content/docs/sessions/filter-search.mdx
- Docs: packages/docs-site/src/content/docs/sessions/session-header.mdx
- Docs: packages/docs-site/src/content/docs/sessions/status-selection.mdx
- Docs: packages/docs-site/src/content/docs/chat/questions-approvals.mdx
- Docs: packages/docs-site/src/content/docs/git/add-folders-workspaces.mdx
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/mobile-pwa.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- `performance-optimization`: the list renders every session; a row must not cost more to render than a card does today.
- `code-simplification`: `SessionCard.tsx` (2,209 lines) and `SessionList.tsx` (3,627 lines) lose most of their layout code.
- `review-code`: before commit, non-trivial client change.
- `doubt-driven-review`: on this proposal and design, before implementation.
