# Spec Delta

## MODIFIED Requirements

### Requirement: Retired setup dialog test ids are replaced on the cards
The dialog test ids `gateway-done`, `remote-access-back` and `gateway-dialog-error` are retired: no element SHALL carry them. An expanded way-in card SHALL collapse only through its header toggle, which exposes its expanded state to assistive technology; the card SHALL show no separate Collapse button and no element SHALL carry `remote-access-card-<way>-collapse`. Its error SHALL carry `remote-access-card-<way>-error` (replacing `gateway-dialog-error`), `<way>` being `wifi`, `mesh` or `public`. `gateway-done` and `remote-access-back` have no replacement.

#### Scenario: Collapsing an expanded card
- **GIVEN** "Anyone with the link" is expanded
- **WHEN** the operator activates the card's header toggle
- **THEN** the card SHALL collapse and no element SHALL carry `gateway-done`, `remote-access-back` or `gateway-dialog-error`

#### Scenario: No Collapse button in an expanded card
- **WHEN** the operator expands "Only my devices"
- **THEN** the card SHALL show no "Collapse" button below its steps
- **AND** the header toggle SHALL report the card as expanded

### Requirement: Retired landing and wizard test ids are replaced on the cards
No element SHALL carry `remote-access-landing`, `remote-access-wizard`, `remote-access-fold` or any id starting `remote-access-task-` or `remote-access-step-`. Each way in SHALL carry `remote-access-card-<way>` (replacing a task row), and each step `remote-access-card-<way>-step-<id>` (replacing step, step-open, step-body and fold). `remote-access-step-close` has no replacement: the card's header toggle collapses it.

#### Scenario: Expanded card carries card ids only
- **WHEN** the operator expands "On my Wi-Fi"
- **THEN** its steps SHALL carry `remote-access-card-wifi-step-<id>`
- **AND** no element SHALL carry `remote-access-landing`, `remote-access-wizard`, `remote-access-fold` or an id starting `remote-access-task-` or `remote-access-step-`
