## ADDED Requirements

### Requirement: Tickets root resolution

`tix` SHALL operate on `tickets/` in the root repository: the superproject's working tree from inside a submodule, else the current repository's top level. `--root <dir>` / `TIX_ROOT` SHALL select `<dir>/tickets/` without git; every command except those listed under "Root mode limits" SHALL work there. Commands other than `init`, `--version` and `--help` SHALL fail with `not-a-ticket-repo` when the root has no `tickets/config.yaml`.

#### Scenario: Run from inside a submodule
- **WHEN** `tix list` runs with the cwd inside a submodule of a superproject that has `tickets/config.yaml`
- **THEN** it SHALL list the superproject's tickets

#### Scenario: Scratch tree outside git
- **WHEN** `tix validate --root /tmp/out` runs and `/tmp/out` is not in a git repository but holds `tickets/config.yaml`
- **THEN** it SHALL validate `/tmp/out/tickets/`

#### Scenario: Version anywhere
- **WHEN** `tix --version --json` runs in a directory without `tickets/`
- **THEN** it SHALL exit 0 with `result.version` equal to the package version

#### Scenario: Repository without tickets
- **WHEN** `tix show T-1` runs in a repository without `tickets/config.yaml`
- **THEN** it SHALL exit non-zero with error code `not-a-ticket-repo` and write nothing

### Requirement: Root mode limits

In `--root` / `TIX_ROOT` mode `init`, `resolve`, `fetch` and `--base` on any command SHALL fail with `usage` naming `--root`, or `TIX_ROOT` when root mode came from the variable. `config` and `migrate` SHALL work in root mode.

#### Scenario: Excluded command in root mode
- **WHEN** `tix fetch T-1 a-7HM2QX --root /tmp/out` runs
- **THEN** it SHALL fail with `usage` (exit 2) naming `--root` and write nothing

#### Scenario: Root mode from the variable
- **WHEN** `TIX_ROOT=/tmp/out tix resolve` runs
- **THEN** it SHALL fail with `usage` naming `TIX_ROOT`

#### Scenario: Config and migrate in root mode
- **WHEN** `tix config rename-state in-review review --root /tmp/out` and then `tix migrate --root /tmp/out` run
- **THEN** both SHALL exit 0, `config.yaml` SHALL record the rename, and `migrate` SHALL return `result.changed: false`

### Requirement: JSON output contract

With `--json`, every command SHALL write exactly one JSON document to stdout: `{"v":1,"ok":true,"command":…,"result":…}` or `{"v":1,"ok":false,"command":…,"error":{"code":…,"message":…,"details"?:…}}`. Human-readable warnings SHALL go to stderr. Exit codes: 0 success, 1 domain error, 2 `usage`, 3 `lock-busy`, 4 `external-tool`, 5 `io`.

#### Scenario: Unknown key as JSON
- **WHEN** `tix show T-999 --json` runs and no folder `T-999` exists
- **THEN** stdout SHALL hold one JSON document with `ok: false` and `error.code: "unknown-key"`, and the exit code SHALL be 1

#### Scenario: Usage error
- **WHEN** `tix move T-1` runs without a target status
- **THEN** the exit code SHALL be 2 and, with `--json`, `error.code` SHALL be `usage`

#### Scenario: Missing build still answers in JSON
- **WHEN** `tix show T-1 --json` runs from an installation whose `dist/` is missing
- **THEN** stdout SHALL hold one envelope with `error.code: "external-tool"` and the exit code SHALL be 4

#### Scenario: Stable error codes
- **WHEN** any command fails
- **THEN** `error.code` SHALL be one of `not-a-ticket-repo`, `usage`, `unknown-key`, `unknown-value`, `move-backward`, `assigned-to-other`, `no-identity`, `lock-busy`, `stale`, `conflict`, `validation-failed`, `external-tool`, `io`, `not-found`, `exists`

### Requirement: Result shapes

The package SHALL ship under `cli-schemas/` (export `./cli-schemas/*`) a JSON Schema per command `result` and error `details`. In envelope version 1 schemas SHALL only gain optional properties. `validation-failed` details SHALL carry `diagnostics`; `conflict` details a `cause`: `merge` (every `resolve` conflict, with `paths`, `conflicts`, `warnings`, `followUps`), `journal` or `lfs-url`. A core-check `conflicts` entry SHALL carry `rule` and `key`, and `eventId` only when it concerns one event.

#### Scenario: Result matches its published schema
- **WHEN** any command runs with `--json`
- **THEN** its `result` or `error.details` SHALL validate against the matching schema resolved from `@blackbelt-technology/pi-dashboard-ticket-cycle/cli-schemas/`

#### Scenario: Failed validation keeps its diagnostics
- **WHEN** `tix validate --json` finds an error
- **THEN** `error.details.diagnostics` SHALL list every diagnostic

#### Scenario: Show for a PR body
- **WHEN** `tix show T-1 --json` runs
- **THEN** `result.title` SHALL be the title and `result.description` the description text

### Requirement: Single write path

Every state change SHALL append its event lines to each touched folder (both ends of a relation; child, old and new parent on a reparent) and rewrite or delete that folder's derived files through the format core in the same command. A command rejected by a precondition SHALL leave the tree and the git-common-dir state byte-identical apart from lock artefacts. On an I/O failure `tix` SHALL restore every touched file and fail with `io`. `tix` SHALL never commit or push.

#### Scenario: Derived state follows the event
- **WHEN** `tix move T-1 in-review` succeeds
- **THEN** `T-1/events.jsonl` SHALL end with one `move` from the prior state to `in-review`, `T-1/ticket.md` SHALL carry `status: in-review`, and `tix validate` SHALL report no error for `T-1`

#### Scenario: Rejected write changes nothing
- **WHEN** `tix move T-1 done` or `tix new Saga "X"` is rejected by a precondition
- **THEN** every file under `tickets/` and under `<git-common-dir>/tix/` SHALL be byte-identical to its state before the command, apart from lock artefacts

#### Scenario: Last relation removed
- **WHEN** `T-1` has a single relation and `tix unlink T-1 --rel blocks T-2` succeeds
- **THEN** `T-1/relations.md` SHALL no longer exist and `tix validate` SHALL pass

#### Scenario: Missing final newline blocks a write
- **WHEN** the last line of `T-1/events.jsonl` is a complete event without `\n` and `tix move T-1 in-review` runs
- **THEN** it SHALL fail with `validation-failed` naming `T-1/events.jsonl` and the remedy `tix validate --fix-derived`, and `tickets/` and `<git-common-dir>/tix/` SHALL be byte-identical apart from lock artefacts (creating and removing `tickets/.lock` and the keys lock, and moving a stale lock to `<git-common-dir>/tix/broken-*`)

#### Scenario: Torn last line blocks a write
- **WHEN** `T-1/events.jsonl` ends with an unparseable line and `tix note T-1 "x"` runs
- **THEN** it SHALL fail with `validation-failed` naming the remedy `tix validate --fix-derived --drop-torn-line T-1` and write nothing

#### Scenario: Far-future event blocks a write
- **WHEN** the newest event of `T-1` is two days ahead of the clock and `tix move T-1 in-review` runs
- **THEN** it SHALL fail with `validation-failed` whose message tells the user to check the clock, and write nothing

#### Scenario: Clock behind the newest event
- **WHEN** the machine clock is one hour behind the newest event of `T-1` and `tix move T-1 in-review` succeeds
- **THEN** the new event's `ts` SHALL be later than every existing event and the folded status SHALL be `in-review`

#### Scenario: No git side effects
- **WHEN** any `tix` command other than `attach` succeeds
- **THEN** `HEAD` and the staged content of the git index SHALL be unchanged; after `attach` only the index entry of the file it added SHALL differ

### Requirement: Lock artefacts

The only lock artefacts a command may leave behind when it is rejected SHALL be creating and removing `tickets/.lock` and the keys lock, and moving a stale lock to `<git-common-dir>/tix/broken-*`; `validate --fix-derived` SHALL prune `broken-*` files older than 24 h.

#### Scenario: Rejected write after breaking a stale lock
- **WHEN** a dead same-host process left `tickets/.lock` and `tix move T-1 done` is then rejected by a precondition
- **THEN** the only differences under `tickets/` and `<git-common-dir>/tix/` SHALL be the removed `tickets/.lock` and one new `broken-*` file

### Requirement: Write lock

Write commands, `resolve` and `validate --fix-derived` SHALL hold `tickets/.lock`, and plain `validate` only while re-checking folders with errors (a busy lock then turns into a warning, never exit 3), (created exclusively with pid, host, start time and token, mtime refreshed while held). Editors SHALL run outside it. A writer SHALL re-confirm ownership before each folder it writes.

#### Scenario: Parallel claims
- **WHEN** two agents in one working tree run `tix next` concurrently and one eligible ticket exists
- **THEN** exactly one SHALL claim it and the other SHALL get no ticket

#### Scenario: Lost lock is never written through
- **WHEN** a writer's lock was broken and replaced before its next folder write
- **THEN** it SHALL stop with `lock-busy` before writing that folder

#### Scenario: Folder changed during an editor session
- **WHEN** `tix edit T-1` is waiting on the editor and another command appends an event to `T-1`
- **THEN** the edit SHALL fail with `stale` and write nothing

### Requirement: Lock waiting and breaking

A live or recently written unreadable lock SHALL be waited on up to `TIX_LOCK_TIMEOUT_MS` inclusive (default 10000; `0` = no wait; an empty, non-integer or negative value is `usage`, checked only by commands that wait), then `lock-busy`. A lock SHALL be broken only when its pid is dead on this host, or when it is a foreign or unreadable lock idle for 2 minutes.

