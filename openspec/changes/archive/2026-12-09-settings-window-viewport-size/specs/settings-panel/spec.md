## MODIFIED Requirements

### Requirement: Settings opens as a window over the dimmed dashboard
On desktop the Settings panel SHALL render as a window centred over the dimmed dashboard, sized from the viewport and never smaller than the earlier 1040 × 760 window: its width SHALL be 85% of the viewport width, but at least 1040 px and at most 1360 px, and never wider than the viewport minus a 16 px gap on each side; its height SHALL be the smaller of 88% of the viewport height and 900 px. The window SHALL have rounded corners, a border and a shadow. The dashboard behind it SHALL stay visible through the scrim. The header SHALL show "Esc to close". When the rail or the page scrolls, its bottom edge SHALL fade out instead of cutting a row.

#### Scenario: Wide screen keeps the window size
- **GIVEN** a 2560 × 1440 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1360 px wide and 900 px tall, centred
- **AND** the dashboard SHALL be visible, dimmed, around it

#### Scenario: Common desktop screen fills most of the viewport
- **GIVEN** a 1920 × 1080 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1360 px wide and 900 px tall, centred

#### Scenario: Mid-size screen follows the viewport
- **GIVEN** a 1440 × 900 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1224 px wide (85% of 1440) and 792 px tall (88% of 900), centred

#### Scenario: Window never shrinks below the earlier width
- **GIVEN** a 1100 × 800 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1040 px wide (the floor, not 85% of 1100) and 704 px tall (88% of 800), centred

#### Scenario: Small desktop screen keeps the earlier size
- **GIVEN** a 1024 × 768 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 992 px wide (the viewport minus the 16 px side gaps) and about 676 px tall (88% of 768), centred

#### Scenario: Scrolling rail fades instead of cutting
- **GIVEN** the rail has more items than fit
- **WHEN** the rail renders
- **THEN** its bottom edge SHALL fade out and no row SHALL end in a hard cut

### Requirement: Every Settings page fits the window
Every built-in Settings page SHALL fit the Settings window width: no element SHALL extend past the window's right edge and no page SHALL scroll sideways. The page content column SHALL be up to 880 px wide. Long names and paths SHALL wrap or truncate within their row.

#### Scenario: No page overflows sideways
- **WHEN** each built-in Settings page renders in the Settings window of a 1024 × 768, a 1440 × 900 and a 1920 × 1080 viewport
- **THEN** no element SHALL extend past the window's right edge

#### Scenario: Page column uses the wider window
- **GIVEN** a 1920 × 1080 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the page content column SHALL be 880 px wide
