# mockup-site-load-budget Specification

## Purpose
Keeps the live-component mock site fast: only open mocks are imported, archived mocks are never
watched, and every mock is measured against a load budget before it can be accepted.

## Requirements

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

### Requirement: Load budget per document
`mock-check <id>` SHALL measure the mock's page document and every isolated pane document and
fail, exiting non-zero and naming each failing document with its numbers, when one exceeds the
budget: by default 700 requests and 3,000 ms, `budget: { requests, ms }` in the mock options.

#### Scenario: Over budget
- **WHEN** a pane document of mock `A` issues 1,098 requests
- **THEN** `mock-check A` exits non-zero and prints `A/1/proposed: 1098 requests > 700`

#### Scenario: Mock without isolated panes
- **WHEN** a mock has only inline panes
- **THEN** `mock-check` measures its page document and passes or fails on it

#### Scenario: Configured budget
- **WHEN** the mock options set `budget: { requests: 500, ms: 2000 }`
- **THEN** `mock-check` uses 500 requests and 2,000 ms

### Requirement: How a document is measured
Each document SHALL be measured in a fresh browser context after one warm-up load on the server
(a scripted pane at rest, before Play), counting only the HTTP requests that document itself
issues (not its iframes') and the milliseconds from navigation to the start of its last request
(measured after 1 s without a new request).

#### Scenario: Page document excludes its iframes
- **WHEN** a mock page holds two isolated panes
- **THEN** the page document's count excludes the panes' requests, and each pane is measured as its own document

### Requirement: Load record
`mock-check <id>` SHALL write the load record to
`<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/<id>.json` (where `<rootId>` is the
project root's cache id) with the budget, each measured document and its numbers, `pass`, the time,
and a `hash` over the mock directory's files. It SHALL write nothing into the mock directory, SHALL
validate `<id>` against the mock id format, and SHALL write the record atomically without following
a symlink on `.vite-mock-site`, `<rootId>`, `load`, or `<id>.json`.

#### Scenario: Passing check
- **WHEN** every measured document of a mock `<id>` is within budget
- **THEN** `mock-check <id>` exits zero, writes `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/<id>.json` with `pass: true` and the current hash, and creates no files inside the mock directory

#### Scenario: Symlinked load record or cache ancestor refused
- **WHEN** `.vite-mock-site`, `<rootId>`, `load`, or `<id>.json` under `<projectRoot>/node_modules/` is a symlink
- **THEN** `mock-check <id>` exits non-zero without following the symlink, and the link target is untouched

### Requirement: What the load record hash covers
The hash SHALL cover the content of every file in the mock's directory except `decision.json`
(and transient atomic-write temp files), by path relative to the mock directory. Files outside the
mock directory (app code, shared `_*/` helpers) are not covered; the record is a snapshot of the check.

#### Scenario: File in the mock directory edited
- **GIVEN** a passing load record for a mock with `parts.tsx` next to its `mock.tsx`
- **WHEN** `parts.tsx` changes
- **THEN** the record no longer matches and `mock-decide accept` refuses until `mock-check` runs again

#### Scenario: Moved mock keeps its record
- **WHEN** an unchanged mock directory `<id>` is moved to another mock root within the same project checkout (for example from `mockups/<id>` to `openspec/changes/<change>/mockups/<id>`)
- **THEN** its cached load record at `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/<id>.json` still matches without moving or rewriting the record

### Requirement: Headless commands refuse closed mocks
`mock-check`, `mock-thumbs` and `mock-video` on a closed (decided) mock SHALL exit non-zero saying
the mock is closed and to reopen it first, and write nothing; a `?pane=` document of a closed mock
SHALL show the closed entry text instead of the pane.

#### Scenario: Thumbnails of a closed mock
- **WHEN** `mock-thumbs` runs on an accepted mock
- **THEN** it exits non-zero naming `mock-decide reopen` and renders nothing