#### Scenario: Lock wait is bounded
- **WHEN** a live same-host process holds the lock and `TIX_LOCK_TIMEOUT_MS=500 tix note T-1 "x"` runs
- **THEN** it SHALL fail with `lock-busy` and exit code 3 once 500 ms of injected clock time have passed since its first lock attempt, and nothing SHALL be written

#### Scenario: Live long holder is not broken
- **WHEN** a same-host process with a live pid has held the lock for 11 minutes while refreshing it
- **THEN** another writer SHALL wait and fail with `lock-busy`, never break it

### Requirement: Interrupted multi-folder writes

Before writing more than one folder, `tix` SHALL record the event lines per folder in a journal outside `tickets/` and remove it after the write. While a journal is left behind, write commands SHALL fail with `conflict`. `tix validate --fix-derived` SHALL replay missing journal lines by event id, then remove the journal.

#### Scenario: Crash between the two halves of a relation
- **WHEN** `tix link T-1 --rel blocks T-2` was killed after appending to `T-1` but before `T-2`
- **THEN** `tix validate --fix-derived` SHALL append the missing `T-2` event, and `tix validate` SHALL then pass

### Requirement: Identity

The person SHALL be the first of: `--as <name>` or `TIX_PERSON` (a canonical `people` name or configured bot, else `unknown-value`), the `people` entry whose aliases contain `$USER`, the entry whose aliases contain the git user name, the git user name or `$USER` as is (with a warning). A missing person, or one containing `@`, SHALL fail a write with `no-identity`. `actor` SHALL be a UUID `PI_SESSION_ID` unless a person override is given, else the person.

#### Scenario: Agent claims a ticket
- **WHEN** a pi session with a UUID `PI_SESSION_ID` runs `tix claim T-1` for user `levente`, an alias of `Levente Kiss`
- **THEN** the `assign` event SHALL carry that UUID as `actor` and `assignee: "Levente Kiss"`

#### Scenario: Explicit person overrides the session
- **WHEN** `TIX_PERSON="Anna Szabó"` is set, `Anna Szabó` is a `people` name, `PI_SESSION_ID` is set, and `tix move T-1 in-review` runs
- **THEN** the `move` event SHALL carry `actor: "Anna Szabó"`

#### Scenario: Email as identity rejected
- **WHEN** no alias matches and the git user name is `anna@example.com`
- **THEN** a write SHALL fail with `no-identity` and write nothing

### Requirement: Ticket creation

`tix new <type> "<title>"` SHALL create `<KEY>/ticket.md` and `<KEY>/events.jsonl` with one `create` event in `workflow.initial`, accept `--parent`, `--priority`, `--component`, `--module`, `--label` and `--body-file`, and return the key. `--parent` SHALL write the `parent`/`child` link pair, from which `parent` is derived. An unknown type or priority SHALL fail with `unknown-value`, a missing parent with `unknown-key`; an unknown module SHALL warn.

#### Scenario: Create with parent
- **WHEN** `tix new Task "Fix login" --parent T-3` runs and `T-3` exists
- **THEN** the new `ticket.md` SHALL have `parent: T-3`, the initial status and empty `rank`, and `T-3/relations.md` SHALL list the new key under `children`

#### Scenario: Unknown type
- **WHEN** `tix new Saga "X"` runs and `Saga` is not in `config.yaml` `types`
- **THEN** it SHALL fail with `unknown-value` and create no folder

### Requirement: Key allocation

A new key SHALL be `<prefix>-<n>`, `n` one more than the highest number with that prefix across the working tree, the base ref's `tickets/` (`--base`, else `TIX_BASE`, else `origin/HEAD`; a base without `tickets/` counts as empty; an explicit `--base`/`TIX_BASE` that does not resolve SHALL fail with `usage`; a missing `origin/HEAD` SHALL only warn), and, outside `--root` mode, every number reserved by any worktree of the same clone. `tix` SHALL NOT fetch to allocate a key.

#### Scenario: Base is ahead
- **WHEN** the working tree's highest key is `T-40` and `origin/develop:tickets/` holds `T-42`
- **THEN** `tix new` SHALL allocate `T-43`

#### Scenario: Mistyped base
- **WHEN** `tix new Task "X" --base origin/devlop` runs and `origin/devlop` does not exist
- **THEN** it SHALL fail with `usage` naming `origin/devlop` and create no folder

#### Scenario: Two worktrees of one clone
- **WHEN** two worktrees of the same clone run `tix new` concurrently with identical trees
- **THEN** they SHALL allocate different keys

### Requirement: Querying tickets

`tix list` SHALL return the tickets matching every given filter (`--status`, `--type`, `--parent`, `--module`, `--component`, `--assignee`, `--has-comments`, `--theme`) using the format core's condition evaluator, with `comments.md` frontmatter for the comment filters, as `result: {tickets, warnings}`. `tix show KEY` SHALL return static fields, derived state, events, relations, changes, PRs, commits, comments and attachments. Neither SHALL read `index.md`.

#### Scenario: Filter by module
- **WHEN** `tix list --module judo-tatami --status todo --json` runs
- **THEN** `result.tickets` SHALL be the tickets whose `referenced_modules` contains `judo-tatami` and whose `status` is `todo`

### Requirement: Damaged tickets on read

A ticket whose own sources do not parse (for `show` every file of the folder; for `list` and `next` its `ticket.md` frontmatter, `relations.md` and `comments.md` frontmatter) SHALL make `tix show` fail with `validation-failed` and its diagnostics; `tix list` and `tix next` SHALL skip it, warn on stderr and name it in `result.warnings`. `show`, `list`, `next` and plain `validate` SHALL re-read a file that does not parse once after 50 ms before reporting it.

#### Scenario: Damaged ticket in a list
- **WHEN** `T-2/ticket.md` has unparseable frontmatter and `tix list --json` runs on a tree holding `T-1`, `T-2` and `T-3`
- **THEN** it SHALL exit 0, `result.tickets` SHALL hold `T-1` and `T-3`, `result.warnings` SHALL name `T-2`, and stderr SHALL carry a warning for `T-2`

#### Scenario: Concurrent append is not damage
- **WHEN** `tix show T-1 --json` reads `T-1/events.jsonl` while another `tix` process is appending its last line
- **THEN** after one re-read it SHALL succeed and return the complete event list

#### Scenario: Next skips a damaged ticket
- **WHEN** the only `workflow.ready` tickets are `T-2` (unparseable frontmatter) and `T-4`, and `tix next --json` runs
- **THEN** it SHALL claim `T-4` and name `T-2` in `result.warnings`

#### Scenario: Show a damaged ticket
- **WHEN** `tix show T-2 --json` runs and `T-2/events.jsonl` ends with a torn line
- **THEN** it SHALL fail with `validation-failed` and `error.details.diagnostics` SHALL name `T-2/events.jsonl`

### Requirement: Damaged tickets in index and resolve

`tix index` SHALL fail with `validation-failed` when any ticket's sources do not parse, writing nothing. `tix resolve` SHALL fail with `validation-failed` only when a side's or the merge base's blob does not parse, never for conflict markers in working-tree files.

#### Scenario: Index refuses a partial result
- **WHEN** `T-2/ticket.md` has unparseable frontmatter and `tix index` runs
- **THEN** it SHALL fail with `validation-failed` naming `T-2/ticket.md` and `index.md` SHALL be byte-identical

#### Scenario: Resolve reads blobs, not conflicted files
- **WHEN** `T-1/events.jsonl` in the working tree holds conflict markers after a merge and `tix resolve` runs
- **THEN** it SHALL union both sides' events from the blobs and SHALL NOT fail with `validation-failed`

### Requirement: Workflow enforcement

`tix move KEY <status>` SHALL write a `move` whose `from` is the current status to any active state of `config.yaml` other than the current one; there is no transition graph. A target that is not an active state SHALL fail with `unknown-value`. Moving to the current status SHALL succeed without an event. `--reason "<text>"` is optional; when given and not blank it SHALL be recorded as a comment in the same command. `--resolution` SHALL be one of `config.yaml` `resolutions`, else `unknown-value`.

#### Scenario: Any state to any state
- **WHEN** `T-1` is `backlog` and `tix move T-1 done` runs, and `T-2` is `not-planned` and `tix move T-2 in-review` runs
- **THEN** both SHALL succeed, each writing one `move` from its current status

#### Scenario: Unknown target
- **WHEN** `tix move T-1 shipped` runs and `shipped` is not an active state
- **THEN** it SHALL fail with `unknown-value` and write nothing

#### Scenario: Move with a reason
- **WHEN** `tix move T-1 not-planned --reason "superseded by T-2"` succeeds
- **THEN** `T-1/comments.md` SHALL hold a comment with that text and the last event SHALL be the `move` to `not-planned`

#### Scenario: Idempotent move
- **WHEN** `T-1` is `in-progress` and `tix move T-1 in-progress` runs
- **THEN** it SHALL succeed and append no event

### Requirement: Policy warnings

Policy rules ("Backward moves", "Close reasons", "Duplicate moves") SHALL never fail a command; each SHALL add to `result.warnings` an object `{code, key, …}` with a stable `code`: `move-backward`, `reason-missing` or `duplicate-target-missing`. `move`, `claim` and `next` results SHALL carry `warnings`.

#### Scenario: Warning shape
- **WHEN** `tix move T-1 not-planned --json` runs on a `done` ticket without `--reason`
- **THEN** it SHALL exit 0 and `result.warnings` SHALL hold exactly `{code: "reason-missing", key: "T-1", to: "not-planned"}`

### Requirement: Backward moves

