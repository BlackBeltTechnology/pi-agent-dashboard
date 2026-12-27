# UI plan: extensions on a worker

Mock: `mockups/2026-12-27-worker-extensions/` (live components). Builds on "Run on" of `add-remote-worker-delegation`.

| Surface | Real component | New part | Tokens |
|---|---|---|---|
| New Worktree dialog, New Session menu | `worktree/WorktreeSpawnDialog.tsx`, `AgentSpawnPicker.tsx` | summary line, list with switches, notice when a project extension can't work | `--text-*`, `--border-*`, kit `Switch`, `SettingsNotice` |
| Pending card | `session/PlaceholderSessionCard.tsx` | current step and time | `--text-*` |
| Session card | `session/SessionCard.tsx` | one line for a problem | `--severity-warning-fg`, `--text-secondary` |

## Rules

- The list is closed at first. A repository that will be sent is always named.
- Left-out entries say why in words. Colour is never the only signal.
- A session without a problem gets no extra line.
- The New Session menu shows the summary line and opens the same list.
- Changes to the mockup after the review: extensions of the project have no switch, because pi reads them from the project itself; "Start without kb" covers a problem. A repository that only the project asks for is marked and switched off at first.
