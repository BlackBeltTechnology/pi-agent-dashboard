# dashboard-mockup-wiring Specification

## Purpose
Wire this repository, as one consumer of the mockup loop, so agents here always reach
the live mock workflow and new static boards are visible in review.

## Requirements

### Requirement: Adapter loads the workspace skill
This repository's mockup adapter skill SHALL load the workspace copy of the generic
mockup-loop skill, not an installed copy, so unreleased skill changes apply before the
next release. The mockup-loop package SHALL NOT be version-bumped or published outside
the monorepo release.

#### Scenario: Unreleased skill change
- **WHEN** the workspace skill text differs from the installed package's skill text
- **THEN** an agent following the project adapter reads the workspace text

### Requirement: Root routing line
This repository's root agent instructions SHALL carry one routing line that sends mock
work to the dashboard mockup adapter skill.

#### Scenario: Routing line present
- **WHEN** the root `AGENTS.md` of this repository is read
- **THEN** it holds one line routing mock, mockup, UI-option and variant requests to the dashboard adapter skill

### Requirement: Mock check
A mock check in this repository SHALL compare against a base revision and report every
new entry under a mock root (`mockups/` or a change's `mockups/`) that is not a live
mock. A directory passes if it holds `mock.tsx` under a dated id, or a `STATIC.md`
naming the static exception; a directory whose name starts with `_` and that holds no
`mock.tsx` and no `.html` is a helper module and is skipped. A loose `.html` file is always reported: a static board SHALL live in
its own directory, so adoption moves it whole with its exemption. The check SHALL also
report every live mock whose source files were added or modified and that declares no
Locate frame (`NO LOCATE`), or no phone Locate frame while it has a phone frame
(`NO PHONE LOCATE`), and a mock whose `locate` it cannot read statically
(`LOCATE UNKNOWN`, naming the supported shapes). A change to a mock's decision file or
notes alone does not count as modifying it. The check is advisory until a follow-up
change adds it to the ship gate.

#### Scenario: Static board without exception
- **WHEN** a change adds `openspec/changes/x/mockups/2026-12-01-y/index.html` with no `mock.tsx` and no `STATIC.md`
- **THEN** the mock check reports that directory

#### Scenario: Static board with exception
- **WHEN** the same directory holds `STATIC.md` naming the geometry-repro exception
- **THEN** the mock check passes it

#### Scenario: Loose static file
- **WHEN** a change adds `mockups/new-board.html`
- **THEN** the mock check reports that file and says to move it into a directory with `STATIC.md`

#### Scenario: Adopted static board keeps its exemption
- **WHEN** a `mockups/<slug>/` static board with `STATIC.md` is adopted into a change
- **THEN** the mock check still passes it at its new path

#### Scenario: New live mock without Locate
- **WHEN** a change adds `mockups/2026-12-01-y/mock.tsx` that declares no Locate frame
- **THEN** the mock check reports `2026-12-01-y` with `NO LOCATE`

#### Scenario: Modified old mock without Locate
- **WHEN** a change edits an existing `mock.tsx` that declares no Locate frame
- **THEN** the mock check reports that mock with `NO LOCATE`

#### Scenario: Untouched old mock
- **WHEN** a mock without a Locate frame exists at the base revision and the change does not modify it
- **THEN** the mock check does not report it

#### Scenario: Decision recorded on an old mock
- **WHEN** a change only updates `decision.json` of a mock without a Locate frame
- **THEN** the mock check does not report that mock

#### Scenario: Static board hidden as helper
- **WHEN** a change adds `mockups/_board/index.html` with no `STATIC.md`
- **THEN** the mock check reports `mockups/_board/`

#### Scenario: Helper module directory
- **WHEN** a change adds `mockups/_locate/dashboard-page.tsx`
- **THEN** the mock check does not report `mockups/_locate/`

#### Scenario: Locate only in a comment
- **WHEN** a mock mentions `locate` only in comments and its default export has no `locate` property
- **THEN** the mock check reports `NO LOCATE`

### Requirement: Dashboard Locate page
This repository SHALL provide one shared Locate page for dashboard mocks in a helper
module directory: the desktop shell (session sidebar by folder, session view) and the
phone shell (session list, then detail), built only from the dashboard's real shell
components and driven by fixtures in server shapes. A mock SHALL pass sessions, the
initial view and the part under review; a Locate script SHALL be able to click the
page's real sidebar entries and list rows. The dashboard adapter skill SHALL point every
Locate frame at this page.

#### Scenario: Dashboard mock Locate
- **WHEN** a dashboard mock's Locate frame uses the shared page with three sessions and the flow panel as the part
- **THEN** the pane shows the real dashboard sidebar with the three sessions, and clicking a session shows that session's view holding the flow panel

#### Scenario: Phone shell
- **WHEN** the same mock's phone Locate frame uses the shared page in a 375px pane
- **THEN** the pane shows the phone session list, and clicking a session slides to its detail view

#### Scenario: Helper is not a mock
- **WHEN** the mock site lists mocks
- **THEN** the shared Locate page's directory is neither listed nor reported as an invalid mock
