# UI plan: Run on a worker

Mock: `mockups/2026-12-24-run-on-worker/` (live components; the new parts are injected next to the shipped ones).

| Surface | Real component | New part | Tokens |
|---|---|---|---|
| New Worktree dialog | `worktree/WorktreeSpawnDialog.tsx` | "Run on" menu in the agent / model row | `--bg-tertiary`, `--border-secondary`, `--text-*`, `--accent-solid` |
| New Session menu | `AgentSpawnPicker.tsx` via `FolderSpawnButtons.tsx` | "Run on" group under the model choice | menu row recipe of the same file |
| Session card | `session/SessionCard.tsx` | worker pill in place of `OriginDeviceChip` | neutral pill; offline: `--severity-warning-*` |
| Settings > Workers | new page beside Other dashboards | machines, tasks, project setup, empty state | settings kit (`Section`, `ItemRow`, `Row`), `SettingsStatusPill` |

## Rules

- `Local` is the default. "Run on" is hidden while no worker is paired.
- A full, offline or unisolated worker stays in the list, disabled, with the reason in words.
- New Worktree on a worker starts from the last commit on the chosen branch. The worktree list, source toggle, new-branch and path fields do not apply and are hidden.
- New Session on a worker sends the folder as it is now, uncommitted changes included, ignored files excluded.
- If the last slot goes before the start, the dialog stays open and keeps the choices.
- A delegated session is listed under its project (`task.hostCwd`). An offline worker is named on the card.
- Review appears on a task only after work has been returned.
- State is always a word, never colour alone (WCAG 1.4.1). Targets are 44 px below `sm`. Item details wrap instead of truncating.
