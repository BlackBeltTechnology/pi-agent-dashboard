## ADDED Requirements

### Requirement: Browse search bar matches its Settings surface
The pinned Browse search bar SHALL paint the background of the surface it sits on: the Settings or Folder settings window panel on desktop and the settings page on a phone. It SHALL NOT show as a lighter or darker box while the list scrolls under it. Browse and the Installed tab SHALL use the same search field (icon, size, border and fill).

#### Scenario: Desktop window
- **GIVEN** Settings is open as a window in the dark theme
- **WHEN** the user scrolls the Browse list under the pinned search bar
- **THEN** the bar's background equals the window panel's background

#### Scenario: Phone page
- **GIVEN** a 375 × 760 viewport in the dark theme
- **WHEN** the user scrolls the Browse list
- **THEN** the bar's background equals the Settings page background

#### Scenario: Folder settings
- **GIVEN** Folder settings › Add-ons is open as a window
- **WHEN** the user scrolls the Browse list
- **THEN** the bar's background equals the window panel's background

#### Scenario: Same field on both tabs
- **WHEN** the user switches between Installed and Browse
- **THEN** both search fields have the same height, border, fill and icon
