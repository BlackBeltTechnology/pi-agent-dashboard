# Proposal

## Why

Focus mode is a calm sidebar only because it hides things: change names, branches, tags, notices and buttons are gone while it is on. The standard sidebar shows them, but is hard to scan: at 340 px the selected session card is 436 px tall and holds seven boxes. The user accepted a live mock of a compact, readable sidebar on 2026-12-22 and decided the same day that it becomes the design of Focus mode. The standard sidebar stays for everyone who does not turn Focus on.

## What Changes

Mockup: mockups/2026-12-22-calm-sidebar (in this change). "Proposed" is Focus on, "current" is Focus off.

**While Focus mode is on**

- **Session rows.** Flat rows that always read title, what is happening (one sentence), then quiet facts. The selected row opens details, one icon-led line per kind: branch, OpenSpec change, documents, tasks, process, tags. A session with an attached change always names it.
- **Warnings and origin in words.** Unresponsive host, old pi, missing folder and failed resume are one line each. How the session was started is in the status tooltip, and in words when it is not a plain terminal session.
- **"Waiting on you".** A list on top holds open questions, failures and unread results from every folder. While Focus is on it replaces the question and review counts of the notification control and their two sections; the control stays for the rest (`centralize-notification-center`).
- **Folders.** Flat sections: name, status counts and menu on one line, then branch, OpenSpec, plugin tiles and start buttons. A blocked folder says why in one notice. Only the active folder is open; the others are one line with counts. Unlike today's Focus mode they do not list their working or waiting sessions: the counts and "Waiting on you" do.
- **Filter row.** One search box, one filter panel (scope, archived, hidden, tags, phase) and one add menu. The first header row keeps its controls and order, so the Focus button does not move.
- **Phone** uses the same rows, closed, with 44 px targets.
- **BREAKING (Focus default):** Focus mode no longer hides parts by default; it shows the whole new design and turns only the two card effects off. A saved Focus profile keeps applying. For the sparse view, hide parts on the Focus mode tab in Settings.

**Always, with Focus on or off**

- **Chat header.** One row: title menu, context ring, clock, attached change, tags, then the existing tools. The Reveal button goes; Reveal stays in the title menu. The tag and phase chips go: a tag count opens the tag editor, and the phase is in the tooltip of the change name. The pi version moves to the tooltip of the clock, and the clock loses the word "running".
- **Readable colours.** Status colours are too weak in 8 of 9 light themes and one dark theme (as low as 1.8:1) and get their stronger variant. Tag text is unreadable in light themes (1.2 to 1.6:1) and gets light values.

**Unchanged with Focus off:** session cards, folder cards, the sidebar header, the open-questions control and the card effects.

**One click further away in Focus mode:** for a session that is not selected, the desktop row does not show its uncommitted file count, pull request, OpenSpec phase, document links, worktree tools, tags, and the controls to stop a tool or a process. Selecting the row shows them. The row's menu offers the commit, pull request and document actions without selecting; stopping a tool or a process and the worktree tools need the row selected. The number of background processes stays visible.

**Moved or dropped in Focus mode:** the grouping chip (lane headings show the grouping, Folder settings changes it) and the separate question and review counts (one total; each entry shows its kind). The filter count now includes tags and phases. An inactive folder shows how many sessions it has instead of listing those that work or wait.

Not in this change: plugin tiles and boxes keep their own look inside the Focus design until `declarative-plugin-card-lines`. Known faults of the standard sidebar other than the two colour fixes stay as they are (the "upgrade pi" warning is cut off at 340 px; folders in a workspace nest list items).

## Capabilities

### New Capabilities

- `focus-session-row`: what one session shows in Focus mode, in which order, and what opens when it is selected.
- `focus-folder-section`: what folders, lanes, workspaces and their notices show in Focus mode.
- `focus-sidebar-header`: the header in Focus mode: first row unchanged, one filter panel, one add menu.
- `focus-waiting-list`: the "Waiting on you" list of questions, failures and unread results.

### Modified Capabilities

- `focus-mode`: Focus has its own sidebar design, loaded on demand; switching keeps the user's place; every part shows by default.
- `session-card-section-visibility`: the Focus mode tab previews the Focus design.
- `worktree-init-feedback`: Focus hides setup feedback only when its profile hides the notice.
- `session-header`: one row that names the attached change, in both modes.
- `session-resume`: the header clock of a live session shows the duration without "running".
- `session-card-seek`: Reveal is a title menu item only.
- `session-tags`: tag colours readable in every theme; the header opens the tag editor.
- `folder-focus`: the attention peek applies with Focus off.
- `settings-panel`: one example uses a Focus row that is now on by default.
- `theme-gallery`: the text accents also colour the status shapes, at 3:1 or more.
- `theme-system`: the token-only rule names the parts of the Focus design.

## Impact

- Code: `packages/client/src/components/session/` (`SessionCard.tsx` and `SessionList.tsx` split into logic and view, `SessionHeader.tsx`), a new `packages/client/src/components/focus/`, `packages/dashboard-plugin-runtime` (fact line), `packages/shared/src/card-sections.ts` (built-in Focus profile), `packages/shared/src/tags.ts` (light palette), `packages/client/src/index.css` and `lib/theme/themes.ts` (status colour tokens), i18n catalogs (`en`, `hu`, `zh-CN`), `ui-contract.md`.
- **Two sidebar designs to maintain.** Logic is shared and only the views are doubled, but a new card fact needs a place in both.
- Status colours also get stronger on the OpenSpec board, the automation board and in the chat, which use the same tokens.
- No protocol, REST or stored-data change. Client and shared code only; rollback is a revert.
- Tests: the existing sidebar tests run with Focus off and must pass unedited, which is the proof that the standard sidebar did not change. Tests of Focus mode, the chat header, the settings preview and the two colour fixes are updated.
- Entry chunk: the Focus design loads on demand, but the shared parts add a little to an entry that is about 1 KB under its cap; the cap may need its usual small step.
- Docs: packages/docs-site/src/content/docs/sessions/focus-mode.mdx
- Docs: packages/docs-site/src/content/docs/sessions/session-header.mdx
- Docs: packages/docs-site/src/content/docs/chat/questions-approvals.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- `performance-optimization`: the list renders every session, and the entry chunk has a size gate.
- `code-simplification`: `SessionCard.tsx` and `SessionList.tsx` split into logic and view, so nothing is written twice.
- `review-code`: before commit, non-trivial client change.
- `doubt-driven-review`: on this proposal and design, before implementation.
