## MODIFIED Requirements

### Requirement: Agent decision CLI
The package SHALL ship a `mock-decide` CLI with `list`, `accept <ref> [note]`,
`reject <ref> <note>`, and `reopen <ref>`, the only writers of `decision.json`, writing
`by: "agent"`. Its adoption helpers SHALL never write `decision.json`. It SHALL write
only `decision.json` inside a discovered mock directory looked up by id, and SHALL
never follow a symlink. `<ref>` SHALL accept a mock id, any reference from the
reference grammar, or a full site URL, reduced to its mock id. `accept` SHALL require the mock's
load record at `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/<id>.json` to be a
regular file (with no symlink at `.vite-mock-site`, `<rootId>`, `load`, or `<id>.json`) with
`pass: true` whose hash matches the current content of the files in the mock directory.
Each of these SHALL exit non-zero with a one-line message and write nothing:
- `reject` without a note
- a note over 500 characters
- an unknown id
- a refused write
- `accept` without a current passing load record (the message names `mock-check <id>`)

The CLI SHALL work without the site running.

#### Scenario: Reject needs a reason
- **WHEN** the agent runs `mock-decide reject 2026-11-03-session-pills`
- **THEN** it exits non-zero and no file is written

#### Scenario: Deep reference accepted
- **GIVEN** the mock has a current passing load record at `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/2026-11-03-session-pills.json`
- **WHEN** the agent runs `mock-decide accept "http://localhost:5299/#2026-11-03-session-pills/1/proposed/2"`
- **THEN** the page `2026-11-03-session-pills` is accepted

#### Scenario: Unknown id
- **WHEN** the ref names no discovered mock
- **THEN** the CLI exits non-zero naming the id and writes nothing

#### Scenario: Symlinked decision file
- **WHEN** a mock's `decision.json` is a symlink
- **THEN** the CLI exits non-zero with a one-line message and the link target is untouched

#### Scenario: Note too long
- **WHEN** the agent runs `mock-decide accept <ref>` with a 501-character note
- **THEN** it exits non-zero and no file is written

#### Scenario: Accept without a passing load check
- **WHEN** the agent accepts a mock whose cached load record is missing, stale, symlinked (at `.vite-mock-site`, `<rootId>`, `load`, or `<id>.json`), or has `pass: false`
- **THEN** it exits non-zero naming `mock-check <id>`, and no file is written
