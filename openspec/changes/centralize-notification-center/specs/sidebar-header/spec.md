# Spec Delta

## ADDED Requirements

### Requirement: Row 1 carries the notification control

The sidebar header's app-level control row SHALL always render the notification control (see `notification-center` and `pending-question-stack`) as the first control of row 1's right-hand group. At rest it SHALL use the header's icon-button recipe with a bell glyph, with a target of at least 44 by 44 CSS pixels on a phone. It SHALL open the notification panel, and SHALL NOT displace or replace any other row-1 control.

#### Scenario: At rest
- **WHEN** the sidebar header renders with nothing to notify
- **THEN** row 1 SHALL contain the control as a bell with the accessible name "Notifications", and every other row-1 control SHALL be present

#### Scenario: Present with open questions
- **GIVEN** three open questions
- **WHEN** the sidebar header renders
- **THEN** the control SHALL show 3 and its accessible name SHALL include "3 open questions"
- **AND** every other row-1 control SHALL still be present
- **AND** the control SHALL be the first of the right-hand group whether or not a YOLO session is active

## REMOVED Requirements

### Requirement: Row 1 carries an open-questions pill

**Reason**: The pill is now the always-visible notification control.
**Migration**: See "Row 1 carries the notification control". The `question-pill` test id stays.

## MODIFIED Requirements

### Requirement: Two-row header layout
The sidebar header SHALL render as two distinct rows within a single border-bottom container. Row 1 SHALL group its controls by purpose: a left brand group (π logo, Discord link), a divider, a left tools group (Appearance trigger, Focus toggle), and a right group (notification control, update badge, connection chip, Settings gear). Row 1 SHALL NOT clip or overflow any control at any sidebar width; when its controls do not fit on one line it SHALL wrap the right-hand group onto a further line instead. Row 1 SHALL stay on one line at sidebar widths ≥ 280 px without an available update, and ≥ 306 px with fewer than 10, with no open question, no review entry, no running worktree setup, no cached sudo password, no waiting device, a live connection, quiet remote access (local-only or LAN-only), and at ≥ 400 px in every state without a running worktree setup or a cached sudo password when the current server's name is at most 8 characters (such as "Local"). Outside those states row 1 MAY wrap, but SHALL still never clip.

The icon-only header controls (the Discord link, the Appearance trigger, the Focus toggle and the Settings gear in row 1, and the filter funnel in row 2) SHALL share one icon-button recipe: a 28 px square target, an 18 px glyph painted in `--text-secondary` (at least 3:1 against the header background), a `--bg-hover` fill on hover and while its popover is open, and, when pressed, the selected-chip recipe (`--text-primary` on `--accent-soft` with an `--accent` border). None of them SHALL paint with a Tailwind palette class. While row 1 is one line, adopting the recipe SHALL NOT change its height. The Electron runtime update badge SHALL show only its glyph in the sidebar header, keeping the version in its tooltip and accessible name. The connection chip's server name SHALL truncate at 96 px for a 400–479 px header and at 160 px from 480 px; the chip's tooltip and accessible name SHALL contain the full name at every width.

#### Scenario: Row 1 contains app-level controls
- **WHEN** the sidebar header renders
- **THEN** the first row SHALL contain, left to right: the π logo, the Discord link, a non-focusable divider, the Appearance trigger, the Focus toggle; then a right-aligned group of the notification control, the update badge (conditional), the connection chip, and the Settings gear as the right-most control
- **AND** the first row SHALL NOT contain a standalone ThemePicker, ThemeToggle, TunnelButton or InstallButton
- **AND** while a YOLO session is active the row SHALL additionally behave as required by "Row 1 carries an active-YOLO indicator", adding no visible control

#### Scenario: Row 1 stays on one line in the common state
- **GIVEN** one available update (none at 280 px), a live connection, quiet remote access, no open question, no review entry, no running worktree setup, no cached sudo password, no waiting device and a server name longer than 30 characters
- **WHEN** the sidebar renders at 280 px, 320 px, 411 px, 440 px, 491 px and 500 px wide
- **THEN** at every width row 1 SHALL be one line and every row-1 control SHALL be fully inside the row's visible box
- **AND** with the sidebar header narrower than 400 px the connection chip SHALL show no server name, while its accessible name still contains the server name

#### Scenario: Worst-case state never clips
- **GIVEN** two open questions, an available update, a lost connection, remote access failed, one waiting device and the current server named "Local", with no running setup and no cached sudo password
- **WHEN** the sidebar renders at 180 px, 280 px, 400 px, 411 px, 491 px and 500 px wide
- **THEN** at every width every row-1 control and every attention signal SHALL be fully visible
- **AND** at 400 px, 411 px, 491 px and 500 px row 1 SHALL be one line

#### Scenario: Header icon buttons share one size
- **WHEN** the sidebar header renders
- **THEN** the Discord link, the Appearance trigger, the Focus toggle, the Settings gear and the filter funnel SHALL each have a 28 × 28 px box and an 18 px glyph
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
- **THEN** the second row SHALL contain one search box with a Sessions/Folders scope toggle and a filter-funnel button
- **AND** the second row SHALL NOT contain a folder Pin+ button (relocated to the scroll list per `dashboard-add-buttons`)

#### Scenario: Row spacing
- **WHEN** both rows render
- **THEN** row 1 SHALL use compact padding and row 2 SHALL use normal padding, with no visible divider between them

#### Scenario: Every bell mark wraps instead of clipping
- **GIVEN** the worst-case state above, plus a running worktree setup, a cached sudo password and an unseen record
- **WHEN** the sidebar renders at 180 px, 280 px, 411 px and 500 px wide
- **THEN** row 1 MAY take a second line, and every control and mark SHALL be fully visible
