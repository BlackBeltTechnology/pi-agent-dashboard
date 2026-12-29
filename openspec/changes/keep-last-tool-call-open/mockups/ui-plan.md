# UI plan: tool calls stay open, View menu groups

Mock: `mockups/2026-12-29-tool-calls-stay-open/` (accepted).

| Surface | Component | New part | Tokens |
|---|---|---|---|
| Chat | `chat/ToolBurstGroup.tsx`, `chat/ToolCallStep.tsx` | held group, opened last output | as shipped |
| View menu | `chat/ChatViewMenu.tsx` | headings, three-column cells, pickers, `?` | `--bg-secondary`, `--bg-tertiary`, `--bg-hover`, `--border-subtle`, `--border-secondary`, `--text-primary`, `--text-secondary`, `--accent-text` |
| Settings, Chat | `settings/DisplayPrefsSection.tsx` | three-way choice, one switch | settings kit |

The mock draws toggles as pressed buttons and leaves "Open the last call's output" enabled; the build uses native checkboxes and disables it while results are hidden (design D6).

Rules:

- One on/off control and one picker control in the menu; no checkbox rows, no dropdown.
- Pressed state = tick + `--bg-tertiary`; the override dot sits in the corner and never shifts the label.
- Cells and picker segments are at least 28 px high (picker segments 24 px inside their frame), 44 px below `sm`.
