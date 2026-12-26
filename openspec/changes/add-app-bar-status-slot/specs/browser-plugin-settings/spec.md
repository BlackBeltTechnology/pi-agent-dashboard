# Spec Delta

## ADDED Requirements

### Requirement: Relay snapshot stays current with no badge mounted

The client relay status snapshot SHALL be fed by a shell-level subscription that does not depend on the app-bar badge being mounted. It SHALL be refreshed when the shell connection becomes connected, so a snapshot from before a disconnect does not persist. If that refresh fails, the snapshot SHALL be cleared. The app-bar badge SHALL appear and disappear with the snapshot, without a session broadcast.

#### Scenario: First tab shows the badge
- **WHEN** the relay reports zero tabs and a `browser_relay_status` message then reports one tab, with no session broadcast
- **THEN** the app-bar browser relay badge SHALL appear

#### Scenario: Status received while the badge is unmounted
- **GIVEN** the sidebar is collapsed, so no app-bar badge is mounted
- **WHEN** a `browser_relay_status` message reports one tab and the user then expands the sidebar
- **THEN** the badge SHALL show one tab without a further status request

#### Scenario: Last tab closing hides the badge
- **WHEN** the badge is showing and a `browser_relay_status` message reports zero tabs
- **THEN** the app-bar browser relay badge SHALL disappear

#### Scenario: Refresh after reconnect
- **WHEN** the snapshot holds one tab and the shell connection drops and reconnects while the relay now reports zero tabs
- **THEN** the snapshot SHALL be refreshed to zero tabs and no badge SHALL show

#### Scenario: Failed refresh clears the snapshot
- **WHEN** the snapshot holds one tab, the shell reconnects, and the relay status refresh request fails
- **THEN** the snapshot SHALL be cleared and no badge SHALL show

## MODIFIED Requirements

### Requirement: Browser badge lists relay tabs to open in the pane

The `browser-relay-badge` SHALL render once, in the sidebar app bar (`app-bar-status` slot), as an app-bar chip (globe glyph, tab count), and SHALL NOT render on session cards. It SHALL be shown while at least one relay instance has at least one listed tab. Its `aria-label` SHALL name the action and the tab count. Activating it SHALL open a menu listing every live relay tab (title, state indicator) with an "Open in pane" action per tab, plus "Open all in pane". The target pane SHALL be the selected session's, else that of the session most recently selected in this page load (recorded even while the badge is unmounted, ignored once that session no longer exists), and the menu SHALL name the target session. "Open all in pane" SHALL open every listed tab in the target pane, in list order, without duplicating already-open ones, leaving the last one active. With no target both actions SHALL be disabled and the menu SHALL say that a session must be opened first. Activating the badge SHALL NOT replace the chat with any browser surface.

#### Scenario: One badge regardless of session count
- **GIVEN** one relay instance with two listed tabs and five sessions in the sidebar
- **WHEN** the dashboard renders
- **THEN** exactly one browser relay badge SHALL be visible, in the app bar, and no session card SHALL show a browser relay badge

#### Scenario: Open one tab from the badge
- **GIVEN** session `S` is selected
- **WHEN** the user activates the app-bar badge and chooses "Open in pane" for tab 42 of `inst-1`
- **THEN** session `S` SHALL stay selected and its pane SHALL show `browser:inst-1:42` as the active tab, with the chat still visible in the split

#### Scenario: Open all
- **GIVEN** session `S` is selected
- **WHEN** two relay tabs are listed, one is already open in `S`'s pane, and the user chooses "Open all in pane"
- **THEN** `S`'s pane SHALL contain exactly one tab per relay tab, with the second listed tab active

#### Scenario: Phone list view after leaving a session
- **GIVEN** on a phone the user opened session `S`, then went back to the session list
- **WHEN** the user opens the badge menu and chooses "Open in pane" for tab 42 of `inst-1`
- **THEN** the menu SHALL name `S` as the target, and `S` SHALL open with `browser:inst-1:42` as its active pane tab

#### Scenario: Session selected while the sidebar is collapsed
- **GIVEN** the user selected session `S` with the sidebar collapsed, then opened Settings
- **WHEN** the user expands the sidebar and opens the badge menu
- **THEN** the menu SHALL name `S` as the target

#### Scenario: Remembered session is gone
- **GIVEN** no session is selected and the most recently selected session has been removed
- **WHEN** the user opens the badge menu
- **THEN** the pane actions SHALL be disabled with the same hint as when no session was opened

#### Scenario: No session opened yet
- **GIVEN** no session has been selected in this page load
- **WHEN** the user opens the badge menu
- **THEN** every tab SHALL still be listed, "Open in pane" and "Open all in pane" SHALL be disabled, and the menu SHALL show a hint that a session must be opened first

#### Scenario: Keyboard use
- **WHEN** the badge has focus and the user presses Enter, then the arrow keys and Enter
- **THEN** the menu SHALL open, its items SHALL be traversable, and Enter SHALL perform the focused item's action

#### Scenario: No tabs, no badge
- **WHEN** no relay instance lists a tab
- **THEN** the app bar SHALL contain no browser relay element
