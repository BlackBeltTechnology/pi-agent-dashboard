## ADDED Requirements

### Requirement: Lifecycle skill content

The `ticket-cycle` skill registered in `pi.skills` SHALL carry its triggers in `description` and SHALL describe in its body, in imperative form: the command summary, the `--json` result and error contract (detail in `references/commands.md`), the merge procedure, and triage-only changes. It SHALL state that ticket files are changed only through `tix`, never by hand.

#### Scenario: Agent looks up a command
- **WHEN** an agent loads the `ticket-cycle` skill to move a ticket to review
- **THEN** the skill SHALL show the `tix move <KEY> <status> --json` form and the error codes it can return

#### Scenario: Triage on develop
- **WHEN** a human wants to reorder and reassign backlog tickets without a feature
- **THEN** the skill SHALL direct them to a `chore/tickets-<date>` branch and one squash PR, re-ranking only the moved tickets

#### Scenario: Hand edits forbidden
- **WHEN** the skill body is read
- **THEN** it SHALL say that `events.jsonl` and the derived files are written only by `tix`

### Requirement: Openspec lifecycle mapping

The skill SHALL document: propose → `tix new` (or reuse a key) + `tix link --change` + `ticket:` in proposal frontmatter; apply start → `tix claim`; feature branch created → `tix move` to the start state; PR opened → `tix link --pr` + `tix move` to review; archive → `tix link --change --archived` + resolution `tix note` + `tix move` to done; cancel → `tix move cancelled --reason`. It SHALL be guidance only; no openspec skill SHALL change.

#### Scenario: Mapping present
- **WHEN** an agent reads the skill while archiving a change linked to `T-7`
- **THEN** it SHALL find the `tix link T-7 --change … --archived`, `tix note T-7 --theme resolution …` and `tix move T-7 done` steps, in that order

#### Scenario: Openspec skills untouched
- **WHEN** this change is applied
- **THEN** no file under any `openspec-*` skill directory SHALL differ

### Requirement: Merge and follow-up procedure

The skill SHALL describe the merge procedure: merge (not rebase) the default branch, run `tix resolve`, `git add` exactly the paths it reports, and complete every reported follow-up (attachment rekey, branch and PR renames, proposal `ticket:` lines) before any further lifecycle step on a renumbered ticket.

#### Scenario: Renumbered ticket
- **WHEN** `tix resolve` reports that `T-43` became `T-44` with a branch-rename follow-up
- **THEN** the skill SHALL tell the agent to finish the rename before running `tix link T-44 --pr` or `tix move T-44 in-review`

### Requirement: Skill structure follows skill-creator

The skill SHALL follow `skill-creator`: frontmatter only `name` and a `description` of at most 400 characters naming its triggers, no "when to use" section in the body, a body under 500 lines, and detail in linked `references/` files, each with a table of contents when over 100 lines. The format section from `add-ticket-common-format` SHALL be preserved verbatim in `references/format.md`.

#### Scenario: Description carries triggers
- **WHEN** the skill frontmatter is read
- **THEN** `description` SHALL mention creating, claiming, moving and closing tickets and the `tix` CLI

#### Scenario: Format detail still reachable
- **WHEN** the format section was moved to `references/format.md`
- **THEN** `SKILL.md` SHALL link `references/format.md` and the moved text SHALL be unchanged
