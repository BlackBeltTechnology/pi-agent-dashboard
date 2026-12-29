## ADDED Requirements

### Requirement: Tool-group choice and last-output switch on the Chat page

Workspace › Chat › Tool calls SHALL show one three-way control "Tool groups" (Auto / Keep last open / Folded) in place of the "Start tool groups folded" switch, and a switch "Open the last call's output". The first SHALL be the only control for `toolGroupDefaultCollapsed` and `keepLastToolGroupOpen`, the second the only one for `openLastToolCall`. Both SHALL commit through the `display-prefs` draft source and SHALL be found by settings search. The switch SHALL be disabled, with its value kept, while "Show what a tool returned" is off.

#### Scenario: Existing folded setting is shown
- **GIVEN** stored `toolGroupDefaultCollapsed = true`
- **WHEN** the Chat page opens
- **THEN** "Folded" SHALL be selected and the page SHALL NOT be dirty

#### Scenario: Choice is buffered until Save
- **WHEN** the user picks "Keep last open"
- **THEN** the Chat page SHALL be dirty and nothing SHALL be stored
- **AND** after Save the stored values SHALL be `toolGroupDefaultCollapsed: false` and `keepLastToolGroupOpen: true`

#### Scenario: Old search term still finds the control
- **WHEN** the user searches settings for "folded"
- **THEN** the "Tool groups" row SHALL be a result

### Requirement: Help control opens on the first tap

The shared `?` help control SHALL open on the first tap on a touch screen and close on the next one. It SHALL keep opening on hover and keyboard focus. A keyboard press on the open help's button SHALL close it. Escape while the help is open, however it was opened, SHALL close only the help; the menu or dialog around it SHALL stay open.

#### Scenario: First tap opens
- **GIVEN** a touch screen and a closed help
- **WHEN** the user taps the `?` once
- **THEN** the help SHALL be open
- **AND** a second tap SHALL close it

#### Scenario: Escape closes only the help
- **GIVEN** the help of a View menu heading is open, by hover, focus or tap
- **WHEN** the user presses Escape
- **THEN** the help SHALL close and the View menu SHALL stay open
- **AND** a second Escape SHALL close the menu
