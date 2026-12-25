# UI plan: child tasks on workers

Mock: `mockups/2026-12-25-nested-tasks/` (live components). Builds on the Workers page of `add-remote-worker-delegation`.

| Surface | Real component | New part | Tokens |
|---|---|---|---|
| Settings > Workers, Tasks | settings kit `ItemRow`, `Section` | nested lists | `--border-secondary`, `--text-*`, `SettingsStatusPill` |
| Stop | settings kit `ConfirmDialog` | title and button name the count | as shipped |
| Session card | `session/SessionCard.tsx` | one line under the facts: parent link or child count | `--text-secondary` |
| Approval | look of `interactive-renderers/ConfirmRenderer.tsx` | plain text, only Yes and No | as shipped |

## Rules

- State is a word, never colour alone. Targets are 44 px below `sm`.
- Nested lists are real lists with a label that names the parent.
- An idle child says when it will stop.
- Detach is offered on active child tasks only.
- Layout A (always open) was chosen on 2026-12-25; frame 2 and frame 7 are not built.
- Card links are cut inside the card; the full name is the title.