A move SHALL be backward when `stateRank(config, to) < stateRank(config, from)` (format core `stateRank`: the index in `workflow.states`, every `done`-category state ranked as the first `done`-category state). `tix move` SHALL perform a backward move and add the warning `{code: "move-backward", key, from, to}` to `result.warnings`. `tix validate`, `tix resolve`, `tix release`, `tix next` and imported (`src`) moves SHALL never report backward moves.

#### Scenario: Reopen warns
- **WHEN** `T-1` is `done` and `tix move T-1 todo --json` runs
- **THEN** it SHALL succeed with a `move` `done → todo` and `result.warnings` SHALL hold `{code: "move-backward", key: "T-1", from: "done", to: "todo"}`

#### Scenario: Closed states are equal
- **WHEN** `T-1` is `done` and `tix move T-1 not-planned --reason x --json` runs
- **THEN** it SHALL succeed and `result.warnings` SHALL hold no `move-backward`

#### Scenario: Backward move is not a diagnostic
- **WHEN** `T-1/events.jsonl` holds the moves `in-review → in-progress` and `done → todo` and `tix validate` runs
- **THEN** it SHALL report no diagnostic for them

### Requirement: Close reasons

A move into a `done`-category state other than the first `done`-category state of `workflow.states` (template: `not-planned`, `duplicate`) without `--reason`, or with an empty or whitespace-only one, SHALL succeed and add the warning `{code: "reason-missing", key, to}` to `result.warnings`.

#### Scenario: Not planned without reason
- **WHEN** `tix move T-1 not-planned --json` runs without `--reason`
- **THEN** it SHALL succeed with the `move` to `not-planned`, add no comment, and `result.warnings` SHALL hold `reason-missing` for `T-1`

#### Scenario: Blank reason
- **WHEN** `tix move T-1 not-planned --reason "   " --json` runs
- **THEN** it SHALL succeed, add no comment, and `result.warnings` SHALL hold `reason-missing`

#### Scenario: Done needs no reason
- **WHEN** `tix move T-1 done --json` runs without `--reason`
- **THEN** `result.warnings` SHALL hold no `reason-missing`

### Requirement: Duplicate moves

`tix move KEY duplicate --of OTHER` SHALL also write the `duplicates` link (`KEY duplicates OTHER`, both ends, as `tix link KEY --rel duplicates OTHER`) in the same command under the lock; a link failure SHALL fail the command and write nothing. Without `--of` the move SHALL succeed and add the warning `{code: "duplicate-target-missing", key}` to `result.warnings`. `--of` with any target other than `duplicate` SHALL fail with `usage`.

#### Scenario: Duplicate with its original
- **WHEN** `tix move T-1 duplicate --of T-2 --reason "same bug"` runs
- **THEN** `T-1` SHALL fold to `duplicate`, `T-1/relations.md` SHALL list `T-2` under `duplicates`, `T-2/relations.md` SHALL list `T-1` under `is_duplicated_by`, and `result.warnings` SHALL be empty

#### Scenario: Duplicate without its original
- **WHEN** `tix move T-1 duplicate --reason "same bug" --json` runs without `--of`
- **THEN** it SHALL succeed and `result.warnings` SHALL hold `duplicate-target-missing` for `T-1`

#### Scenario: --of on another target
- **WHEN** `tix move T-1 done --of T-2` runs
- **THEN** it SHALL fail with `usage` and write nothing

### Requirement: Corrections in imported folders

In an imported folder (format "Imported folders"), `tix move KEY <status>` SHALL follow "Workflow enforcement" like any folder, writing a `move` without `src` whose `from` is the current (folded) status. A ticket folding to a retired state SHALL follow "Cleanup after a retirement", imported or not.

#### Scenario: Imported close corrected
- **WHEN** `JNG-77` was imported with a `src` `create` and folds to `not-planned`, and `tix move JNG-77 in-review` runs
- **THEN** it SHALL write a `move` `not-planned → in-review` without `src` and `tix validate` SHALL pass

#### Scenario: Imported ticket left in a retired state
- **WHEN** a custom `on-hold` state is retired, the imported `JNG-78` still folds to `on-hold`, and `tix move JNG-78 in-review` runs
- **THEN** it SHALL write a `move` `on-hold → in-review` without `src`, while `tix move JNG-78 on-hold` SHALL fail with `unknown-value` and write nothing

### Requirement: Changing the resolution in place

On a ticket whose current status is `done`-category, `tix move KEY <current status> --resolution <r>` with `r` other than the folded resolution SHALL write a `move` with `from` = `to` = the current status and resolution `r` (format "Same-status resolution change"); `resolved` keeps its date. "Close reasons" applies to that write as to a move. Otherwise the same-status no-op of "Workflow enforcement" SHALL apply: no event and no comment, with or without `--reason`.

#### Scenario: Resolution changed on a closed ticket
- **WHEN** `T-4` folds to `not-planned` with resolution `Obsolete`, and `tix move T-4 not-planned --resolution "Won't do" --reason "still valid, not doing it"` runs
- **THEN** it SHALL write a `move` `not-planned → not-planned` with resolution `Won't do`, `resolved` SHALL keep its date and `tix validate` SHALL pass

#### Scenario: Same resolution is a no-op
- **WHEN** `T-4` folds to `not-planned` with resolution `Obsolete` and `tix move T-4 not-planned --resolution Obsolete` runs with `--reason x` and again without `--reason`
- **THEN** both SHALL succeed, append no event and leave `comments.md` unchanged

### Requirement: Leaving a state with a retired resolution

When the folded resolution is retired, `tix move KEY <status>` to any active state other than the current one SHALL repair it (format "Leaving a state with a retired resolution"), per "Workflow enforcement". The `move` SHALL fold like any move: a non-`done`-category target empties `resolution` and `resolved`. A ticket in a retired state SHALL follow "Cleanup after a retirement" instead.

#### Scenario: Leave a state with a retired resolution
- **WHEN** `Obsolete` is retired, `T-4` folds to `not-planned` with resolution `Obsolete`, and `tix move T-4 todo` runs
- **THEN** it SHALL write a `move` `not-planned → todo`, `T-4/ticket.md` SHALL have empty `resolution` and `resolved`, and `tix validate` SHALL pass

### Requirement: Import validation flag

`tix validate --allow-import` SHALL pass `allowImport` to the format core, so new imported folders are accepted against `--base`; without the flag they SHALL be errors. The template CI job SHALL pass the flag only when the pull request carries the label `tix-import`.

#### Scenario: Import PR without the label
- **WHEN** a branch adds `JNG-10` whose `create` carries `"src": "jira"` and `tix validate --base origin/develop` runs without `--allow-import`
- **THEN** it SHALL exit 1 with `validation-failed`, and SHALL exit 0 with `--allow-import`

### Requirement: Cleanup after a retirement

A ticket in a retired state, imported or not, SHALL leave it with any `tix move` to an active state; a retired target SHALL be `unknown-value`. A retired resolution SHALL be repaired per "Changing the resolution in place" or "Leaving a state with a retired resolution". Under a retired direction, `tix unlink KEY --rel <it> <KEY2>` SHALL write an `unlink` in each folder holding the link, `KEY2`'s under the inverse in `relations_retired`; `link` SHALL fail with `unknown-value`.

#### Scenario: Ticket left in a retired state
- **WHEN** a custom `on-hold` state is retired, `T-2` still folds to `on-hold` and `tix move T-2 in-progress` runs
- **THEN** it SHALL write a `move` `on-hold → in-progress` and `tix validate` SHALL pass

#### Scenario: Link left under a retired relation
- **WHEN** `blocks` / `is_blocked_by` is retired and `T-1` still folds `blocks T-2`, and `tix unlink T-1 --rel blocks T-2` runs
- **THEN** `T-1` SHALL gain an `unlink` under `blocks` and `T-2` one under `is_blocked_by`, the inverse recorded in `relations_retired.blocks`, and `tix validate` SHALL pass

#### Scenario: Retired link to a target without a folder
- **WHEN** `blocks` is retired and `T-1` still folds `blocks T-999`, written with `--url` while no `T-999/` exists, and `tix unlink T-1 --rel blocks T-999` runs
- **THEN** only `T-1` SHALL gain an `unlink` and `tix validate` SHALL pass

#### Scenario: One-sided link under a retired relation
- **WHEN** `blocks` is retired and only `T-8` holds `is_blocked_by T-7` (no `blocks T-8` in `T-7`), and `tix unlink T-7 --rel blocks T-8` runs
- **THEN** only `T-8` SHALL gain an `unlink`, under `is_blocked_by`, and `tix validate` SHALL pass

### Requirement: Claim and release

`tix claim KEY [--backward] [--force]` SHALL assign the ticket to the person and move it from any status to `workflow.start` (no move when already there). It SHALL be a no-op only for the person's own ticket already in `workflow.start`. `claim` and `release` SHALL fail with `assigned-to-other` on another person's ticket, or one claimed by another worktree, unless `--force`.

#### Scenario: Claim starts work
- **WHEN** `T-1` is `todo` and unassigned and `tix claim T-1` runs
- **THEN** `T-1` SHALL be assigned to the person and in `workflow.start` (`in-progress`)

#### Scenario: Claim from the backlog
- **WHEN** `T-1` is `backlog` and already assigned to the person, and `tix claim T-1` runs
- **THEN** `T-1` SHALL move to `in-progress`

#### Scenario: Own ticket already started
- **WHEN** `T-1` is `in-progress` and assigned to the person, and `tix claim T-1` runs
- **THEN** it SHALL succeed and append no event

#### Scenario: Release another's ticket
- **WHEN** `T-1` is assigned to another person and `tix release T-1` runs without `--force`
- **THEN** it SHALL fail with `assigned-to-other`

### Requirement: Release

`tix release KEY` on the person's own ticket SHALL clear the assignee, move the ticket back to `workflow.initial` when its current status is not `done`-category (else keep the status), and remove its claims entry. It SHALL never add a `move-backward` warning.

