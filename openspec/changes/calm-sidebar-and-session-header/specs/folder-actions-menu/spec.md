# Spec Delta

## MODIFIED Requirements

### Requirement: Folder actions menu replaces the header action cluster

The folder header SHALL expose exactly one trailing control: a folder actions menu trigger.

Every directory mutation on the card SHALL be reachable from that menu, or from Folder settings (`directory-settings-page`), which the menu's first item "Folder settings" opens, and SHALL NOT also render as a standalone control on the card. The only mutation permitted outside the menu is the tier-0 banner's own call to action, which exists precisely because the folder cannot proceed without it. The init and cleanup controls that formerly sat on the deleted `FolderActionBar` are no longer an exception: initialization renders in the tier-0 banner, and cleanup is an item in this menu's `DIRECTORY` group.

The previous carve-out — that the slot pills' own action buttons were "outside its scope and continue to render" — no longer holds. Every slot action is now an item in this menu, and the pill grid is state-only.

**Accepted duplication.** The `AddToWorkspaceMenu` popover already offers its own
remove-from-workspace entry. The gesture is reachable both from that popover and from the folder
actions menu's workspace group. Both SHALL continue to work and SHALL have identical effect.

Activating the trigger SHALL stop click propagation so it neither navigates to the directory
home page nor toggles the folder's collapsed state.

Menu open state SHALL be keyed per folder scope so opening one folder's menu never opens
another's.

#### Scenario: Cluster is a single control

- **WHEN** a folder header renders its trailing cluster
- **THEN** exactly one control SHALL render in the cluster
- **AND** the urgency-sort, pin, add-to-workspace, remove-from-workspace and directory-settings controls SHALL NOT render as separate cluster buttons

#### Scenario: No mutation control renders outside the menu

- **WHEN** an expanded folder card renders
- **THEN** no mutation control SHALL render outside the folder actions menu, other than the tier-0 banner's call to action, the commit action of the branch line, the recovery action of the OpenSpec line and the start buttons
- **AND** the slot pills SHALL render no action buttons
- **AND** pin, Group sessions by, Project setup, refresh and KB index actions SHALL be reachable through the menu's "Folder settings" item

#### Scenario: The card carries no separate init or cleanup row

- **WHEN** an expanded folder card renders
- **THEN** no action row SHALL render between the name line and the plugin tiles other than the tier-0 banner and the OpenSpec line

#### Scenario: Opening the menu neither navigates nor collapses

- **GIVEN** an expanded folder
- **WHEN** the user activates the folder actions trigger
- **THEN** the menu SHALL open
- **AND** the client SHALL NOT navigate to the directory home page
- **AND** the folder SHALL remain expanded

#### Scenario: Menus are scoped per folder

- **GIVEN** two folder headers rendered in the sidebar
- **WHEN** the user opens one folder's actions menu
- **THEN** the other folder's menu SHALL remain closed
