# ticket-lifecycle-skill Specification

## Purpose
Teach an agent to take a ticket through its lifecycle with `tix`: from a proposal to the archive, through merges, config changes and the checks that no CI makes.

## Requirements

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

The skill SHALL describe applying a change to `tickets/.schema/` or `tickets/config.yaml` with no migration: a contributor edits it; `tix validate` lists every non-conforming file; in the same change the agent fixes them with `tix validate --fix` (former names), `tix edit` (values, added or retyped keys), `tix move` (a retired state or resolution) and `tix unlink` (a retired direction), never by hand and never rewriting `events.jsonl`, until `tix validate` passes. A `name-former-duplicate` (a key beside its former name) SHALL be settled by a human or agent choosing the value with `tix edit <KEY> --unset <former key>` (plus `--set <key>=…` to keep the old value), never by `--fix`.

#### Scenario: Rename applied by an agent
- **WHEN** a contributor renamed priority `High` to `P1` (`formerly: [High]`) and `tix validate` lists `name-former` for many tickets
- **THEN** the skill SHALL direct `tix validate --fix` and then `tix validate`, in the same PR as the config change

#### Scenario: Retired state cleared
- **WHEN** `tix validate` lists `name-retired` for tickets folding to the retired state `on-hold`
- **THEN** the skill SHALL show `tix move <KEY> <active state>` for each of them

#### Scenario: Key and its former name chosen by hand
- **WHEN** `tix validate` lists `name-former-duplicate` for `T-1` holding `releases` and `fix_versions` (`fix_versions.formerly: [releases]`)
- **THEN** the skill SHALL show `tix edit T-1 --unset releases` and `tix edit T-1 --set fix_versions=… --unset releases`, ask which value to keep, and SHALL NOT direct `tix validate --fix` for it

### Requirement: Repo-owned key rename confirmed by the user

On `key-role-unbound` the skill SHALL have the agent ask the user whether to rename the repo-owned key, naming the role, both keys and the rules that move with it (format "Key roles"). On yes it SHALL direct `tix validate --fix --rename-key <role>=<key>`, then `tix validate`; on no, a revert of the schema edit. It SHALL never direct `--fix` alone or a hand edit for it.

#### Scenario: Rename confirmed
- **WHEN** `tix validate` lists `key-role-unbound` naming `priority` and `severity`
- **THEN** the skill SHALL have the agent ask the user first, and only after a yes show `tix validate --fix --rename-key priority=severity`

#### Scenario: Rename declined
- **WHEN** the user answers no to that question
- **THEN** the skill SHALL direct reverting the `tickets/.schema/ticket.json` edit, and SHALL NOT direct `tix validate --fix`

### Requirement: Creating into a done state asks first

The skill SHALL say that `tix new` creates in `workflow.initial` and that creating a ticket straight into a `done` state is rare. Before it, the agent SHALL ask the user, naming the type, title, state and resolution, and only after a yes run `tix new … --status <state> --resolution <name> --confirm-done`; on `create-done` it SHALL not add `--confirm-done` unasked.

#### Scenario: Done creation asks the user
- **WHEN** an agent is asked to record an already fixed bug as a ticket and `tix new` fails with `create-done`
- **THEN** the skill SHALL have the agent ask the user first, and only after a yes re-run with `--confirm-done`

### Requirement: Rename and retirement rules

The skill SHALL state the edit rules of the format: a rename keeps the entry, appends the old name to `formerly` and updates every `config.yaml` reference to it (`workflow.initial`, `start`, `ready`, `workflow.category` and `labels` keys, `search_weights` conditions; both `formerly` and `inverse_formerly` for a self-inverse relation pair); a retirement sets `retired: true`; an entry is deleted only when no event names it; a `formerly` name never becomes an active name again.

#### Scenario: Rename rule shown
- **WHEN** a contributor asks the agent to rename state `in-review` to `review`
- **THEN** the skill SHALL show `in-review` replaced in `config.yaml` by `{name: review, formerly: [in-review]}` and the `workflow.category` key `in-review` renamed to `review`, and SHALL name no `tix config` command

### Requirement: Openspec lifecycle mapping

The skill SHALL document: propose → `tix new` (`backlog`, or reuse a key) + `tix link --change` + `ticket:` in proposal frontmatter; apply start → `tix claim` (to `workflow.start`); PR opened → `tix link --pr` + `tix move KEY in-review`; archive → `tix link --change --archived` + `tix note` (`--theme resolution` only when configured) + `tix move KEY done`. It SHALL be guidance only; no openspec skill SHALL change.