#### Scenario: Release own claimed ticket
- **WHEN** `T-1` is `in-review`, assigned to the person with a claims entry, and `tix release T-1 --json` runs
- **THEN** `T-1` SHALL be unassigned and `backlog`, the claims entry SHALL be gone, and `result.warnings` SHALL hold no `move-backward`

#### Scenario: Release a closed ticket
- **WHEN** `tix release T-1` runs on the person's `done` ticket
- **THEN** `T-1` SHALL be unassigned and stay `done`

### Requirement: Claim refuses backward moves

When `stateRank(current) > stateRank(workflow.start)`, `tix claim` SHALL fail with `move-backward` (details `{key, from, to}`) and write nothing, unless `--backward` is given; with `--backward` it SHALL claim and move like any claim and add no `move-backward` warning. `--force` SHALL keep its meaning and SHALL NOT imply `--backward`.

#### Scenario: Claim a ticket in review
- **WHEN** `T-1` is `in-review` and unassigned and `tix claim T-1 --json` runs
- **THEN** it SHALL fail with `move-backward`, `error.details` SHALL be `{key: "T-1", from: "in-review", to: "in-progress"}`, and nothing SHALL be written

#### Scenario: Reopen by claim
- **WHEN** `T-1` is `not-planned` and `tix claim T-1 --backward` runs
- **THEN** `T-1` SHALL be assigned to the person and `in-progress`, with empty `resolution` and `resolved`

### Requirement: Next ticket

`tix next [--component C] [--module M]` SHALL claim the first ticket in `workflow.ready` that is unassigned or the person's own and not claimed by another worktree of the clone less than 24 hours ago, ordered by `priorities` (empty last), then `rank` (empty last), then key, and move it to `workflow.start` as `claim` does, never adding `move-backward`. Its result SHALL be `{ticket, warnings}`; with no match it SHALL succeed with `result.ticket: null`.

#### Scenario: Next orders by priority then rank
- **WHEN** `todo` (`workflow.ready`) tickets `T-1` (Low, rank 1000), `T-2` (High, rank 5000) and `T-3` (High, rank 2000) exist
- **THEN** `tix next` SHALL claim `T-3`

#### Scenario: Two worktrees ask for work
- **WHEN** two worktrees of one clone run `tix next` and only `T-3` is eligible
- **THEN** one SHALL claim `T-3` and the other SHALL get `result.ticket: null`

#### Scenario: Backlog is not picked
- **WHEN** the only unassigned tickets are `backlog` and `tix next --json` runs
- **THEN** it SHALL succeed with `result.ticket: null`

### Requirement: Links and relations

`tix link KEY` SHALL take one of `--pr <url>`, `--commit <repo>@<sha> --url <url>`, `--change <name> [--path <dir>] [--archived]` or `--rel <relation> <KEY2>` (not `parent`/`child`, else `usage`). A local relation SHALL be written in both folders; an external `KEY2` SHALL need `--url`. URLs SHALL be `https:`. A link recorded on both sides SHALL be a no-op when repeated; `unlink` SHALL remove both sides.

#### Scenario: Blocking relation both ways
- **WHEN** `tix link T-1 --rel blocks T-2` succeeds
- **THEN** `T-1/relations.md` SHALL list `T-2` under `blocks` and `T-2/relations.md` SHALL list `T-1` under `is_blocked_by`

#### Scenario: Parent only through edit
- **WHEN** `tix link T-1 --rel parent T-2` runs
- **THEN** it SHALL fail with `usage` and write nothing

#### Scenario: Non-http URL
- **WHEN** `tix link T-1 --pr 'javascript:alert(1)'` runs
- **THEN** it SHALL fail with `usage` and write nothing

### Requirement: Missing local link target

A local `KEY2` (prefix `prefix` or in `local_prefixes`) without a folder SHALL fail with `unknown-key` when `--url` is absent, unless `KEY` already records the link ("One-sided link completion"); with `--url` it SHALL be written in `KEY`'s folder only, with a warning naming `KEY2` (the format's link-target rule).

#### Scenario: Missing local key
- **WHEN** no `T-999/` folder exists and `tix link T-1 --rel blocks T-999` runs
- **THEN** it SHALL fail with `unknown-key` and write nothing

#### Scenario: Missing local key with URL
- **WHEN** no `T-999/` folder exists and `tix link T-1 --rel blocks T-999 --url https://example.com/T-999` runs
- **THEN** it SHALL exit 0 with a warning naming `T-999`, write the `link` in `T-1` only, and `tix validate` SHALL report a warning and no error

### Requirement: One-sided link completion

When a local relation between `KEY` and `KEY2` is recorded in one folder only, `tix link KEY --rel R KEY2` SHALL write the missing side (the inverse in `KEY2`, or `R` in `KEY`) and SHALL NOT repeat the recorded one. While `KEY` records it and local `KEY2` still has no folder, the command SHALL succeed without writing, with or without `--url`, warning that `KEY2` is missing.

#### Scenario: Target created after a one-sided link
- **WHEN** `T-1` holds a one-sided `blocks` link to `T-999`, `T-999` is then created, and `tix link T-1 --rel blocks T-999` runs
- **THEN** `T-999/relations.md` SHALL list `T-1` under `is_blocked_by`, `T-1/events.jsonl` SHALL be unchanged, and `tix validate` SHALL report no `relation-asymmetric` error

#### Scenario: Repeat before the target exists
- **WHEN** `T-1` holds a one-sided `blocks` link to `T-999`, no `T-999/` exists, and `tix link T-1 --rel blocks T-999` runs without `--url`
- **THEN** it SHALL exit 0 with a warning naming `T-999` and write nothing

### Requirement: Change links

`--change <name>` SHALL link every active change directory with that name in the root repo and its submodules, or only `--path`, and SHALL fail with `not-found` when none exists. `--archived` SHALL, for each linked path of that name now under `archive/<date>-<name>` (newest date), write `unlink` of the old path and `link` of the archived path.

#### Scenario: Per-module changes with one name
- **WHEN** `persisted-query-model` exists in two submodules and `tix link T-1 --change persisted-query-model` runs
- **THEN** `T-1/relations.md` SHALL list both paths under `changes`

#### Scenario: Relink after archive
- **WHEN** change `fix-x` was archived to `openspec/changes/archive/2026-12-01-fix-x/` and `tix link T-1 --change fix-x --archived` runs
- **THEN** `T-1/relations.md` SHALL list only the archived path for `fix-x`

### Requirement: Comments

`tix note KEY "<text>"` (or `--body-file F`) SHALL add one comment with a new `n-` id, the person as author and the UTC minute, at its `(created, id)` position, with body headings of level 3 or less demoted to level 4. Its themes SHALL be the format core's `comment_themes` matches plus any configured `--theme`. Bodies with an unfenced conflict-marker line SHALL be `usage`. Existing comments SHALL never change.

#### Scenario: First comment creates the file
- **WHEN** `T-1` has no `comments.md` and `tix note T-1 "looks good" --theme decision` succeeds
- **THEN** `T-1/comments.md` SHALL exist with one comment heading carrying the returned id and a `themes: decision` line

#### Scenario: Themes from patterns
- **WHEN** `config.yaml` has `{theme: decision, pattern: "decided"}` and `tix note T-1 "We Decided to drop X"` runs
- **THEN** the comment SHALL carry `themes: decision`

#### Scenario: Forged heading in a body
- **WHEN** a note body contains the line `### 2026-01-01 10:00 · Anna · n-AAAAAA`
- **THEN** it SHALL be written as `#### 2026-01-01 10:00 · Anna · n-AAAAAA` and `tix validate` SHALL pass

#### Scenario: Two notes in one minute stay ordered
- **WHEN** two notes are added within the same UTC minute
- **THEN** `comments.md` SHALL list them in `(created, id)` order and the earlier comment's text SHALL be unchanged

### Requirement: Configured note themes

A `--theme` that is no `comment_themes` theme SHALL fail with `unknown-value` and write nothing. This is a write-time rule only: the format treats an unconfigured theme in an existing comment as a warning.

#### Scenario: Unconfigured theme rejected
- **WHEN** `comment_themes` defines no `legacy` theme and `tix note T-1 "x" --theme legacy` runs
- **THEN** it SHALL fail with `unknown-value` and write nothing

### Requirement: Editing static fields

`tix edit KEY` with field flags (`--title`, `--type`, `--priority`, `--rank`, `--component`, `--module`, `--label`, `--fix-version`, `--add-*`/`--remove-*`, `--body-file`) SHALL change those fields without a prompt and record one `edit` event listing the changed keys, `description` for the body. Without these or `--parent` it SHALL open `$EDITOR` only on a TTY without `--json` (on Windows only when `EDITOR` is set), else `usage`. Derived keys SHALL NOT change; a no-op SHALL add no event.

#### Scenario: Non-interactive rank change
- **WHEN** `tix edit T-1 --rank 1500 --json` runs with stdin closed
- **THEN** `T-1/ticket.md` SHALL carry `rank: 1500` and the last event SHALL be `edit` with `fields: [rank]`

#### Scenario: Derived key rejected
- **WHEN** `tix edit T-1 --status done` runs
- **THEN** it SHALL fail with `usage` and write nothing

#### Scenario: No TTY without flags
- **WHEN** `tix edit T-1 --json` runs with no field flag
- **THEN** it SHALL fail with `usage` and start no editor

### Requirement: Rank range

