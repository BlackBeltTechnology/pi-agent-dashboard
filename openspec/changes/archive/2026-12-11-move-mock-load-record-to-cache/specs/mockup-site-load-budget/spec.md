## MODIFIED Requirements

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
