# Spec Delta

## MODIFIED Requirements

### Requirement: Effect switches

Global settings SHALL include an `Effects` group with two on/off switches, both on by default:
- `fx-status-animation` — the animated status gradients / stripes on session cards (running, unread, needs-input);
- `fx-selected-glow` — the rotating glow ring on the selected session card.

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