`--rank` SHALL be an integer from 0 to 9007199254740991 (the format's maximum) or `""` to clear, else `usage`.

#### Scenario: Rank above the maximum
- **WHEN** `tix edit T-1 --rank 9007199254740992` runs
- **THEN** it SHALL fail with `usage` and write nothing, while `--rank 9007199254740991` SHALL succeed

### Requirement: Reparenting

`tix edit KEY --parent <K>` SHALL write the `parent`/`child` `link` / `unlink` events on the child, the old parent and the new parent, and re-derive `parent`; `--parent ""` SHALL unlink them. No `edit` event SHALL list `parent`. A self-parent, `K` already `KEY`'s parent, or a cycle SHALL fail with `usage`. Cycle check: follow `K`'s `parent` one ticket at a time; reaching `KEY` is a cycle; a revisit, missing folder or no local parent ends it. A `tix` rule only.

#### Scenario: Parent cycle rejected
- **WHEN** `T-2` has parent `T-1` and `tix edit T-1 --parent T-2` runs
- **THEN** it SHALL fail with `usage` and write nothing

#### Scenario: Same parent rejected
- **WHEN** `T-2` has parent `T-1` and `tix edit T-2 --parent T-1` runs
- **THEN** it SHALL fail with `usage` and write nothing

#### Scenario: Existing cycle elsewhere
- **WHEN** a merge left `T-7` and `T-8` parents of each other and `tix edit T-1 --parent T-7` runs
- **THEN** the walk SHALL stop at the revisit and the command SHALL succeed

#### Scenario: Clear the parent
- **WHEN** `tix edit T-2 --parent ""` runs and `T-2` has parent `T-1`
- **THEN** `T-2/ticket.md` SHALL have an empty `parent`, `T-1/relations.md` SHALL no longer list `T-2`, and `tix validate` SHALL pass

### Requirement: State renames and retirements

`tix config rename-state OLD NEW` SHALL replace `OLD` in the workflow (incl. `initial`, `start`, `ready`) and record `workflow.renamed`; `retire-state S` SHALL remove `S`, its `category` and `labels` entries, record `workflow.retired.S` with `S`'s `category`, and return keys still in `S` as `result.cleanup`. `since`: the first whole UTC second after now and every event. Inactive name: `unknown-value`; used or recorded `NEW`: `usage` (see "Workflow edits refused").

#### Scenario: Rename a state
- **WHEN** `T-1` is `in-review` and `tix config rename-state in-review review` runs
- **THEN** `config.yaml` SHALL list `review` and record `in-review` under `workflow.renamed`, `T-1/ticket.md` SHALL say `status: review`, `T-1/events.jsonl` SHALL be unchanged, and `tix validate` SHALL pass

#### Scenario: Retire a state with history
- **WHEN** a custom `on-hold` state has `labels.on-hold: "On hold"`, no ticket folds to it, `T-5` once moved `in-progress → on-hold → in-progress`, and `tix config retire-state on-hold` runs
- **THEN** `config.yaml` SHALL hold no `on-hold` state, `workflow.category` or `labels` entry, `workflow.retired.on-hold` SHALL be `{since, category: in-progress}`, and `tix validate` and `tix validate --base` against the commit before the retirement SHALL pass

#### Scenario: Rename the initial state of an imported tree
- **WHEN** `JNG-5` is an imported folder without `create` or `move` that folds from `workflow.initial` `backlog`, and `tix config rename-state backlog open` runs
- **THEN** it SHALL fail with `usage` naming `JNG-5` and write nothing

#### Scenario: Retire a state still in use
- **WHEN** `T-2` is `on-hold` and `tix config retire-state on-hold` runs
- **THEN** it SHALL succeed, record `workflow.retired.on-hold`, and `result.cleanup` SHALL name `T-2`; `tix validate` SHALL report `T-2` until `tix move T-2 backlog` (or any other active state) runs

#### Scenario: Rename the start state
- **WHEN** `tix config rename-state in-progress doing` runs
- **THEN** `workflow.start` SHALL be `doing` and `tix validate` SHALL pass

### Requirement: Workflow edits refused

These SHALL fail with `usage` naming the state and the keys, writing nothing: `retire-state` of `workflow.initial`, `workflow.start` or `workflow.ready`; `rename-state` of `workflow.initial` while an imported folder without `create` or `move` folds from it. Renaming `workflow.initial` otherwise SHALL succeed.

#### Scenario: Retire the initial state
- **WHEN** `tix config retire-state backlog` runs and `backlog` is `workflow.initial`
- **THEN** it SHALL fail with `usage` naming `backlog` and write nothing

#### Scenario: Retire the start or ready state
- **WHEN** `tix config retire-state in-progress` runs (`workflow.start`), and again `tix config retire-state todo` (`workflow.ready`)
- **THEN** each SHALL fail with `usage` naming the state and its key and write nothing

#### Scenario: Rename the initial state of a local tree
- **WHEN** no imported folder exists and `tix config rename-state backlog open` runs
- **THEN** it SHALL succeed, `workflow.initial` SHALL be `open`, and `tix validate` SHALL pass

### Requirement: Resolution renames and retirements

`tix config rename-resolution OLD NEW` SHALL replace `OLD` in `resolutions` and record `resolutions_renamed`; `retire-resolution R` SHALL remove `R`, record `resolutions_retired`, and return the keys still folding to `R` as `result.cleanup`, for repair by "Changing the resolution in place" or "Leaving a state with a retired resolution". `since` SHALL be set as for states. An inactive name SHALL be `unknown-value`.

#### Scenario: Rename a resolution
- **WHEN** `T-1` was closed `not-planned` with resolution `Wont fix` and `tix config rename-resolution "Wont fix" "Won't do"` runs
- **THEN** `T-1/ticket.md` SHALL say `resolution: Won't do`, `T-1/events.jsonl` SHALL be unchanged, and `tix validate` SHALL pass

#### Scenario: Retire an unused resolution
- **WHEN** no ticket folds to resolution `Obsolete`, `T-3` once had it and now folds to `not-planned` with `Won't do`, and `tix config retire-resolution Obsolete` runs
- **THEN** `resolutions` SHALL no longer list `Obsolete`, `resolutions_retired.Obsolete` SHALL be recorded with its `since`, no `events.jsonl` SHALL change, and `tix validate` SHALL pass

#### Scenario: Retire a resolution still in use
- **WHEN** `T-2` folds to `done` with resolution `Fixed` and `tix config retire-resolution Fixed` runs
- **THEN** it SHALL succeed, record `resolutions_retired.Fixed`, and `result.cleanup` SHALL name `T-2`; `tix validate` SHALL report `T-2` until `tix move T-2 done --resolution "Won't do"` runs

### Requirement: Relation renames and retirements

`tix config rename-relation OLD NEW` SHALL rename that direction in its pair and record `relations_renamed`; `retire-relation NAME` SHALL remove the pair and record both directions in `relations_retired`, each with its `inverse`, failing with `usage` naming the keys while any folder folds a link under either direction. Both SHALL re-derive affected folders. An inactive `OLD` or `NAME` SHALL be `unknown-value`; an invalid or used `NEW` SHALL be `usage`.

#### Scenario: Rename a relation direction
- **WHEN** `T-1` blocks `T-2` and `tix config rename-relation is_blocked_by blocked_by` runs
- **THEN** `T-2/relations.md` SHALL list `T-1` under `blocked_by`, no `events.jsonl` SHALL change, and `tix validate` SHALL pass

#### Scenario: Retire a relation still linked
- **WHEN** `T-1` blocks `T-2` and `tix config retire-relation blocks` runs
- **THEN** it SHALL fail with `usage` naming `T-1` and `T-2` and write nothing

### Requirement: Config edits keep the file's layout

Every `tix config` command SHALL edit only the changed keys of `tickets/config.yaml` in place: every other line SHALL stay byte-identical, comments, blank lines and key order included. A comment attached to a removed key (its own line comment, or comment lines directly above it) SHALL be removed with it.

#### Scenario: Comments kept
- **WHEN** `config.yaml` holds a comment line above `workflow.states` and a blank line between sections, and `tix config rename-state in-review review` runs
- **THEN** the comment and the blank line SHALL remain and every line that neither names `in-review` nor belongs to the added `workflow.renamed` entry SHALL be byte-identical

#### Scenario: Comment of a removed key
- **WHEN** a comment line `# on hold label` stands directly above `labels.on-hold`, another comment stands above `workflow.states`, and `tix config retire-state on-hold` runs
- **THEN** `# on hold label` SHALL be gone with the label, the other comment SHALL remain, and every line outside the removed and added entries SHALL be byte-identical

### Requirement: Search weights on renames and retirements

`retire-state S`, `retire-relation NAME` and `retire-resolution R` SHALL fail with `usage` listing every `search_weights` condition that names `S`, `NAME` or its inverse, or `R`, and write nothing. `rename-state`, `rename-relation` and `rename-resolution` SHALL rewrite every such condition (a `status` or `resolution` value, a relation direction field) to the new name in the same `config.yaml` edit.

#### Scenario: Retire a state named in search weights
- **WHEN** no ticket folds to `on-hold`, a `search_weights` rule has `when: {status: on-hold}`, and `tix config retire-state on-hold` runs
- **THEN** it SHALL fail with `usage` naming that rule's condition and write nothing

#### Scenario: Retire a resolution named in search weights
- **WHEN** no ticket folds to resolution `Obsolete`, a `search_weights` rule has `when: {resolution: Obsolete}`, and `tix config retire-resolution Obsolete` runs
- **THEN** it SHALL fail with `usage` naming that rule's condition and write nothing

#### Scenario: Rename updates search weights
- **WHEN** `search_weights` rules have `when: {status: {in: [in-review, done]}}` and `when: {is_blocked_by: {exists: true}}`, and `tix config rename-state in-review review` and `tix config rename-relation is_blocked_by blocked_by` run
- **THEN** the conditions SHALL read `status: {in: [review, done]}` and `blocked_by: {exists: true}`, and `tix validate` SHALL pass

### Requirement: Attachments

`tix attach KEY <file>` SHALL copy the file to `tickets/<KEY>/attachments/<a-id>-<sanitized name>` (the format core's `sanitizeFileName`) and record the row (`location` `attachments/<a-id>-<sanitized name>`, `sha256`, size, MIME type); it SHALL write no event. It SHALL refuse to overwrite an existing path. `repo:<path>@<sha>` and `https:` URLs SHALL be recorded without a file.

#### Scenario: Attach never overwrites
- **WHEN** `tickets/T-1/attachments/<a-id>-<name>` already exists
- **THEN** `tix attach` SHALL fail with `exists`, leave the existing file unchanged and record no attachment row

#### Scenario: Repo reference needs no git-lfs
- **WHEN** `tix attach T-1 repo:models/a.model@3f2c1d0` runs on a machine without `git-lfs`
- **THEN** it SHALL record the reference and succeed

### Requirement: Attachment staging in Git LFS

In git, `tix attach KEY <file>` SHALL write the file and row under the lock, release it, then stage the file with `git add` so the Git LFS clean filter creates the object, with no `tix` time limit. It SHALL fail with `external-tool` naming `git-lfs` when `git-lfs` is missing; in `--root` mode it SHALL store the file without staging. Staging that one file SHALL be `tix`'s only change to staged content; the bytes SHALL reach the LFS server only with the user's `git push`.

#### Scenario: Attached file is staged as an LFS pointer
- **WHEN** `tix attach T-1 shot.png` succeeds in a repository set up by `tix init`
- **THEN** the index SHALL hold an LFS pointer for `tickets/T-1/attachments/<a-id>-shot.png` whose oid equals the row's `sha256`, and `tix validate` SHALL pass

#### Scenario: Attach without git-lfs
- **WHEN** `git-lfs` is not installed and `tix attach T-1 shot.png` runs
- **THEN** it SHALL fail with `external-tool` and write no file and no row

#### Scenario: Staging failure keeps the attachment
- **WHEN** `git add` of the stored file fails after the row was written
- **THEN** `attach` SHALL fail with `external-tool`, keep the file unstaged and the row, put the exact `git add -- <path>` command in `error.details`, and `tix validate` SHALL pass

### Requirement: Staged attachment is an LFS pointer

Before taking the lock, `tix attach` SHALL fail with `external-tool` naming `git lfs install`, writing nothing, when `filter.lfs` is not configured. After staging, it SHALL verify that the staged blob is an LFS pointer whose oid equals the computed `sha256`, else unstage and fail with `external-tool`, keeping file and row and naming the retry command, so raw bytes are never staged.

#### Scenario: LFS filter not active
- **WHEN** `git-lfs` is installed but `filter.lfs` is not configured and `tix attach T-1 shot.png` runs
- **THEN** it SHALL fail with `external-tool`, the index SHALL hold no entry for the file, and no file or row SHALL remain

### Requirement: Attachment fetch

`tix fetch KEY <id>` SHALL download exactly that one file in place, although `fetchexclude = tickets/**` is committed, and SHALL then verify the file against the row's `sha256`, failing with `validation-failed` on a mismatch and restoring the pointer file. It SHALL use no cache directory. Without `git-lfs` it SHALL fail with `external-tool` and a message naming `git-lfs`; every other command, `validate` included, SHALL work without `git-lfs`.

#### Scenario: File appears in place
- **WHEN** `tix fetch T-1 a-7HM2QX` runs in a clone holding only the pointer for that attachment
- **THEN** `tickets/T-1/attachments/a-7HM2QX-<name>` SHALL hold the content, its sha256 SHALL equal the row, and no other attachment SHALL be downloaded

#### Scenario: Row disagrees with the content
- **WHEN** the pulled file's sha256 differs from the row's `sha256`
- **THEN** `tix fetch` SHALL fail with `validation-failed` naming the file

#### Scenario: git-lfs missing
- **WHEN** `git-lfs` is not installed and `tix fetch T-1 a-7HM2QX` runs
- **THEN** it SHALL fail with `external-tool` and a message naming `git-lfs`, while `tix validate` and `tix show T-1` SHALL still succeed

### Requirement: Fetch input checks

Before running `git lfs`, `tix fetch` SHALL check the row: a `location` whose basename does not match `<id>-[A-Za-z0-9._-]+` inside `tickets/<KEY>/attachments/` SHALL fail with `validation-failed` naming the row; a `repo:` or URL row SHALL fail with `usage`.

#### Scenario: Glob in a recorded location
- **WHEN** the row of `a-7HM2QX` records the location `attachments/a-7HM2QX-*` and `tix fetch T-1 a-7HM2QX` runs
- **THEN** it SHALL fail with `validation-failed` naming the row and run no `git lfs` command

#### Scenario: Fetch of a reference row
- **WHEN** `a-9K2M4P` records `repo:models/a.model@3f2c1d0` and `tix fetch T-1 a-9K2M4P` runs
- **THEN** it SHALL fail with `usage`

### Requirement: LFS server authentication

`tix` SHALL store and pass no LFS credentials. `tix fetch`, and the user's `git push` of files staged by `tix attach`, SHALL authenticate through the git credential helper configured for the LFS host: the git host by default, or the server named by `lfs.url` (e.g. with a personal access token). No other command SHALL need LFS credentials.

#### Scenario: Fetch from a separate LFS server
- **WHEN** the committed `.lfsconfig` sets `url` to a separate LFS server and `tix fetch T-1 a-7HM2QX` runs
- **THEN** `tix` SHALL run `git lfs pull` without credential arguments, leaving authentication to the git credential helper for that server

#### Scenario: Validate needs no LFS credentials
- **WHEN** `tix validate` runs on a pointer-only checkout with no credential for the LFS server
- **THEN** it SHALL check every `attachments/` row against its pointer without contacting the LFS server

### Requirement: Reindex

`tix index` SHALL regenerate `tickets/index.md` from the ticket files, conforming to `ticket/index@1`, byte-deterministic, without timestamps, with one `key | title | status | comments` row per ticket. Running it twice on an unchanged tree SHALL leave the file unchanged. Its result SHALL carry `changed`: `true` when it wrote `index.md`, else `false`.

#### Scenario: Reindex is deterministic
- **WHEN** `tix index` runs twice with no ticket change in between
- **THEN** the second run SHALL return `result.changed: false` and `index.md` SHALL be byte-identical

### Requirement: Merge resolution

`tix resolve` SHALL support merging the default branch into a non-default branch and rebasing onto it, else fail with `conflict`. Under the lock, for every folder changed on either side since the merge base, it SHALL union events, comments and attachment rows by id, re-derive, and merge static fields three-way. It SHALL fail with `conflict` on what is left, write only under `tickets/`, never change the git index (staging area), take the default side's `index.md`, and report every path written.

#### Scenario: Both sides changed a ticket
- **WHEN** the branch added a `move` event and develop added a `note` and an `assign` to `T-1`
- **THEN** after `tix resolve` `T-1/events.jsonl` SHALL hold develop's lines unchanged and in order, followed by the branch-only lines, derived files SHALL match, and no conflict marker SHALL remain under `T-1/`

#### Scenario: Same move on both sides
- **WHEN** both sides moved `T-1` from `todo` to `in-progress`
- **THEN** `tix resolve` SHALL keep both events and the result SHALL pass `tix validate`

#### Scenario: Cleanly merged folder is re-derived
- **WHEN** git auto-merged `T-1` without conflict but its derived keys disagree with the merged events
- **THEN** `tix resolve` SHALL re-derive `T-1` and list it among the written paths

#### Scenario: Static field conflict left to a human
- **WHEN** both sides changed the `title` of `T-1` differently
- **THEN** `tix resolve` SHALL fail with `conflict` and `error.details.conflicts` SHALL name `T-1/ticket.md` and `title`

#### Scenario: Concurrent assign is a warning
- **WHEN** after the merge base the branch assigned `T-1` to Levente and develop assigned it to Anna
- **THEN** `tix resolve` SHALL succeed and `warnings` SHALL name the branch `assign`

#### Scenario: Unsupported merge direction
- **WHEN** the default branch is checked out and a feature branch that already contains it is being merged in
- **THEN** `tix resolve` SHALL fail with `conflict` naming the supported flow and write nothing

### Requirement: Config conflicts in resolve

When both sides changed `tickets/config.yaml` since the merge base and git left it unmerged in the index (merge or rebase), `tix resolve` SHALL fail with `conflict` naming `tickets/config.yaml` and write nothing. After the human resolves and stages it, a re-run SHALL use the staged file. A cleanly merged `config.yaml` SHALL be used as merged; an error in it SHALL be a `conflict` only when the default side's `config.yaml` alone has no such error, else a warning.

#### Scenario: Both sides changed config.yaml
- **WHEN** develop and the branch changed the same `config.yaml` line differently and `tix resolve` runs during the merge
- **THEN** it SHALL fail with `conflict`, `error.details.conflicts` SHALL name `tickets/config.yaml`, and no file under `tickets/` SHALL change

#### Scenario: Cleanly merged config.yaml with an error
- **WHEN** develop added component `db` and the branch added a `workflow.labels` entry for the non-state `wip` to `config.yaml`, and git merged the file cleanly
- **THEN** `tix resolve` SHALL fail with `conflict` naming `tickets/config.yaml` and the rule, while the same entry already on develop SHALL be a warning

### Requirement: Resolve reports stale branch events

After the union and any renumbering, `tix resolve` SHALL check its scope against the default side and SHALL NOT rewrite event lines for renames. An error the branch caused (on a branch-only event, or absent when the default side is checked alone) SHALL be a `conflicts` entry and fail with `conflict`, except a retired state, resolution or relation direction folded through branch events dated before its `since`: a warning plus a cleanup follow-up. Other diagnostics SHALL be warnings.

#### Scenario: Backward branch move is not reported
- **WHEN** the branch moved `T-3` `done → todo` and develop did not touch `T-3`
- **THEN** `tix resolve` SHALL succeed with no `conflicts` or `warnings` entry for that move

#### Scenario: Stale move after a close on develop
- **WHEN** develop moved `T-1` `todo → not-planned` at 10:00 and the branch moved it `todo → in-progress` at 11:00
- **THEN** `tix resolve` SHALL fail with `conflict` and `conflicts` SHALL name the branch move's id and the folded status `not-planned`

#### Scenario: Branch event before a rename
- **WHEN** the branch moved `T-1` to `in-review` and develop later renamed state `in-review` to `review` (its `since` after the branch move)
- **THEN** `tix resolve` SHALL succeed, the branch move SHALL be byte-identical, `T-1/ticket.md` SHALL say `status: review`, and `tix validate --base` SHALL pass

#### Scenario: Branch event after a rename
- **WHEN** develop renamed state `in-review` to `review` and the branch, cut before, moved `T-1` to `in-review` after that rename's `since`
- **THEN** `tix resolve` SHALL fail with `conflict` naming the branch move and the renamed state

#### Scenario: Same-status branch move is a no-op
- **WHEN** develop moved `T-1` `todo → in-progress` and the branch moved it `todo → in-progress` with a different id
- **THEN** `tix resolve` SHALL report no conflict for the branch move

#### Scenario: Branch move before a retirement
- **WHEN** the branch moved `T-2` to a custom `on-hold` at 09:00 and develop retired state `on-hold` at 10:00
- **THEN** `tix resolve` SHALL succeed, `warnings` SHALL hold `name-retired` for `T-2` without `eventId`, and `followUps` SHALL hold `tix move T-2 backlog` (`workflow.initial`), while the same move at 11:00 SHALL fail with `conflict`

#### Scenario: Branch link before a relation retirement
- **WHEN** the branch ran `tix link T-1 --rel blocks T-2` at 09:00 and develop retired relation `blocks` at 10:00
- **THEN** `tix resolve` SHALL succeed, `warnings` SHALL hold `name-retired` for `T-1` and `T-2` without `eventId`, and `followUps` SHALL hold `tix unlink T-1 --rel blocks T-2`, while the same link at 11:00 SHALL fail with `conflict`

#### Scenario: Default-side damage is a warning
- **WHEN** develop added to `T-1` a `link` to the missing local key `T-99` without `url`, and the branch moved `T-1` `todo → in-progress`
- **THEN** `tix resolve` SHALL succeed and `warnings` SHALL hold the `relation-target-missing` diagnostic, while the same link added by the branch SHALL fail with `conflict`

### Requirement: Resolve event remedies

`tix resolve` SHALL accept repeatable `--drop-event <KEY> <id>` and `--reid <KEY> <id>` and apply them before the core checks. `--drop-event` SHALL remove one branch-only line in scope, not a `create`, `edit` or renumbering line. `--reid` SHALL give a fresh id to the branch event line, comment or attachment row whose id clashes with a different default-side item of its kind. Any other target SHALL fail with `usage`, writing nothing. Results SHALL carry `dropped` and `reIded`.

#### Scenario: Drop a stale branch move
- **WHEN** develop moved `T-1` `todo → not-planned`, the branch moved it `todo → in-progress` later, and `tix resolve --drop-event T-1 <branch move id>` runs
- **THEN** it SHALL succeed, `T-1/events.jsonl` SHALL hold develop's lines unchanged followed by the other branch-only lines without the dropped one, and `result.dropped` SHALL name `T-1` and the id

#### Scenario: Re-id a colliding event
- **WHEN** a branch line of `T-1` has the id of a different develop line and `tix resolve --reid T-1 <id>` runs
- **THEN** it SHALL succeed, the branch line SHALL be appended with a new id and otherwise unchanged, and `result.reIded` SHALL name the old and new id

#### Scenario: Re-id a colliding comment
- **WHEN** a branch comment of `T-1` has the id of a different develop comment and `tix resolve --reid T-1 <id>` runs
- **THEN** it SHALL succeed, the branch comment SHALL keep its heading and body under a new id at its `(created, id)` position, and `result.reIded` SHALL name the old and new id

#### Scenario: Default-side line not droppable
- **WHEN** `tix resolve --drop-event T-1 <id>` names a line present on the default side
- **THEN** it SHALL fail with `usage` naming the id and write nothing

#### Scenario: Create event not droppable
- **WHEN** `tix resolve --drop-event T-1 <id>` names the branch's `create` event of `T-1`
- **THEN** it SHALL fail with `usage` naming the id and write nothing

### Requirement: Key collision renumbering

When folder unions hold two different `create` ids during a merge, `tix resolve` SHALL keep every default-branch ticket and renumber branch tickets in key order from one cursor, reserving each key with `MERGE_HEAD` and the `create` id (reused on a re-run), until no collision remains. For each branch-only link (incl. `parent`/`child`) in scope to an old key it SHALL append `unlink` old + `link` new with fresh ids, never changing a line, and report follow-ups. Rebase: `conflict`.

#### Scenario: Concurrent new tickets
- **WHEN** the branch created `T-43` "A" and develop gained a different `T-43` "B" before merge
- **THEN** after `tix resolve` develop's `T-43` SHALL be unchanged, the branch ticket SHALL be `T-44` in all its files, branch-only links to it SHALL point to `T-44` through appended `unlink` + `link` events, and every original event line SHALL be byte-identical

#### Scenario: Two collisions
- **WHEN** the branch created `T-43` and `T-44` and develop gained different `T-43` and `T-44`
- **THEN** the branch tickets SHALL become `T-45` and `T-46`

#### Scenario: Re-run after renumbering keeps the new key
- **WHEN** a `tix resolve` that renumbered `T-43` to `T-44` was interrupted after writing part of `T-44/` and runs again with the same `MERGE_HEAD`
- **THEN** the branch ticket SHALL again be `T-44`, no `T-45/` SHALL exist, and `T-44/` SHALL equal the result of one uninterrupted run

#### Scenario: Collision during rebase
- **WHEN** the same collision appears while rebasing a branch of three commits
- **THEN** `tix resolve` SHALL fail with `conflict` at the first step that shows it and SHALL change no default-branch ticket

#### Scenario: Follow-ups reported
- **WHEN** the renumbered ticket has an attachment file and the branch name contains the old key
- **THEN** the attachment SHALL be under `T-44/attachments/` with its row unchanged, `paths` SHALL list both its old and new path, and `followUps` SHALL list the branch name, which SHALL NOT be changed

### Requirement: Validation entry point

`tix validate` SHALL run the format core's tree check over the tracked-file list (git cached plus untracked-not-ignored under `tickets/`, or every file but `.lock` and `*.tix-tmp` in `--root` mode), exit 1 with `validation-failed` on any error and 0 on warnings only. It SHALL apply the core's `.schema/` copy rule. `--base <ref>` SHALL check `index.md` against the merge base and report key collisions; `--key` SHALL limit the check.

#### Scenario: New untracked ticket is checked
- **WHEN** `tix new` created `T-5` and it is not yet `git add`-ed
- **THEN** `tix validate` SHALL check `T-5`

#### Scenario: Config workflow keys checked
- **WHEN** `config.yaml` carries a `workflow.transitions` key, or lacks `workflow.start`, or sets `workflow.ready` to an `in-progress`-category state, and `tix validate` runs
- **THEN** it SHALL exit 1 with `validation-failed` and a `config.yaml` diagnostic from the format core

#### Scenario: Branch changed index.md
- **WHEN** `tix validate --base origin/develop` runs on a branch that changed `tickets/index.md` since the merge base
- **THEN** it SHALL fail with `validation-failed` and a diagnostic for `index.md`

#### Scenario: Branch merely behind
- **WHEN** develop gained a reindex commit after the branch was cut and the branch did not touch `index.md`
- **THEN** `tix validate --base origin/develop` SHALL report no `index.md` error

#### Scenario: Unresolvable base ref
- **WHEN** `tix validate --base origin/no-such-branch` runs
- **THEN** it SHALL fail with `usage` (exit 2) and the message SHALL name `origin/no-such-branch`

#### Scenario: No merge base
- **WHEN** `tix validate --base origin/develop` runs in a shallow clone where `origin/develop` resolves but has no merge base with `HEAD`
- **THEN** it SHALL fail with `usage` naming `origin/develop`

#### Scenario: Comparison base after merging develop
- **WHEN** `HEAD` is a merge commit of `origin/develop` into the feature branch, develop moved `T-1` `todo → not-planned`, and `tix validate --base origin/develop` runs
- **THEN** develop's `move` SHALL count as a base event, so no `move-from-stale` is reported for it, while a feature move of `T-1` from `todo` after it SHALL be reported

#### Scenario: Loosened schema
- **WHEN** a PR edits `tickets/.schema/ticket@1.json` so that it differs from the bundled `ticket@1.json`
- **THEN** `tix validate` SHALL fail with a schema-copy diagnostic naming the file

#### Scenario: Stale schema copy
- **WHEN** `.frontmatter.yaml` lists only `ticket@2.json` and `tickets/.schema/ticket@1.json` remains
- **THEN** `tix validate` SHALL fail with a diagnostic naming `ticket@1.json`

### Requirement: Derived-file repair

`tix validate --fix-derived` SHALL, under the lock, replay journals, delete `.tix-tmp` leftovers idle for 2 minutes, re-derive every ticket whose sources parse, and delete emptied optional files, without losing data. A complete last event without a trailing newline SHALL get its `\n` appended. A torn (unparseable) last event line SHALL stay an error unless `--drop-torn-line <KEY>` names that ticket.

#### Scenario: Repair after an interrupted write
- **WHEN** `T-1/events.jsonl` ends with a `move` to `in-review`, `T-1/ticket.md` still says `in-progress` and an untracked `T-1/.ticket.md.tix-tmp` exists, and `tix validate --fix-derived` runs
- **THEN** `T-1/ticket.md` SHALL say `in-review`, the temp file SHALL be gone, and no error SHALL be reported

#### Scenario: Missing final newline repaired
- **WHEN** the last line of `T-1/events.jsonl` is a complete event without a trailing newline and `tix validate --fix-derived` runs
- **THEN** the file SHALL end with that event plus `\n` and no error SHALL be reported

#### Scenario: Torn line is not silently dropped
- **WHEN** `T-1/events.jsonl` ends with an unterminated, unparseable line and `tix validate --fix-derived` runs without `--drop-torn-line`
- **THEN** the line SHALL stay and an error SHALL be reported for `T-1/events.jsonl`

#### Scenario: Producer input contract
- **WHEN** a producer writes only `events.jsonl`, the static `ticket.md` frontmatter keys with the description, and comment and attachment entries, then runs `tix validate --root <dir> --fix-derived`
- **THEN** every derived key, the `ticket.md` heading, facts and `Parent:` lines, `relations.md` and the `comments.md` / `attachments.md` frontmatter SHALL be written and the tree SHALL validate

### Requirement: Safe subprocess and file handling

`tix` SHALL start `git` (including `git lfs`) and `$EDITOR` with argument arrays, never through a shell, and SHALL set no time limit of its own on them outside the lock. It SHALL reject keys and ids that do not match their patterns, and attachment locations outside `tickets/<KEY>/attachments/`, before using them in a path.

#### Scenario: Path traversal key
- **WHEN** `tix show ../../etc` runs
- **THEN** it SHALL fail with `usage` and read no file outside `tickets/`

#### Scenario: Hostile file name
- **WHEN** `tix attach T-1 'docs/a b;$(id).png'` runs
- **THEN** no shell SHALL be invoked and the stored file name SHALL end in `-` followed by the format core's `sanitizeFileName` of `a b;$(id).png`

#### Scenario: Hostile attachment name on fetch
- **WHEN** `attachments.md` records the location `attachments/../../.bashrc` for attachment `a-7HM2QX`
- **THEN** `tix fetch` SHALL fail with `validation-failed` naming the row and write no file

### Requirement: Time limit under the lock

A `git` or `git lfs` call made while `tix` holds the write lock SHALL be killed, with its process tree on Windows, after `TIX_LOCKED_GIT_TIMEOUT_MS` (default 60000; an empty, non-positive or non-integer value is `usage`). The command SHALL then release the lock and fail with `external-tool` naming the git command, following the failure rules of its write. A `.git/index.lock` left behind SHALL be named in `error.details`, not deleted.

#### Scenario: Hung git call under the lock
- **WHEN** `TIX_LOCKED_GIT_TIMEOUT_MS=300`, a `git` call made under the lock hangs, and another writer waits for the lock
- **THEN** the command SHALL fail with `external-tool` naming that git command, the git process SHALL no longer run, and the waiting writer SHALL get the lock

#### Scenario: Slow attachment staging does not block writers
- **WHEN** `git add` of a large attachment runs longer than `TIX_LOCKED_GIT_TIMEOUT_MS` during `tix attach T-1 big.bin` and another writer starts
- **THEN** the other writer SHALL get the lock at once, and `attach` SHALL not be killed and SHALL succeed once `git add` exits

### Requirement: Write confinement

`tix` SHALL write only under `tickets/`, the git index and object store through `attach`'s `git add` and `fetch`'s checkout of that one file, `<git-common-dir>/tix/` (or a `--root` journal beside `tickets/`), git-lfs's object store under `<git-common-dir>/lfs/`, a private `os.tmpdir()` directory for the editor, and the files `init` is specified to write.

#### Scenario: Writes stay confined
- **WHEN** `new`, `move`, `link`, `note`, `edit`, `attach` and `fetch` run in a temp repository with a temp `HOME`
- **THEN** a before/after snapshot of the repository, `HOME` and `os.tmpdir()` SHALL differ only under the listed paths

### Requirement: Performance budgets

`tix show` SHALL finish in under 1 s at p95 of 20 runs on its largest-ticket fixture regardless of tree size, `tix list` in under 3 s at p95 (the slowest of 10 runs), and a full-tree `tix validate` and a `tix config rename-state` each in under 60 s in one run, all on a synthetic 6,324-ticket tree following the JNG distribution (design D17).

#### Scenario: Largest ticket shown in time
- **WHEN** `tix show T-1 --json --root <fixture>` runs 20 times and `T-1` has a 64 KB description, 600 events, 500 relations, 20 comments totalling 32 KB and 30 attachment rows
- **THEN** the p95 wall time SHALL be under 1 s

#### Scenario: Show cost independent of tree size
- **WHEN** the same ticket is shown in a tree of 1 ticket and in a tree of 6,324 tickets
- **THEN** both p95 wall times SHALL be under 1 s and the 6,324-ticket median SHALL exceed the 1-ticket median by at most 100 ms

#### Scenario: List over the full tree
- **WHEN** `tix list --status todo --json` runs 10 times on the 6,324-ticket tree
- **THEN** the slowest run SHALL take under 3 s

#### Scenario: Validate over the full tree
- **WHEN** `tix validate` runs once on the 6,324-ticket tree
- **THEN** it SHALL finish in under 60 s and report no error

#### Scenario: Config rename over the full tree
- **WHEN** `tix config rename-state done closed --root <tree>` runs once on the 6,324-ticket tree
- **THEN** it SHALL finish in under 60 s and `tix validate` SHALL then report no error

#### Scenario: JNG-shaped tickets
- **WHEN** `tix show --json --root <fixture>` runs 20 times each on a ticket shaped like JNG-3541 (32 KB description) and one shaped like JNG-3491 (221 children, 227 events)
- **THEN** each p95 wall time SHALL be under 1 s

#### Scenario: CI's validate in git mode
- **WHEN** `tix validate --base origin/develop` runs once in a synthetic repository holding the 6,324-ticket tree with a two-commit history
- **THEN** it SHALL finish in under 60 s

### Requirement: Budget measurement

The budgets SHALL be measured in the existing nightly budget job (`*.budget.test.ts` files, not `npm test`) over fixtures generated from a fixed seed, in `--root` mode except git-mode `validate --base`, with 2 discarded warm-up runs for `show` and `list` only.

#### Scenario: Budget tests stay out of npm test
- **WHEN** `npm test` runs
- **THEN** no `packages/ticket-cycle` `*.budget.test.ts` file SHALL execute

### Requirement: Validation of event dates and LFS configuration

`tix validate` SHALL report an event dated more than one day ahead of now as an error. `tix validate --base <ref>` SHALL warn when the branch changes `lfs.url`, `fetchexclude` or the `tickets/` lines of `.gitattributes` versus the base.

#### Scenario: Fast clock caught in CI
- **WHEN** `T-1/events.jsonl` holds an event dated three days ahead of now and `tix validate` runs
- **THEN** it SHALL fail with `validation-failed` and a diagnostic naming that event

#### Scenario: LFS server redirected in a PR
- **WHEN** the branch changes `url` in `.lfsconfig` and `tix validate --base origin/develop` runs
- **THEN** it SHALL succeed with a warning naming `.lfsconfig` and the changed key

### Requirement: Stale derived files on show

When derived keys still disagree with the fold after the re-read, `tix show` SHALL return the fold's values and name the stale derived file in `result.warnings`, an optional property of the `show` result.

#### Scenario: Show after an interrupted rename
- **WHEN** `T-1/events.jsonl` ends with a `move` to `in-review` and `T-1/ticket.md` still says `in-progress`, and `tix show T-1 --json` runs
- **THEN** `result.status` SHALL be `in-review` and `result.warnings` SHALL name `T-1/ticket.md`

### Requirement: Supported platforms

Every `tix` command SHALL work on Linux, macOS and Windows. A qa smoke per OS SHALL pack the package, install it globally on a clean VM and run `tix --version`, `init`, `new`, `move`, `validate`, and `attach` plus `fetch` against a local LFS remote.

#### Scenario: Linux and macOS install smoke
- **WHEN** the packed package is installed globally on a clean Linux or macOS VM and the smoke commands run in a fresh git repository
- **THEN** every command SHALL exit 0 and the final `tix validate` SHALL report no error

#### Scenario: Windows install smoke
- **WHEN** the same smoke runs on a clean Windows VM with `core.autocrlf=true`
- **THEN** every command SHALL exit 0, `tickets/` files SHALL keep LF line endings, and the final `tix validate` SHALL report no error

### Requirement: LFS push readiness

In git mode `tix attach` SHALL fail with `external-tool` naming `git lfs install` when the root `.gitattributes` does not track the attachment path with `filter=lfs`, and SHALL warn, naming `git lfs install`, when no `git lfs pre-push` is found in the effective hooks directory's `pre-push` hook.

#### Scenario: Missing pre-push hook
- **WHEN** `core.hooksPath` points to a directory without a git-lfs `pre-push` hook and `tix attach T-1 shot.png` runs
- **THEN** it SHALL succeed and warn naming `git lfs install` and the `core.hooksPath` directory

#### Scenario: Attachment path not tracked by LFS
- **WHEN** `.gitattributes` lacks the `tickets/*/attachments/**` LFS line and `tix attach T-1 shot.png` runs
- **THEN** it SHALL fail with `external-tool` and write no file and no row
