# Spec Delta

## MODIFIED Requirements

### Requirement: Effect switches

Global settings SHALL include an `Effects` group with two on/off switches, both off by default:
- `fx-status-animation` — the animated status gradients / stripes on session rows (running, unread, needs-input);
- `fx-selected-glow` — the rotating glow ring on the selected session row.

A stored value, on or off, SHALL be kept. Without a stored value the new default SHALL apply.

The values SHALL persist server-side with the global card-section defaults when the user saves Settings, and sync to every browser once saved. They SHALL be global only: the per-folder Session cards page SHALL NOT offer them, resolution SHALL ignore any folder override for these ids, and the server SHALL reject a folder-scoped write for them without mutating state. While Focus mode is on, a focus profile value for these ids SHALL take precedence.

#### Scenario: Turn off animated gradients

- **GIVEN** `fx-status-animation` on and a streaming session
- **WHEN** the user switches `fx-status-animation` off and saves
- **THEN** that session's card SHALL show no animated gradient or stripe
- **AND** other browsers SHALL apply the change without reload

#### Scenario: Folder-scoped effect write rejected

- **WHEN** a browser sends a visibility message for `fx-status-animation` with folder path `/a`
- **THEN** preferences SHALL NOT change and no broadcast SHALL occur

#### Scenario: Turn off selected glow only

- **WHEN** the user switches `fx-selected-glow` off, leaves `fx-status-animation` on, and saves
- **THEN** the selected card SHALL show no rotating glow ring
- **AND** unread / running cards SHALL keep their animated status gradients

#### Scenario: Unsaved effect switch changes only the preview

- **WHEN** the user switches `fx-status-animation` off without saving
- **THEN** the Session cards preview SHALL stop animating and the sidebar cards SHALL keep animating

#### Scenario: Fresh install

- **GIVEN** no stored value for either effect
- **WHEN** a streaming session is selected
- **THEN** its row SHALL show no gradient, no tint and no glow

#### Scenario: Stored choice survives the new default

- **GIVEN** `fx-selected-glow` is stored as on
- **WHEN** the dashboard is updated
- **THEN** the selected row SHALL still glow

### Requirement: Flat fallback preserves meaning

When an effect is off, the row SHALL still convey the same state without a gradient, tint or glow: the status shape, its word and the sentence SHALL say running, unread or needs input, and the selected row SHALL keep a static outline. Turning effects off SHALL NOT change any status colour, shape or text. The small pulse of the working shape is not one of these effects.

#### Scenario: Unread still distinguishable

- **GIVEN** `fx-status-animation` off
- **WHEN** a session becomes unread
- **THEN** its row SHALL show the "To review" shape
- **AND** no gradient SHALL run on that row

#### Scenario: Needs-input still distinguishable

- **GIVEN** `fx-status-animation` off
- **WHEN** a session waits on an inline `ask_user` prompt
- **THEN** its row SHALL show the needs-you shape, distinct in form and colour from a running row's shape

#### Scenario: Selected still distinguishable

- **GIVEN** `fx-selected-glow` off
- **WHEN** the user selects a row
- **THEN** the row SHALL show a static outline
