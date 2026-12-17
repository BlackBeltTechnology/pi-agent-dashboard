# Spec Delta

## MODIFIED Requirements

### Requirement: Only open mocks are imported
No document of the mock site SHALL import the `mock.tsx` of a decided (accepted or rejected)
mock when it loads, and an open document SHALL stop rendering a mock once it is decided. A
`decision.json` that is created, changed or deleted SHALL update open tabs in place, without a
page reload, to the new set of open mocks.

#### Scenario: Decided mock not requested
- **GIVEN** open mock `A` and accepted mock `B`
- **WHEN** the shell and a pane of `A` load
- **THEN** neither document requests `B`'s `mock.tsx`

#### Scenario: Reopened mock imported again
- **WHEN** `mock-decide reopen B` deletes `B`'s `decision.json` while a tab is open
- **THEN** the tab, without reloading, lists `B` and renders its frames when opened

#### Scenario: Shown mock decided
- **GIVEN** a tab showing open mock `A`
- **WHEN** `mock-decide reject A` writes `A`'s `decision.json`
- **THEN** the tab, without reloading, shows `A`'s closed entry `rejected by agent`

#### Scenario: Other mock decided
- **GIVEN** a tab showing mock `A` scrolled down with a pane playing
- **WHEN** mock `C` is accepted
- **THEN** `C` leaves the sidebar, and `A` keeps its scroll position and its playing pane

### Requirement: Archived mocks are never watched
The mock site's file watcher SHALL ignore `openspec/changes/archive/` and every path under it. A
change directory or mock directory that disappears (moved or deleted) SHALL drop its mocks from
open tabs in place, without a page reload.

#### Scenario: Archived change edited
- **WHEN** a file under `openspec/changes/archive/<date>-<name>/mockups/` changes while the site runs
- **THEN** the site does not reload

#### Scenario: Change archived while the site runs
- **GIVEN** an open mock under `openspec/changes/bar/mockups/`
- **WHEN** the change directory moves to `openspec/changes/archive/<date>-bar/`
- **THEN** open tabs drop that mock without a page reload
