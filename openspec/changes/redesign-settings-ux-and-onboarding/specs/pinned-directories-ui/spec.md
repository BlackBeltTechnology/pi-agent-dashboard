## MODIFIED Requirements

### Requirement: Pin toggle on directory group headers

Each directory group SHALL expose a pin toggle (Pin / Unpin) in its Folder settings (`directory-settings-page`, opened from the folder actions menu's first item "Folder settings"), not as an icon in the header row and not as an item in the folder actions menu. Its place in Folder settings is to be mocked and approved before build. The control SHALL read as pinning when the directory is unpinned and as unpinning when it is pinned. The control SHALL be present only where pinning is meaningful — that is, outside a workspace container.

The left side of the header SHALL continue to display a folder icon: `mdiFolderOpen` when the group is expanded, `mdiFolder` when collapsed.

Pinned state SHALL remain visually distinguishable on the header itself without a dedicated toggle button. The header SHALL retain a **non-interactive** `mdiPin` indicator when the directory is pinned, and render no indicator when it is not, so the user can still tell pinned groups apart at a glance.

This knowingly places `mdiPin` in two roles on one card: state in the header, and action in Folder settings. That is accepted as the least-bad option — a different indicator glyph would sever the visual link to the action that produces it. The two are distinguishable by interactivity: the header indicator is not a button and has no hover or focus affordance.

#### Scenario: Pinned directory group header

- **WHEN** a directory group is pinned and expanded
- **THEN** the left icon SHALL be `mdiFolderOpen`
- **AND** the header SHALL render a non-interactive `mdiPin` indicator
- **AND** that indicator SHALL NOT be focusable or activatable
- **AND** no pin toggle button SHALL render in the header row

#### Scenario: Unpinned group renders no indicator

- **WHEN** a directory group is not pinned
- **THEN** the header SHALL render no `mdiPin` indicator

#### Scenario: Unpin from the menu

- **GIVEN** a pinned directory outside any workspace
- **WHEN** the user opens its Folder settings and activates "Unpin"
- **THEN** the directory SHALL be unpinned
- **AND** the folder actions menu SHALL offer no pin item

#### Scenario: Pin from the menu

- **GIVEN** an unpinned directory outside any workspace
- **WHEN** the user opens its Folder settings and activates "Pin"
- **THEN** the directory SHALL be pinned

#### Scenario: Workspace-owned folder offers no pin item

- **GIVEN** a folder inside a workspace container
- **WHEN** its Folder settings open
- **THEN** no pin control SHALL render

#### Scenario: Pinned directory group header collapsed

- **WHEN** a directory group is pinned and collapsed
- **THEN** the left icon SHALL be `mdiFolder`
- **AND** the header SHALL render the non-interactive `mdiPin` indicator

#### Scenario: No duplicate pin indicator on left

- **WHEN** a directory group is pinned
- **THEN** the left side SHALL NOT display a pin icon — only the folder icon
