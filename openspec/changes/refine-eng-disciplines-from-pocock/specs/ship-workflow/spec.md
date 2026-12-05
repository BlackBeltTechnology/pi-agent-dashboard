## ADDED Requirements

### Requirement: ship-change opens a PR with a structured body

`ship-change` SHALL write the pull-request body to a file and pass it with
`gh pr create --body-file`. The file SHALL be written by a quoted heredoc or a file-write tool (never `printf` or an unquoted heredoc) and overwritten, not appended, on each run.
The body SHALL contain, in order: `## Summary` (the
smallest view of the change, such as a Mermaid diagram or diff sketch derived from
`design.md`), `## Evidence` (the ids of `automated` test-plan scenarios whose test task is checked in the archived `tasks.md`, or a screenshot for a
visual change; `n/a — <reason>` when none), `## Merge Danger` (whether the change is a one-way or two-way door,
and its blast radius), and a footer naming the OpenSpec change and any deferred
manual QA. A section with no source SHALL read `n/a — <reason>` instead of being
omitted. Because the change is archived before the PR is opened, `design.md` and
`test-plan.md` SHALL be read from `openspec/changes/archive/<date>-<change>/`.

#### Scenario: PR body has every section

- **WHEN** `ship-change` opens a PR for a change
- **THEN** the body contains `## Summary`, `## Evidence` and `## Merge Danger` in that order
- **AND** it ends with a footer naming the change and the deferred-QA line

#### Scenario: Section without a source

- **WHEN** the change has no `design.md` diagram source or no test-plan evidence
- **THEN** that section reads `n/a — <reason>` and is still present

#### Scenario: Backticks in the body survive

- **WHEN** the body contains inline code in backticks
- **THEN** it reaches GitHub verbatim because it is passed by file, not by shell substitution
