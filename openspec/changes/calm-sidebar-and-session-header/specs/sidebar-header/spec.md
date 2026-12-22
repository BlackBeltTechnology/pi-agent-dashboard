# Spec Delta

## ADDED Requirements

### Requirement: Header controls stay within two activations
Every former header control SHALL remain functional and reachable from the sidebar header within at most two activations: directly in row 1, or as an item in a popover opened from a row-1 or row-2 trigger. Each control SHALL keep its existing `data-testid`.

#### Scenario: No controls removed

- **WHEN** the sidebar header renders with all features enabled
- **THEN** the π logo, Discord link, Appearance trigger, Focus toggle, connection chip and Settings gear SHALL be present in row 1
- **AND** opening the Appearance dropdown SHALL expose the color-mode choice (Light / System / Dark) and every palette
- **AND** opening the connection chip SHALL expose the server list, "Manage servers…", the Remote access item and, when installable, the Install as app item
- **AND** opening the filter funnel SHALL expose the search scope, the Archived and Hidden toggles, and the tag and phase filters
- **AND** opening the add button SHALL expose Add folder and New workspace

#### Scenario: Conditional controls still conditional

- **WHEN** InstallButton conditions are not met (already installed or not installable)
- **THEN** the connection menu SHALL NOT render an Install as app item, same as current behavior

#### Scenario: Remote access item opens the existing dialog

- **WHEN** the user opens the connection chip and activates the Remote access item
- **THEN** the menu SHALL close, Settings SHALL open on Security & access › Remote access (the page that replaces the retired Remote access dialog), and focus SHALL move into Settings
- **AND** no Remote access dialog SHALL open
- **AND** closing Settings SHALL return focus to the connection chip that opened it when that chip is still visible, otherwise to a visible connection chip

#### Scenario: Access items are reachable by keyboard

- **GIVEN** the connection menu is open with an installable PWA
- **WHEN** the user presses ArrowDown repeatedly from the first server entry
- **THEN** focus SHALL move through every server entry, "Manage servers…", Remote access and Install as app, skipping the non-focusable Access group label

### Requirement: One filter panel holds every list filter

The filter funnel SHALL open one panel with four labelled groups: Search (Sessions or Folders), Show (Archived, Hidden), Tags and Phase. The funnel SHALL carry a count of the filters that are on, visible while the panel is closed. When any filter is on, the panel SHALL offer one control that clears them all. The search box placeholder SHALL name the active scope.

#### Scenario: Active tag is never hidden

- **GIVEN** the user selected one tag and closed the panel
- **WHEN** the header renders
- **THEN** the funnel SHALL show the count 1

#### Scenario: Search folders

- **WHEN** the user switches Search to Folders
- **THEN** the search box SHALL filter folders and its placeholder SHALL say so
- **AND** a text typed in the other scope SHALL stay visible as a chip that can be cleared

### Requirement: One add menu

The add button SHALL open a menu with Add folder and New workspace, each keeping its existing test id and dialog. On a phone the button and its items SHALL be at least 44 by 44 CSS pixels.

#### Scenario: Create a workspace

- **WHEN** the user opens the add menu and activates New workspace
- **THEN** the New workspace dialog SHALL open

#### Scenario: Workspaces are not available

- **WHEN** creating workspaces is not offered
- **THEN** the menu SHALL contain Add folder only

#### Scenario: Nothing listed yet

- **WHEN** no folder is listed
- **THEN** the list SHALL also show Add folder as a full-width button

## MODIFIED Requirements

### Requirement: Two-row header layout
The sidebar header SHALL render as two distinct rows within a single border-bottom container. Row 1 SHALL group its controls by purpose: a left group (π logo, connection chip) and a right group (update badge, Focus toggle, Appearance trigger, Discord link, Settings gear). Row 1 SHALL NOT clip or overflow any control at any sidebar width; when its controls do not fit on one line it SHALL wrap the right-hand group onto a further line instead. Row 1 SHALL stay on one line at sidebar widths ≥ 280 px with no waiting device, a live connection, quiet remote access (local-only or LAN-only) and an update count below 10, and at ≥ 400 px in every state when the current server's name is at most 8 characters (such as "Local"). Outside those states row 1 MAY wrap, but SHALL still never clip.

