# UI plan — add-provider-env-config

Approved mock: `2026-11-30-provider-env-config/mock.tsx` (serve with `serve_mock_site{}`).
Rule: compose shipped components only. No hand-written chips, pickers or status lines. The footer buttons are `PaneShell`'s own (not exported; the mock copies its classes until the pane lives inside it).

## Grounding (today)

| Surface | Source | Today |
|---|---|---|
| Add-provider dialog, api-key pane | `components/settings/ProviderAddDialog.tsx` `PaneShell` + `ApiKeyPane` | One password input + `envVar` hint. |
| Connected row | `components/settings/ProviderAuthSection.tsx` `AuthRow` | Name, badge, masked key, Edit, Remove. |
| Path picker | `components/primitives/PathPicker.tsx`, `PathPickerDialog.tsx` | Directories only, dot entries hidden. |

## Rules (cited)

- **Ask only for what cannot be found** (Nielsen #5 error prevention, #6 recognition over recall): the server
  checks the host first (gcloud login, AWS profiles, key file contents); the pane preselects and shows the result.
- **Show only what the chosen method needs** (progressive disclosure, NN/g; Hick's law).
- **No variable names, no explanations in the pane.** Names live under Advanced only. One line of feedback per
  input, in the field's own hint/error slot.
- **Prevent, don't scold:** the primary action stays disabled until the setup is complete; no "Missing N" pill.
- **Secrets are write-only** (OWASP ASVS 8.3): a stored secret shows masked in Advanced; never returned.

## Components (all shipped)

| Element | Component |
|---|---|
| Dialog + footer (Back, Add provider) | `ProviderAddDialog` `PaneShell` |
| Sign in with / Region / Profile | `SelectField` (`dashboard-plugin-runtime/settings-fields.tsx`) |
| Key file, API key | `TextField` (`mono`); key-file project/account in `hint`, reason in `error`; Browse opens `PathPickerDialog` in file mode |
| gcloud login found | `SettingsFacts` (Project, Account) |
| gcloud login missing | `SettingsNotice tone="warning"` + `SettingsCopyButton` + Check again |
| Advanced | `<details>` + `TextAreaField` (`NAME=value` per line) |
| Key check failed | `SettingsNotice tone="warning"` in the pane; one-line warning text on the row (no pill: `provider-connection-test`) |
| Connected list | `ProviderAuthSection` / `AuthRow` (unchanged actions) |

## States

| Surface | States |
|---|---|
| Add pane | checking host · method preselected · key file read (hint) · wrong file (error) · login missing (notice) · incomplete (Add disabled) · key check failed (notice) · server refusal (inline) |
| Row at rest | ready (no warning) · not ready / key check failed (one-line warning text) |

## Breakpoints / themes

375, 768, 1440. Base dark, Base light, one non-base palette.
- The mock opens today's `PathPickerDialog` (directories only): file mode is specified, not mockable until it exists.
