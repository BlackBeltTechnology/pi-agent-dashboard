## ADDED Requirements

### Requirement: Lifecycle skill content

The `ticket-cycle` skill registered in `pi.skills` SHALL carry its triggers in `description` and SHALL describe in its body, in imperative form: the command summary, the `--json` result and error contract (detail in `references/commands.md`), the merge procedure, the schema and config change loop, and triage-only changes. It SHALL state that ticket files change only through `tix`, never by hand, and give the `git` remedy where `tix` has none (far-future event).

#### Scenario: Agent looks up a command
- **WHEN** an agent loads the `ticket-cycle` skill to move a ticket to review
- **THEN** the skill SHALL show the `tix move <KEY> <status> --json` form and the error codes it can return

#### Scenario: Triage on develop
- **WHEN** a human wants to reorder and reassign backlog tickets without a feature
- **THEN** the skill SHALL direct them to a `chore/tickets-<date>` branch and one squash PR, re-ranking only the moved tickets

#### Scenario: Hand edits forbidden
- **WHEN** the skill body is read
- **THEN** it SHALL say that `events.jsonl` and the derived files are written only by `tix`

#### Scenario: Repairs without a tix command
- **WHEN** `tix validate` reports an event more than one day ahead of now
- **THEN** the skill SHALL direct a PR that reverts the commit adding the event, and SHALL name no `tix` repair command

### Requirement: Schema and config change loop

The skill SHALL describe applying a change to `tickets/.schema/` or `tickets/config.yaml` with no migration: an authorised user edits it; `tix validate` lists every non-conforming file; in the same change the agent fixes them with `tix validate --fix` (former names), `tix edit` (values, added or retyped keys), `tix move` (a retired state or resolution) and `tix unlink` (a retired direction), never by hand and never rewriting `events.jsonl`, until `tix validate` passes. A `name-former-duplicate` (a key beside its former name) SHALL be settled by a human or agent choosing the value with `tix edit <KEY> --unset <former key>` (plus `--set <key>=…` to keep the old value), never by `--fix`.

#### Scenario: Rename applied by an agent
- **WHEN** an authorised user renamed priority `High` to `P1` (`formerly: [High]`) and `tix validate` lists `name-former` for many tickets
- **THEN** the skill SHALL direct `tix validate --fix` and then `tix validate`, in the same PR as the config change

#### Scenario: Retired state cleared
- **WHEN** `tix validate` lists `name-retired` for tickets folding to the retired state `on-hold`
- **THEN** the skill SHALL show `tix move <KEY> <active state>` for each of them

#### Scenario: Key and its former name chosen by hand
- **WHEN** `tix validate` lists `name-former-duplicate` for `T-1` holding `releases` and `fix_versions` (`fix_versions.formerly: [releases]`)
- **THEN** the skill SHALL show `tix edit T-1 --unset releases` and `tix edit T-1 --set fix_versions=… --unset releases`, ask which value to keep, and SHALL NOT direct `tix validate --fix` for it

### Requirement: Rename and retirement rules

The skill SHALL state the edit rules of the format: a rename keeps the entry, appends the old name to `formerly` and updates every `config.yaml` reference to it (`workflow.initial`, `start`, `ready`, `workflow.category` and `labels` keys, `search_weights` conditions; both `formerly` and `inverse_formerly` for a self-inverse relation pair); a retirement sets `retired: true`; an entry is deleted only when no event names it; a `formerly` name never becomes an active name again.

#### Scenario: Rename rule shown
- **WHEN** an authorised user asks the agent to rename state `in-review` to `review`
- **THEN** the skill SHALL show `in-review` replaced in `config.yaml` by `{name: review, formerly: [in-review]}` and the `workflow.category` key `in-review` renamed to `review`, and SHALL name no `tix config` command

### Requirement: Config edits only by authorised users

The skill SHALL tell the agent not to change `config.yaml`, `.schema/` or `.frontmatter.yaml` for a user who is not a code owner of them (setup "Required code-owner gating"), and SHALL say this refusal is guidance only: the git host's code-owner review enforces it.

#### Scenario: Request from a user who is not authorised
- **WHEN** a user who is not a code owner of `tickets/config.yaml` asks the agent to add a state
- **THEN** the skill SHALL tell the agent to leave `config.yaml` unchanged, route the request to a code owner, and state that code-owner review, not the skill, enforces the rule

### Requirement: Openspec lifecycle mapping

