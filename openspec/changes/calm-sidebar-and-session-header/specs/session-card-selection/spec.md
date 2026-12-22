# Spec Delta

## ADDED Requirements

### Requirement: Selected row has one outline

The selected session row SHALL be the only row with an outline, in the accent colour, on a neutral raised surface without a colour fill. Selecting a row SHALL NOT move or resize other parts of its title line.

#### Scenario: One selected row

- **WHEN** the list renders with a selected session
- **THEN** exactly one row SHALL carry the outline

#### Scenario: Contrast of the outline

- **WHEN** a selected row renders in any built-in theme, light or dark
- **THEN** the outline SHALL reach 3:1 against the sidebar surface

### Requirement: Optional glow on the selected row

When `fx-selected-glow` is on (`card-visual-effects`), the selected desktop row SHALL add the rotating rim and an outside-only glow. The glow SHALL NOT paint inside the row, change its height, or be clipped by the list. Under reduced motion both SHALL stay visible without rotating. A browser without conic gradients SHALL show a plain ring. Phone rows SHALL NOT show them.

#### Scenario: Glow switched on

- **GIVEN** `fx-selected-glow` is on
- **WHEN** a row is selected on desktop
- **THEN** the rim and glow SHALL show outside the row's edge, and the text SHALL keep its background

#### Scenario: Reduced motion

- **GIVEN** `fx-selected-glow` is on and the system requests reduced motion
- **WHEN** a row is selected
- **THEN** the rim SHALL be visible and SHALL NOT rotate

#### Scenario: Glow off

- **GIVEN** `fx-selected-glow` is off
- **WHEN** a row is selected
- **THEN** only the static outline SHALL show

## REMOVED Requirements

### Requirement: Selected session card visual indicator
**Reason**: The default is a single outline; the glow is optional and off by default.
**Migration**: See "Selected row has one outline" and "Optional glow on the selected row". The glow keeps its current tokens and layers.
