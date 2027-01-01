

settings-fixes-r2: outline markers `data-card-part` for `folder-create` (CREATE/SESSIONS dividers), `folder-openspec` (wrapper cell, `empty:hidden`), `folder-ended` (`EndedExpanderRow`), `pill-<plugin>` (slot cells via `cardPart`); the pill grid hides via `not-has-[>:not(:empty)]:hidden`. See change: settings-fixes-r2.
- Tour anchors: A-header-bar, B-filter-bar, C-add-actions, D-folder-group, E-directory-card. Attribute only (list: `packages/welcome/src/tour-anchors.ts`, lint test). See change: add-welcome-tutorial.

`useVisibleNow(LABEL_CLOCK_MS)` (5 s, visible only) re-renders list so elapsed labels advance when `SidebarSessionList` skips renders. See change: reduce-client-per-event-cost (D6).

Stub folder (`isStub`: no held session, `endedTotals` > 0) renders ended expander, plus `folderCreateTray` when pinned or in workspace (`showStubCreate`). Tray shared with full body, gated by `folder-create` block visibility. Archiving every session no longer hides create buttons.

`renderAddToWorkspaceButton`: neutral folder menu row. Paints `FOLDER_MENU_ROW` + inset focus ring (`focus-visible:-outline-offset-2!`; panel clips horizontally, `!` beats unlayered `.focus-ring`). Visible label "Add to workspace…" (`sessionList.addToWorkspace`) = accessible name; no `aria-label`/`title`. See change: align-add-to-workspace-menu-row.

Prop `appBarStatus`: machine-wide plugin chips in the row-1 right group, before `QuestionStack`. `SessionCardsPreview` does not pass it. See change: add-app-bar-status-slot.
