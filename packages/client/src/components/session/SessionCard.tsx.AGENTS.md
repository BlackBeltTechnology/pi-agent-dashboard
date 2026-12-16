

settings-fixes-r2: `GitInfo` root carries `data-card-part="git"`; badge slot cells marked `badge-<plugin>`; the card computes `actionbar-*` ids for `SessionActionsMenu cardPart` (outline targets for the settings preview). See change: settings-fixes-r2.
- Tour anchors: F-session-card. Attribute only (list: `packages/welcome/src/tour-anchors.ts`, lint test). See change: add-welcome-tutorial.

Worktree-slot block (`worktree-card-section`) is gated by `useAnyCardSectionVisible` over the sections loaded plugins declare for that slot (manifest `cardSections`; kb declares `kb`); none declared → ungated. Those sections draw no subcard of their own. No kb literal in core. See change: decouple-kb-plugin-core-hooks.