#### Scenario: Mapping present
- **WHEN** an agent reads the skill while archiving a change linked to `T-7`
- **THEN** it SHALL find the `tix link T-7 --change … --archived`, `tix note T-7 …` and `tix move T-7 done` steps, in that order, with `--theme resolution` on the note only when `config.yaml` configures a `resolution` theme

#### Scenario: Openspec skills untouched
- **WHEN** this change is applied
- **THEN** no file under any `openspec-*` skill directory SHALL differ

### Requirement: Closing, reopening and policy warnings

The skill SHALL document: cancel → `tix move KEY not-planned --reason …`; duplicate → `tix move KEY duplicate --of OTHER --reason …`; reopening as a backward `tix move` that returns the `move-backward` warning, and `tix claim --backward` for claiming a ticket past `workflow.start`. It SHALL say that `tix next` stops with `move-backward` when its pick would move backward, and that the agent SHALL show the user the key and the move and re-run `tix next --backward` only after the user confirms. It SHALL name the warnings `move-backward`, `reason-missing` and `duplicate-target-missing` and SHALL say they never fail a move. It SHALL say that `duplicate` and `duplicates` are fixed names: a repo that renames or retires either can no longer use `--of`.

#### Scenario: Reopen documented
- **WHEN** an agent reads the skill to reopen the `done` ticket `T-7`
- **THEN** it SHALL find `tix move T-7 todo` with the `move-backward` warning, and `tix claim T-7 --backward`

#### Scenario: Backward next asks the user
- **WHEN** an agent reads the skill after `tix next` failed with `move-backward`
- **THEN** it SHALL find that it must ask the user to confirm the backward move and only then run `tix next --backward`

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

### Requirement: Base check before a PR

The skill SHALL have the agent run `tix validate --base <default branch>` before a PR is opened, after `tix resolve` and its commit, and right before the PR merges with the branch brought up to date, and fix every error before pushing. It SHALL say this is the only base-comparison check: the consuming repo runs no ticket CI, so the check is best effort. It SHALL say how a repo sets the `tix` version through npm.

#### Scenario: Check before opening a PR
- **WHEN** an agent reads the skill at the PR-opened step for `T-7`
- **THEN** it SHALL find `tix validate --base origin/<default branch>` before `tix link T-7 --pr`, and the statement that no CI repeats the check

#### Scenario: Check after resolve
- **WHEN** `tix resolve` succeeded and the merge is committed
- **THEN** the skill SHALL direct `tix validate --base origin/<default branch>` before the push

#### Scenario: Choosing the tix version
- **WHEN** an agent reads how to run `tix` at one fixed version
- **THEN** the skill SHALL say that `tix` enforces no version, show the devDependency form with its lockfile (run as `npx --no -- tix`, which never downloads a package) and `npx -y -p @blackbelt-technology/tix@<version> tix`, and SHALL NOT mention a `tix:` key in `tickets/config.yaml`

#### Scenario: Up to date before merging
- **WHEN** an agent reads the skill at the step before a PR merges
- **THEN** it SHALL find: merge the default branch in, `tix resolve`, commit, `tix validate --base origin/<default branch>`, push, and only then merge

### Requirement: Outdated tix reported to the user

When `tix` prints the outdated warning, the skill SHALL have the agent tell the user once per session, with both versions and the update command, and continue the task. The agent SHALL NOT update `tix` unasked.

#### Scenario: Agent sees the outdated warning
- **WHEN** a `tix` command succeeds and its stderr says version `1.5.0` is available
- **THEN** the skill SHALL direct the agent to pass this on to the user and carry on without updating

### Requirement: Validate after a pull

After every pull of the default branch the skill SHALL have the agent run `tix validate` there and report any error to the user as already on the default branch, naming its fix, before starting other work; it SHALL NOT fix errors the user did not ask about.

#### Scenario: Error found after a pull
- **WHEN** `git pull` on `develop` brings in two merged PRs and `tix validate` then reports `name-former` for `T-9`
- **THEN** the skill SHALL have the agent tell the user that `develop` holds the error and name `tix validate --fix`, without fixing it unasked

### Requirement: Skill structure follows skill-creator

The skill SHALL follow `skill-creator`: frontmatter only `name` and a `description` of at most 400 characters naming its triggers, no "when to use" section in the body, a body under 500 lines, and detail in linked `references/` files, each with a table of contents when over 100 lines. The format section from `add-ticket-common-format` SHALL be preserved verbatim in `references/format.md`.

#### Scenario: Description carries triggers
- **WHEN** the skill frontmatter is read
- **THEN** `description` SHALL mention creating, claiming, moving and closing tickets and the `tix` CLI

#### Scenario: Format detail still reachable
- **WHEN** the format section was moved to `references/format.md`
- **THEN** `SKILL.md` SHALL link `references/format.md` and the moved text SHALL be unchanged
