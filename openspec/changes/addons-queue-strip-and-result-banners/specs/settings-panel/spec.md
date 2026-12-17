## ADDED Requirements

### Requirement: Settings pages fit a phone width
At a 375 px viewport, Settings page parts SHALL wrap instead of squeezing text into a narrow column. The page header SHALL wrap so the title keeps at least 12 rem and the actions move to their own line. The Add-ons tab bar SHALL stay on one line and scroll sideways; a tab label SHALL NOT break inside a word. An add-on row header SHALL wrap so the add-on name keeps at least 10 rem.

#### Scenario: Add-ons header on a phone
- **GIVEN** a 375 × 760 viewport
- **WHEN** the user opens `/settings/add-ons`
- **THEN** the "Add-ons" title renders on one line
- **AND** "Check for updates" renders on a line below the title, not beside a one-letter column

#### Scenario: Tab bar on a phone
- **GIVEN** a 375 × 760 viewport on `/settings/add-ons`
- **THEN** every tab label renders on one line, and the tab bar scrolls sideways to reach the last tab

#### Scenario: Add-on row on a phone
- **GIVEN** a 375 × 760 viewport on the Installed tab
- **THEN** the "pi (core agent)" name renders on one line and its badges wrap below it

#### Scenario: No squeezed text
- **WHEN** `/settings/add-ons` renders at 375 px on any tab
- **THEN** no visible text element is narrower than 24 px while holding more than one character
