# UI plan

| Surface | Tokens | States |
|---|---|---|
| Folder banner, refused approval (`WorktreeInitChip` in `FolderActionBanner`) | `--severity-error-{bg,fg,border}`; reason text `--text-secondary` | not allowed here, no answer, connection lost, not saved |
| Setup prompt (`WorktreeInitScriptPrompt`) | unchanged | unchanged |

- Error message rule: plain language, what happened, what to do next (Nielsen heuristic 9).
- No new token. Title, glyph and button inherit the banner colour, as the shipped chip does.