The icon-only header controls (the Discord link, the Appearance trigger, the Focus toggle and the Settings gear in row 1, and the filter funnel and the add button in row 2) SHALL share one icon-button recipe: a 28 px square target on desktop and a 44 px one on a phone, where row 1 MAY wrap, an 18 px glyph painted in `--text-secondary` (at least 3:1 against the header background), a `--bg-hover` fill on hover and while its popover is open, and, when pressed, the selected-chip recipe (`--text-primary` on `--accent-soft` with an `--accent` border). None of them SHALL paint with a Tailwind palette class. While row 1 is one line, adopting the recipe SHALL NOT change its height. The Electron runtime update badge SHALL show only its glyph in the sidebar header, keeping the version in its tooltip and accessible name. The connection chip's server name SHALL truncate at 96 px for a 400–479 px header and at 160 px from 480 px; the chip's tooltip and accessible name SHALL contain the full name at every width.

#### Scenario: Row 1 contains app-level controls

- **WHEN** the sidebar header renders
- **THEN** the first row SHALL contain, left to right: the π logo and the connection chip; then a right-aligned group of the update badge (conditional), the Focus toggle, the Appearance trigger, the Discord link, and the Settings gear as the right-most control
- **AND** the first row SHALL NOT contain a standalone ThemePicker, ThemeToggle, TunnelButton or InstallButton
- **AND** while a YOLO session is active the row SHALL additionally behave as required by "Row 1 carries an active-YOLO indicator", adding no visible control

#### Scenario: Row 1 stays on one line in the common state

- **GIVEN** one available update, a live connection, quiet remote access, no waiting device and a server name longer than 30 characters
- **WHEN** the sidebar renders at 280 px, 320 px, 411 px, 440 px, 491 px and 500 px wide
- **THEN** at every width row 1 SHALL be one line and every row-1 control SHALL be fully inside the row's visible box
- **AND** with the sidebar header narrower than 400 px the connection chip SHALL show no server name, while its accessible name still contains the server name

#### Scenario: Worst-case state never clips

- **GIVEN** an available update, a lost connection, remote access failed, one waiting device and the current server named "Local"
- **WHEN** the sidebar renders at 180 px, 280 px, 400 px, 411 px, 491 px and 500 px wide
- **THEN** at every width every row-1 control and every attention signal SHALL be fully visible
- **AND** at 400 px, 411 px, 491 px and 500 px row 1 SHALL be one line

#### Scenario: Header icon buttons share one size

- **WHEN** the sidebar header renders on desktop
- **THEN** the Discord link, the Appearance trigger, the Focus toggle, the Settings gear, the filter funnel and the add button SHALL each have a 28 × 28 px box and an 18 px glyph
- **AND** each glyph's colour SHALL reach at least 3:1 against the header background in `{base,dark}`, `{base,light}` and `{nord,dark}`

#### Scenario: A tunnel at the narrowest width wraps instead of clipping

- **GIVEN** remote access reaches the internet, one available update and a live connection
- **WHEN** the sidebar renders at 280 px wide
- **THEN** every row-1 control SHALL be fully visible, on one line or with the right-hand group wrapped onto a further line

#### Scenario: Electron update badge stays compact

- **GIVEN** the Electron app has dashboard version 0.12.3 available
- **WHEN** the sidebar header renders
- **THEN** the runtime update badge SHALL show its glyph and no version text, and its tooltip and accessible name SHALL contain "0.12.3"

#### Scenario: Row 2 contains filter controls

- **WHEN** the sidebar header renders
- **THEN** the second row SHALL contain one search box, the filter-funnel button and the add button, and nothing else

#### Scenario: Row spacing

- **WHEN** both rows render
- **THEN** row 1 SHALL use compact padding and row 2 SHALL use normal padding, with no visible divider between them

## REMOVED Requirements

### Requirement: All existing controls preserved
**Reason**: Replaced to include the add button and the filter panel.
**Migration**: See "Header controls stay within two activations". Test ids are kept.

### Requirement: Row 1 carries an open-questions pill
**Reason**: Open questions are listed in the "Waiting on you" section directly under the header.
**Migration**: See `pending-question-stack`.