The skill SHALL document: propose → `tix new` (`backlog`, or reuse a key) + `tix link --change` + `ticket:` in proposal frontmatter; apply start → `tix claim` (to `workflow.start`); PR opened → `tix link --pr` + `tix move KEY in-review`; archive → `tix link --change --archived` + `tix note` (`--theme resolution` only when configured) + `tix move KEY done`. It SHALL be guidance only; no openspec skill SHALL change.

#### Scenario: Mapping present
- **WHEN** an agent reads the skill while archiving a change linked to `T-7`
- **THEN** it SHALL find the `tix link T-7 --change … --archived`, `tix note T-7 …` and `tix move T-7 done` steps, in that order, with `--theme resolution` on the note only when `config.yaml` configures a `resolution` theme

#### Scenario: Openspec skills untouched
- **WHEN** this change is applied
- **THEN** no file under any `openspec-*` skill directory SHALL differ

### Requirement: Closing, reopening and policy warnings

The skill SHALL document: cancel → `tix move KEY not-planned --reason …`; duplicate → `tix move KEY duplicate --of OTHER --reason …`; reopening as a backward `tix move` that returns the `move-backward` warning, and `tix claim --backward` for claiming a ticket past `workflow.start`. It SHALL name the warnings `move-backward`, `reason-missing` and `duplicate-target-missing` and SHALL say they never fail a move. It SHALL say that `duplicate` and `duplicates` are fixed names: a repo that renames or retires either can no longer use `--of`.

#### Scenario: Reopen documented
- **WHEN** an agent reads the skill to reopen the `done` ticket `T-7`
- **THEN** it SHALL find `tix move T-7 todo` with the `move-backward` warning, and `tix claim T-7 --backward`

#### Scenario: Cancel and duplicate mapped
- **WHEN** an agent reads the skill to drop a change linked to `T-7` as a duplicate of `T-3`
- **THEN** it SHALL find `tix move T-7 duplicate --of T-3 --reason …`, and `tix move T-7 not-planned --reason …` for a plain cancel

### Requirement: Merge and follow-up procedure

The skill SHALL describe the merge procedure: merge (not rebase) the default branch, run `tix resolve`, `git add` exactly the paths it reports, and complete every reported follow-up (branch and PR renames, proposal `ticket:` lines, cleanup and `tix edit` fixes after a retirement or schema change) before any further lifecycle step on that ticket. It SHALL warn that a cleanup follow-up for a retired state always targets `workflow.initial`, so for a retired `done`-category state it reopens the ticket and clears its resolution; the agent then closes it again with `tix move` to an active state if it should stay closed. On a `conflict` naming branch-only events or ids, it SHALL direct `tix resolve --drop-event` / `--reid` and a later `tix` redo, never hand edits.

#### Scenario: Renumbered ticket
- **WHEN** `tix resolve` reports that `T-43` became `T-44` with a branch-rename follow-up
- **THEN** the skill SHALL tell the agent to finish the rename before running `tix link T-44 --pr` or `tix move T-44 in-review`

#### Scenario: Cleanup move after a merge
- **WHEN** `tix resolve` succeeds with a `followUps` entry `tix move T-2 backlog` for a retired state
- **THEN** the skill SHALL tell the agent to run that `tix move` after committing the merge and before further work on `T-2`, and likewise a `tix unlink T-1 --rel blocks T-2` follow-up for a retired relation

#### Scenario: Stale branch event dropped
- **WHEN** `tix resolve` fails with `conflict` naming a branch move of `T-1` with `rule: move-from-stale`
- **THEN** the skill SHALL show `tix resolve --drop-event T-1 <id>` and a later `tix move T-1 …` to redo the move if still wanted

### Requirement: Skill structure follows skill-creator

The skill SHALL follow `skill-creator`: frontmatter only `name` and a `description` of at most 400 characters naming its triggers, no "when to use" section in the body, a body under 500 lines, and detail in linked `references/` files, each with a table of contents when over 100 lines. The format section from `add-ticket-common-format` SHALL be preserved verbatim in `references/format.md`.

#### Scenario: Description carries triggers
- **WHEN** the skill frontmatter is read
- **THEN** `description` SHALL mention creating, claiming, moving and closing tickets and the `tix` CLI

#### Scenario: Format detail still reachable
- **WHEN** the format section was moved to `references/format.md`
- **THEN** `SKILL.md` SHALL link `references/format.md` and the moved text SHALL be unchanged
