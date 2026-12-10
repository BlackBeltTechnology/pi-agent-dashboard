## MODIFIED Requirements

### Requirement: Hermes raw-JSON view and missing models follow the contract
The raw-JSON view SHALL be a dialog with `role="dialog"`, `aria-modal="true"`, a labelled title, a focus trap, Escape-to-close that returns focus to the "View raw JSON" control, and an `--bg-overlay` scrim, with no `bg-black/*` or other palette class. When the model list is empty, the Model override field SHALL show a warning notice (never info-tone) with an action that opens the Providers settings. The DEFAULT badge, per-field reset, "inherit session model" action and unknown-model preservation required by the existing hermes requirements SHALL be kept, rendered through `FieldShell`'s `state` and `onReset` and the field's own controls. The section SHALL pass the contrast, size and focus probes in every listed theme and width in these states: loading, load error, populated, invalid with unsaved changes, models unavailable, and raw-JSON dialog open. Every existing `hermes-*` test id SHALL still render in its state.

#### Scenario: Dialog traps focus and closes on Escape
- **WHEN** the raw-JSON dialog is open and the user presses Tab repeatedly, then Escape
- **THEN** focus stays inside the dialog while open, and after Escape the dialog is closed and "View raw JSON" has focus

#### Scenario: No models offers a way forward
- **WHEN** `GET /api/models` returns an empty list
- **THEN** the Model override field shows a notice with an "Open Providers" action

#### Scenario: Probes pass in every state
- **WHEN** the capture spec probes each listed state in every listed theme and width
- **THEN** every contrast, size and focus failure list is empty
