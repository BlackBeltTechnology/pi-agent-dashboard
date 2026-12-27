# UI plan: panels of a worker session

Mock: `mockups/2026-12-27-worker-session-panels/` (live components).

| Surface | Real component | New part | Tokens |
|---|---|---|---|
| Editor pane | `editor-pane/EditorPane.tsx`, `EditorFileTree.tsx`, `NewTabMenu.tsx` | worker name in terminal and preview tabs, "Read-only, on <worker>" | as shipped |
| Unavailable | new `editor-pane/WorkerUnavailable.tsx` | reason, what happens next, retry | `--text-*` |
| Terminal | `TerminalPaneLayer.tsx`, `terminal/InlineTerminalCard.tsx` | password note | `--text-secondary` |
| Continue, Fork | `session/SessionHeader.tsx`, `lib/session/session-menu-items.ts` | shipped buttons for ended worker sessions, two questions | shipped dialog |
| Force kill | `chat/ToolStopControl.tsx` | stopping, not confirmed | `SettingsNotice` |

## Rules

- Everything that is not on this machine names the worker.
- A state says what it means for the session, then what the user can do.
- Continue never moves a project to another machine without a question.
- Changes to the mockup after the review: the dialog of frame 6 also appears for Fork of a running session and says so when the state of the worker's folder is unknown; the dialog of frame 7 adds that the other worker's keys are used; continuing a child task says that it no longer reports to its parent. A busy or slow session uses the same panel state as frame 3.
