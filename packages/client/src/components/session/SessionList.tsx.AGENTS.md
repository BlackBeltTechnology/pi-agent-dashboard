

settings-fixes-r2: outline markers `data-card-part` for `folder-create` (CREATE/SESSIONS dividers), `folder-openspec` (wrapper cell, `empty:hidden`), `folder-ended` (`EndedExpanderRow`), `pill-<plugin>` (slot cells via `cardPart`); the pill grid hides via `not-has-[>:not(:empty)]:hidden`. See change: settings-fixes-r2.
- Tour anchors: A-header-bar, B-filter-bar, C-add-actions, D-folder-group, E-directory-card. Attribute only (list: `packages/welcome/src/tour-anchors.ts`, lint test). See change: add-welcome-tutorial.

`useVisibleNow(LABEL_CLOCK_MS)` (5 s, visible only) re-renders list so elapsed labels advance when `SidebarSessionList` skips renders. See change: reduce-client-per-event-cost (D6).
