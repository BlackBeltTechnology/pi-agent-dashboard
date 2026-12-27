# UI plan: worker access and returned memory

Mock: `mockups/2026-12-27-worker-memory-access/`. Lives on Settings > Workers of `add-remote-worker-delegation`; Current in frame 3 is that page.

| Surface | Real component | New part | Tokens |
|---|---|---|---|
| Access of a worker | settings kit `Section`, `Row`, `Switch`, `ConfirmDialog` | six switches, three confirmations | as shipped |
| Task row | settings kit `ItemRow` | number of suggestions, "Review memory" | as shipped |
| Review dialog | `client-utils` Dialog, kit buttons, `SettingsStatusPill` | new | `--bg-secondary`, `--border-*` |
| Notices | `SettingsNotice` | left-out items, no valid token | as shipped |

## Rules

- Private access is off until it is switched on and confirmed.
- A locked switch says what is needed.
- Suggested text is shown as plain text, complete.
- "Save all notes" never includes skills or blocked entries.
