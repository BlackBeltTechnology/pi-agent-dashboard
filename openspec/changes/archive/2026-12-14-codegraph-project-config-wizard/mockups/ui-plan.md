# UI plan: Code graph config wizard

| Surface | Tokens | States |
|---|---|---|
| Wizard (in the Code graph folder panel) | `--bg-secondary`, `--bg-primary`, `--border-secondary`, `--border-subtle`, `--text-primary/secondary`, `tint-action-blue` | edit, saving, use defaults |
| Count table | `--severity-success-*` (indexed), `--severity-info-*` (excluded) | updates on pattern edit |
| Pill states | `--severity-warning-*` not configured, `--severity-info-*` busy (pid), `--severity-error-*` index failed | each a distinct word + action |

A11y: radiogroup for presets, labelled textareas, `aria-live` count line, `role=status` detail; no state by colour alone. Verify dark + light.
