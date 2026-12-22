# Spec Delta

## MODIFIED Requirements

### Requirement: Pin toggle on directory group headers

Each directory group SHALL expose its pin control in its Folder settings (`directory-settings-page`, opened from the folder actions menu's first item "Folder settings"), not as an icon in the header row and not as a pin item in the folder actions menu. An unpinned directory SHALL show "Pin"; a pinned one SHALL show "Remove from sidebar" (never "Unpin"), which behaves like the folder actions menu item, including its confirm when sessions are running. "Pin" SHALL be present only outside a workspace container.

The left side of the header SHALL show the collapse chevron and no folder icon.

Pinned state SHALL remain visually distinguishable on the header itself without a dedicated toggle button. The header SHALL retain a **non-interactive** `mdiPin` indicator when the directory is pinned, and render no indicator when it is not, so the user can still tell pinned groups apart at a glance. The indicator SHALL use the secondary text colour, not an accent.

This knowingly places `mdiPin` in two roles on one card: state in the header, and action in Folder settings. That is accepted as the least-bad option — a different indicator glyph would sever the visual link to the action that produces it. The two are distinguishable by interactivity: the header indicator is not a button and has no hover or focus affordance.

#### Scenario: Pinned directory group header

- **WHEN** a directory group is pinned and expanded
- **THEN** the left control SHALL be the expanded chevron
- **AND** the header SHALL render a non-interactive `mdiPin` indicator
- **AND** that indicator SHALL NOT be focusable or activatable
- **AND** no pin toggle button SHALL render in the header row

#### Scenario: Unpinned group renders no indicator

- **WHEN** a directory group is not pinned
- **THEN** the header SHALL render no `mdiPin` indicator

#### Scenario: Unpin from the menu

- **GIVEN** a pinned directory outside any workspace
- **WHEN** the user opens its Folder settings and activates "Remove from sidebar"
- **THEN** the directory SHALL be unpinned (`unpin_directory`), after the same confirm as the menu item when any of its sessions is not `ended`
- **AND** no control SHALL read "Unpin"
- **AND** the folder actions menu SHALL offer no pin item besides its last item "Remove from sidebar"

#### Scenario: Pin from the menu

- **GIVEN** an unpinned directory outside any workspace
- **WHEN** the user opens its Folder settings and activates "Pin"
- **THEN** the directory SHALL be pinned

#### Scenario: Workspace-owned folder offers no pin item

- **GIVEN** a folder inside a workspace container
- **WHEN** its Folder settings open
- **THEN** no "Pin" control SHALL render
- **AND** no control SHALL read "Unpin"

#### Scenario: Pinned directory group header collapsed

- **WHEN** a directory group is pinned and collapsed
- **THEN** the left control SHALL be the collapsed chevron
- **AND** the header SHALL render the non-interactive `mdiPin` indicator

#### Scenario: No duplicate pin indicator on left

- **WHEN** a directory group is pinned
- **THEN** the left side SHALL NOT display a pin icon, only the chevron
