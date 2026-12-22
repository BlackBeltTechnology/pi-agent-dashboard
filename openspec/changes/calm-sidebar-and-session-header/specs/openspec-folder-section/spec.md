# Spec Delta

## MODIFIED Requirements

### Requirement: Folder group header shows OpenSpec section

Each folder group in the session list SHALL render a `FolderOpenSpecSection` component in the
folder header, below the branch line and above the plugin tiles, driven by the cwd's broadcast
readiness state (see `openspec-readiness`).

The previous gate — render only when `initialized: true` or `pending: true` — is retired. It
made the two states a user must act on (`ABSENT`, `BROKEN`) the two states with no affordance.

The section SHALL NOT render for `GLOBAL_OFF`, for `OPTED_OUT`, or for `ABSENT` when
`offerInitialization` is `false`. It SHALL render in every other state.

The section SHALL render as one detail line in every state (icon, value, one action, plus dismiss where a state offers it), in the
same columns as the branch line. When READY, its value SHALL be the number of open changes and SHALL
open the board. It SHALL NOT render as a banner in any state, because a directory whose OpenSpec is
missing or broken is not blocked from proceeding.

#### Scenario: Directory with initialized OpenSpec

- **WHEN** a folder group is rendered for a cwd whose readiness state is `READY`
- **THEN** a `FolderOpenSpecSection` SHALL be rendered showing the number of open changes

#### Scenario: Directory with openspec dir but slow poll pending

- **WHEN** a folder group is rendered for a cwd whose readiness state is `PENDING`
- **THEN** a `FolderOpenSpecSection` SHALL be rendered showing a loading spinner and no
  action

#### Scenario: Directory without OpenSpec now offers initialization

- **WHEN** a folder group is rendered for a cwd whose readiness state is `ABSENT` and
  `offerInitialization` is `true`
- **THEN** a `FolderOpenSpecSection` SHALL be rendered showing a not-set-up label, an
  Initialize action, and a dismiss action
- **AND** it SHALL NOT render a change count or a navigation affordance to the board

#### Scenario: Fleet switch suppresses the offer

- **WHEN** a folder group is rendered for a cwd whose readiness state is `ABSENT` and
  `offerInitialization` is `false`
- **THEN** no OpenSpec section SHALL be rendered in the folder header

#### Scenario: Directory without OpenSpec

- **WHEN** a folder group is rendered for a cwd whose OpenSpec data carries no `readiness`
  (an older server) and reports neither `initialized: true` nor `pending: true`
- **THEN** no OpenSpec section SHALL be rendered in the folder header
- **AND** no disabled or stale state SHALL be inferred from the absent data — the
  pre-readiness hide behaviour is preserved verbatim for legacy payloads

#### Scenario: Globally disabled renders nothing

- **WHEN** a folder group is rendered for a cwd whose readiness state is `GLOBAL_OFF`
- **THEN** no OpenSpec section SHALL be rendered in the folder header

#### Scenario: Opted-out directory renders nothing

- **WHEN** a folder group is rendered for a cwd whose readiness state is `OPTED_OUT`
- **THEN** no OpenSpec section SHALL be rendered in the folder header
- **AND** the folder actions menu SHALL offer re-enabling (see `folder-actions-menu`)

#### Scenario: Pinned directory with no sessions

- **WHEN** a pinned directory has OpenSpec data but no active sessions
- **THEN** the `FolderOpenSpecSection` SHALL still be rendered for its readiness state

### Requirement: Collapsible change list in folder section

The folder OpenSpec section SHALL render as a single-line entry that navigates to the full-page OpenSpec board instead of expanding inline. The entry SHALL show the OpenSpec icon and the number of open changes, with "OpenSpec" in its tooltip and accessible name, and SHALL act as a button that opens the board route `/folder/:encodedCwd/openspec`. It SHALL NOT render a Refresh control — refreshing is an item in the folder actions menu. The inline collapsible change tree, group pills, and in-section search SHALL be removed (their functionality moves to the board).

#### Scenario: Single-line navigation entry

- **WHEN** the folder OpenSpec section is rendered for a cwd with N changes
- **THEN** it SHALL read "N open changes" and SHALL NOT render an inline change tree
- **AND** it SHALL NOT render a Refresh control

#### Scenario: Click opens the board

- **WHEN** the user clicks the folder OpenSpec entry
- **THEN** the app SHALL navigate to `/folder/<encodedCwd>/openspec`

#### Scenario: No inline expansion

- **WHEN** the user interacts with the folder OpenSpec entry
- **THEN** there SHALL be no inline expand/collapse of a change list in the folder card
