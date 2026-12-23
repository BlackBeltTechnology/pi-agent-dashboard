# Spec Delta

## Purpose

Defines the sidebar header while Focus mode is on: the first row unchanged except that the notification control shows no question and review counts, and a second row with one search box, one filter panel and one add menu.

## ADDED Requirements

### Requirement: First row stays, without question and review counts

The first header row SHALL have the same controls in the same order as in the standard design, except that the notification control SHALL NOT show the question and review counts, which the "Waiting on you" list replaces (`focus-waiting-list`, `notification-center`). The rules of `sidebar-header` for its width, its icon buttons and the YOLO indicator SHALL hold.

#### Scenario: Focus control does not move

- **WHEN** Focus mode is turned on with two questions open
- **THEN** the Focus control SHALL be at the same position as before, and the notification control SHALL show no question count

### Requirement: Second row holds search, filter and add

The second header row SHALL contain one search box, the filter funnel and the add button, and nothing else. No tag area and no add button SHALL render between the header and the list. Every control of the standard second row and tag area SHALL be reachable within two activations and keep its `data-testid`.

#### Scenario: Nothing is lost

- **WHEN** the user opens the filter panel and then the add menu
- **THEN** the two search scopes, the Archived and Hidden toggles, every tag and phase filter, Add folder and New workspace SHALL each have been offered

### Requirement: One filter panel holds every list filter

The filter funnel SHALL open one panel with four labelled groups: Search (Sessions or Folders), Show (Archived, Hidden), Tags and Phase. The funnel SHALL carry a count of all filters that are on, tags and phases included, visible while the panel is closed (in the standard design it counts only its own two toggles). When any filter is on, the panel SHALL offer one control that clears them all. The search box placeholder SHALL name the active scope. Phase chips SHALL filter only and offer no removal; removing a tag everywhere, the chip limit and the hint for no match SHALL work as in the standard tag area.

#### Scenario: Active tag is never hidden

- **GIVEN** the user selected one tag and closed the panel
- **WHEN** the header renders
- **THEN** the funnel SHALL show the count 1

#### Scenario: Search folders

- **WHEN** the user switches Search to Folders
- **THEN** the search box SHALL filter folders and its placeholder SHALL say so
- **AND** a text typed in the other scope SHALL stay visible as a chip that can be cleared

### Requirement: One add menu

The add button SHALL open a menu with Add folder and New workspace, each keeping its existing test id and dialog. The filter row and the list SHALL offer no other add button; a workspace heading keeps its own (`focus-folder-section`). On a phone the button and its items SHALL be at least 44 by 44 CSS pixels.

#### Scenario: Create a workspace

- **WHEN** the user opens the add menu and activates New workspace
- **THEN** the New workspace dialog SHALL open

#### Scenario: Workspaces are not available

- **WHEN** creating workspaces is not offered
- **THEN** the menu SHALL contain Add folder only

#### Scenario: Nothing listed yet

- **WHEN** no folder is listed
- **THEN** the list SHALL also show Add folder as a full-width button, the one exception to this rule
