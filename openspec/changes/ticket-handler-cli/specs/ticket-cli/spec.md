## ADDED Requirements

### Requirement: Tickets root resolution

`tix` SHALL operate on `tickets/` in the root repository: the superproject's working tree from inside a submodule, else the current repository's top level. `--root <dir>` / `TIX_ROOT` SHALL select `<dir>/tickets/` without git; every command except `resolve` and `validate --base` SHALL work there. Commands other than `init`, `--version` and `--help` SHALL fail with `not-a-ticket-repo` when the root has no `tickets/config.yaml`.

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
- **THEN** `error.code` SHALL be one of `not-a-ticket-repo`, `usage`, `unknown-key`, `unknown-value`, `invalid-transition`, `assigned-to-other`, `reason-required`, `no-identity`, `lock-busy`, `stale`, `conflict`, `validation-failed`, `external-tool`, `io`, `not-found`, `exists`

### Requirement: Result shapes

The package SHALL ship, under `cli-schemas/` and exported as `./cli-schemas/*`, one JSON Schema per command `result` and per error code's `details`. Within envelope version 1 a schema SHALL only gain optional properties. `validation-failed` details SHALL carry `diagnostics`, and `conflict` details SHALL carry `paths`, `conflicts`, `warnings` and `followUps`.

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

Every state change SHALL append its event lines to each touched folder (both ends of a relation; child, old and new parent on a reparent) and rewrite or delete that folder's derived files through the format core in the same command. A command rejected by a precondition SHALL leave the tree and the git-common-dir state byte-identical. On an I/O failure `tix` SHALL restore every touched file and fail with `io`. `tix` SHALL never stage, commit or push.

#### Scenario: Derived state follows the event
- **WHEN** `tix move T-1 in-review` succeeds
- **THEN** `T-1/events.jsonl` SHALL end with one `move` from the prior state to `in-review`, `T-1/ticket.md` SHALL carry `status: in-review`, and `tix validate` SHALL report no error for `T-1`

#### Scenario: Rejected write changes nothing
- **WHEN** `tix move T-1 done` or `tix new Saga "X"` is rejected by a precondition
- **THEN** every file under `tickets/` and under `<git-common-dir>/tix/` SHALL be byte-identical to its state before the command

#### Scenario: Last relation removed
- **WHEN** `T-1` has a single relation and `tix unlink T-1 --rel blocks T-2` succeeds
- **THEN** `T-1/relations.md` SHALL no longer exist and `tix validate` SHALL pass

#### Scenario: Clock behind the newest event
- **WHEN** the machine clock is one hour behind the newest event of `T-1` and `tix move T-1 in-review` succeeds
- **THEN** the new event's `ts` SHALL be later than every existing event and the folded status SHALL be `in-review`

#### Scenario: No git side effects
- **WHEN** any `tix` command succeeds
- **THEN** the git index and `HEAD` SHALL be unchanged

### Requirement: Write lock

Write commands, `resolve` and `validate` SHALL hold `tickets/.lock` (created exclusively with pid, host, start time and token, mtime refreshed while held). Editors and uploads SHALL run outside it. A live or recently written unreadable lock SHALL be waited on, then `lock-busy`. A lock SHALL be broken only when its pid is dead on this host, or when it is a foreign or unreadable lock idle for 2 minutes. A writer SHALL re-confirm ownership before each folder it writes.

#### Scenario: Parallel claims
- **WHEN** two agents in one working tree run `tix next` concurrently and one eligible ticket exists
- **THEN** exactly one SHALL claim it and the other SHALL get no ticket

#### Scenario: Live long holder is not broken
- **WHEN** a same-host process with a live pid has held the lock for 11 minutes while refreshing it
- **THEN** another writer SHALL wait and fail with `lock-busy`, never break it

#### Scenario: Lost lock is never written through
- **WHEN** a writer's lock was broken and replaced before its next folder write
- **THEN** it SHALL stop with `lock-busy` before writing that folder

#### Scenario: Folder changed during an editor session
- **WHEN** `tix edit T-1` is waiting on the editor and another command appends an event to `T-1`
- **THEN** the edit SHALL fail with `stale` and write nothing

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

`tix new <type> "<title>"` SHALL create `<KEY>/ticket.md` and `<KEY>/events.jsonl` with one `create` event in `workflow.initial`, accept `--parent`, `--priority`, `--component`, `--module`, `--label` and `--body-file`, and return the key. `--parent` SHALL set the static `parent` and write the `parent`/`child` pair. An unknown type or priority SHALL fail with `unknown-value`, a missing parent with `unknown-key`; an unknown module SHALL warn.

#### Scenario: Create with parent
- **WHEN** `tix new Task "Fix login" --parent T-3` runs and `T-3` exists
- **THEN** the new `ticket.md` SHALL have `parent: T-3`, the initial status and empty `rank`, and `T-3/relations.md` SHALL list the new key under `children`

#### Scenario: Unknown type
- **WHEN** `tix new Saga "X"` runs and `Saga` is not in `config.yaml` `types`
- **THEN** it SHALL fail with `unknown-value` and create no folder

### Requirement: Key allocation

A new key SHALL be `<prefix>-<n>`, `n` one more than the highest number with that prefix across the working tree, the base ref's `tickets/` (`--base`, else `TIX_BASE`, else `origin/HEAD`; absent counts as empty), and every number reserved by any worktree of the same clone. `tix` SHALL NOT fetch to allocate a key.

#### Scenario: Base is ahead
- **WHEN** the working tree's highest key is `T-40` and `origin/develop:tickets/` holds `T-42`
- **THEN** `tix new` SHALL allocate `T-43`

#### Scenario: Two worktrees of one clone
- **WHEN** two worktrees of the same clone run `tix new` concurrently with identical trees
- **THEN** they SHALL allocate different keys

### Requirement: Querying tickets

`tix list` SHALL return the tickets matching every given filter (`--status`, `--type`, `--parent`, `--module`, `--component`, `--assignee`, `--has-comments`, `--theme`) using the format core's condition evaluator, with `comments.md` frontmatter for the comment filters. `tix show KEY` SHALL return static fields, derived state, events, relations, changes, PRs, commits, comments and attachments. Neither SHALL read `index.md`.

#### Scenario: Filter by module
- **WHEN** `tix list --module judo-tatami --status todo --json` runs
- **THEN** `result` SHALL be the tickets whose `referenced_modules` contains `judo-tatami` and whose `status` is `todo`

### Requirement: Workflow enforcement

`tix move KEY <status>` SHALL write a `move` whose `from` is the current status and SHALL apply only transitions in `config.yaml`, else `invalid-transition`. Moving to the current status SHALL succeed without an event. A move into a terminal state SHALL require `--reason "<text>"`, recorded as a comment in the same command. `--resolution` SHALL be one of `config.yaml` `resolutions`, else `unknown-value`.

#### Scenario: Cancel without reason
- **WHEN** `tix move T-1 cancelled` runs without `--reason` and `cancelled` has no outgoing transitions
- **THEN** it SHALL fail with `reason-required` and write nothing

#### Scenario: Cancel with reason
- **WHEN** `tix move T-1 cancelled --reason "duplicate of T-2"` succeeds
- **THEN** `T-1/comments.md` SHALL hold a comment with that text and the last event SHALL be the `move` to `cancelled`

#### Scenario: Idempotent move
- **WHEN** `T-1` is `in-progress` and `tix move T-1 in-progress` runs
- **THEN** it SHALL succeed and append no event

### Requirement: Claim and release

`tix claim KEY` SHALL assign the ticket to the person and move it from `workflow.initial` to the start state (the unique `in-progress`-category state reachable from it). It SHALL be a no-op only for the person's own ticket outside the initial state. `claim` and `release` SHALL fail with `assigned-to-other` on another person's ticket, or one claimed by another worktree, unless `--force`.

#### Scenario: Claim starts work
- **WHEN** `T-1` is `todo` and unassigned and `tix claim T-1` runs
- **THEN** `T-1` SHALL be assigned to the person and in the start state

#### Scenario: Own ticket still initial
- **WHEN** `T-1` is `todo` and already assigned to the person, and `tix claim T-1` runs
- **THEN** `T-1` SHALL move to the start state

#### Scenario: No unique start state
- **WHEN** `config.yaml` has two `in-progress`-category states reachable from `workflow.initial`
- **THEN** `tix claim` SHALL fail with `usage` naming the config

#### Scenario: Release another's ticket
- **WHEN** `T-1` is assigned to another person and `tix release T-1` runs without `--force`
- **THEN** it SHALL fail with `assigned-to-other`

### Requirement: Next ticket

`tix next [--component C] [--module M]` SHALL claim the first ticket in `workflow.initial` that is unassigned or the person's own and not claimed by another worktree of the clone within 24 hours, ordered by `priorities` (empty last), then `rank` (empty last), then key. With no match it SHALL succeed with `result: null`.

#### Scenario: Next orders by priority then rank
- **WHEN** initial-state tickets `T-1` (Low, rank 1000), `T-2` (High, rank 5000) and `T-3` (High, rank 2000) exist
- **THEN** `tix next` SHALL claim `T-3`

#### Scenario: Two worktrees ask for work
- **WHEN** two worktrees of one clone run `tix next` and only `T-3` is eligible
- **THEN** one SHALL claim `T-3` and the other SHALL get `result: null`

### Requirement: Links and relations

`tix link KEY` SHALL take one of `--pr <url>`, `--commit <repo>@<sha> --url <url>`, `--change <name> [--path <dir>] [--archived]` or `--rel <relation> <KEY2>` (not `parent`/`child`, else `usage`). A local relation SHALL be written in both folders; an external `KEY2` SHALL need `--url`. URLs SHALL be `http(s)`. Duplicates SHALL be no-ops; `unlink` SHALL remove both sides.

#### Scenario: Blocking relation both ways
- **WHEN** `tix link T-1 --rel blocks T-2` succeeds
- **THEN** `T-1/relations.md` SHALL list `T-2` under `blocks` and `T-2/relations.md` SHALL list `T-1` under `is_blocked_by`

#### Scenario: Parent only through edit
- **WHEN** `tix link T-1 --rel parent T-2` runs
- **THEN** it SHALL fail with `usage` and write nothing

#### Scenario: Non-http URL
- **WHEN** `tix link T-1 --pr 'javascript:alert(1)'` runs
- **THEN** it SHALL fail with `usage` and write nothing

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

### Requirement: Editing static fields

`tix edit KEY` with field flags (`--title`, `--type`, `--priority`, `--rank`, `--parent`, `--component`, `--module`, `--label`, `--fix-version`, `--add-*`/`--remove-*`, `--body-file`) SHALL change those fields without a prompt and record one `edit` event listing the changed keys, `description` for the body. Without field flags it SHALL open `$EDITOR` only on a TTY without `--json`, else `usage`. Derived keys SHALL NOT change; a no-op SHALL add no event.

#### Scenario: Non-interactive rank change
- **WHEN** `tix edit T-1 --rank 1500 --json` runs with stdin closed
- **THEN** `T-1/ticket.md` SHALL carry `rank: 1500` and the last event SHALL be `edit` with `fields: [rank]`

#### Scenario: Derived key rejected
- **WHEN** `tix edit T-1 --status done` runs
- **THEN** it SHALL fail with `usage` and write nothing

#### Scenario: No TTY without flags
- **WHEN** `tix edit T-1 --json` runs with no field flag
- **THEN** it SHALL fail with `usage` and start no editor

### Requirement: Reparenting

`tix edit KEY --parent <K>` SHALL update the static `parent` and the `parent`/`child` pairs on the child, the old parent and the new parent; `--parent ""` SHALL clear them. A self-parent or a cycle SHALL fail with `usage`.

#### Scenario: Parent cycle rejected
- **WHEN** `T-2` has parent `T-1` and `tix edit T-1 --parent T-2` runs
- **THEN** it SHALL fail with `usage` and write nothing

#### Scenario: Clear the parent
- **WHEN** `tix edit T-2 --parent ""` runs and `T-2` has parent `T-1`
- **THEN** `T-2/ticket.md` SHALL have an empty `parent`, `T-1/relations.md` SHALL no longer list `T-2`, and `tix validate` SHALL pass

### Requirement: Attachments

`tix attach KEY <file>` SHALL upload to `gs://<bucket>/<prefix>/<KEY>/<a-id>-<sanitized name>` (the format core's `sanitizeFileName`) without overwriting, and record `sha256`, size and MIME type. `repo:<path>@<sha>` and `http(s)` URLs SHALL be recorded without upload. `tix attach KEY --rekey` SHALL copy branch-only objects to the ticket's current key and rewrite their rows.

#### Scenario: Upload never overwrites
- **WHEN** the target object already exists in the bucket
- **THEN** `tix attach` SHALL fail with `exists` and record no attachment row

#### Scenario: Repo reference needs no gcloud
- **WHEN** `tix attach T-1 repo:models/a.model@3f2c1d0` runs on a machine without `gcloud`
- **THEN** it SHALL record the reference and succeed

### Requirement: Attachment fetch

`tix fetch KEY <id>` SHALL download to `<cache>/tix/<KEY>/<id>`, where `<cache>` is `XDG_CACHE_HOME` or `~/.cache`, through a partial file, and SHALL fail with `validation-failed` on a `sha256` mismatch.

#### Scenario: Corrupt download
- **WHEN** the fetched bytes do not match the recorded `sha256`
- **THEN** `tix fetch` SHALL delete the partial file and fail with `validation-failed`

### Requirement: Reindex

`tix index` SHALL regenerate `tickets/index.md` from the ticket files, conforming to `ticket/index@1`, byte-deterministic, without timestamps, with one `key | title | status | comments` row per ticket. Running it twice on an unchanged tree SHALL leave the file unchanged.

#### Scenario: Reindex is deterministic
- **WHEN** `tix index` runs twice with no ticket change in between
- **THEN** the second run SHALL report no change and `index.md` SHALL be byte-identical

### Requirement: Merge resolution

`tix resolve` SHALL support merging the default branch into a non-default branch and rebasing onto it, else fail with `conflict`. Under the lock, for every folder changed on either side since the merge base, it SHALL union events, comments and attachment rows by id, re-derive, and merge static fields three-way. It SHALL fail with `conflict` on what is left, write only under `tickets/`, never touch the index, and report every path written.

#### Scenario: Both sides changed a ticket
- **WHEN** the branch added a `move` event and develop added a `note` and an `assign` to `T-1`
- **THEN** after `tix resolve` `T-1/events.jsonl` SHALL hold all events once in `(ts, id)` order, derived files SHALL match, and no conflict marker SHALL remain under `T-1/`

#### Scenario: Same move on both sides
- **WHEN** both sides moved `T-1` from `todo` to `in-progress`
- **THEN** `tix resolve` SHALL keep both events and the result SHALL pass `tix validate`

#### Scenario: Cleanly merged folder is re-derived
- **WHEN** git auto-merged `T-1` without conflict but its derived keys disagree with the merged events
- **THEN** `tix resolve` SHALL re-derive `T-1` and list it among the written paths

#### Scenario: Static field conflict left to a human
- **WHEN** both sides changed the `title` of `T-1` differently
- **THEN** `tix resolve` SHALL fail with `conflict` and `error.details.conflicts` SHALL name `T-1/ticket.md` and `title`

#### Scenario: Unsupported merge direction
- **WHEN** the default branch is checked out and a feature branch that already contains it is being merged in
- **THEN** `tix resolve` SHALL fail with `conflict` naming the supported flow and write nothing

### Requirement: Key collision renumbering

When folder unions hold two different `create` ids during a merge, `tix resolve` SHALL keep every default-branch ticket and renumber the branch tickets in key order from one cursor, reserving each new key, until no collision remains. It SHALL rewrite the old keys in branch-only events and branch-changed `parent` values in scope and report follow-ups it does not perform. During a rebase it SHALL fail with `conflict`.

#### Scenario: Concurrent new tickets
- **WHEN** the branch created `T-43` "A" and develop gained a different `T-43` "B" before merge
- **THEN** after `tix resolve` develop's `T-43` SHALL be unchanged, the branch ticket SHALL be `T-44` in all its files, and branch-only links to it SHALL point to `T-44`

#### Scenario: Two collisions
- **WHEN** the branch created `T-43` and `T-44` and develop gained different `T-43` and `T-44`
- **THEN** the branch tickets SHALL become `T-45` and `T-46`

#### Scenario: Collision during rebase
- **WHEN** the same collision appears while rebasing a branch of three commits
- **THEN** `tix resolve` SHALL fail with `conflict` at the first step that shows it and SHALL change no default-branch ticket

#### Scenario: Follow-ups reported
- **WHEN** the renumbered ticket has a `gs://` attachment and the branch name contains the old key
- **THEN** `followUps` SHALL list `tix attach T-44 --rekey` and the branch name, and neither SHALL be changed

### Requirement: Validation entry point

`tix validate` SHALL run the format core's tree check over the tracked-file list (git cached plus untracked-not-ignored under `tickets/`, or every file but `.lock` and `*.tix-tmp` in `--root` mode), exit 1 with `validation-failed` on any error and 0 on warnings only. It SHALL apply the core's `.schema/` drift rule. `--base <ref>` SHALL check `index.md` against the merge base and report key collisions; `--key` SHALL limit the check.

#### Scenario: New untracked ticket is checked
- **WHEN** `tix new` created `T-5` and it is not yet `git add`-ed
- **THEN** `tix validate` SHALL check `T-5`

#### Scenario: Branch changed index.md
- **WHEN** `tix validate --base origin/develop` runs on a branch that changed `tickets/index.md` since the merge base
- **THEN** it SHALL fail with `validation-failed` and a diagnostic for `index.md`

#### Scenario: Branch merely behind
- **WHEN** develop gained a reindex commit after the branch was cut and the branch did not touch `index.md`
- **THEN** `tix validate --base origin/develop` SHALL report no `index.md` error

#### Scenario: Loosened schema
- **WHEN** a PR edits `tickets/.schema/ticket@1.json` so that it equals no bundled version
- **THEN** `tix validate` SHALL fail with a drift diagnostic

### Requirement: Derived-file repair

`tix validate --fix-derived` SHALL, under the lock, replay journals, delete `.tix-tmp` leftovers, re-derive every ticket whose sources parse, and delete emptied optional files, without losing data. A torn last event line SHALL stay an error unless `--drop-torn-line <KEY>` names that ticket.

#### Scenario: Repair after an interrupted write
- **WHEN** `T-1/events.jsonl` ends with a `move` to `in-review`, `T-1/ticket.md` still says `in-progress` and an untracked `T-1/.ticket.md.tix-tmp` exists, and `tix validate --fix-derived` runs
- **THEN** `T-1/ticket.md` SHALL say `in-review`, the temp file SHALL be gone, and no error SHALL be reported

#### Scenario: Torn line is not silently dropped
- **WHEN** `T-1/events.jsonl` ends with an unterminated, unparseable line and `tix validate --fix-derived` runs without `--drop-torn-line`
- **THEN** the line SHALL stay and an error SHALL be reported for `T-1/events.jsonl`

#### Scenario: Producer input contract
- **WHEN** a producer writes only `events.jsonl`, the static `ticket.md` frontmatter keys with the description, and comment and attachment entries, then runs `tix validate --root <dir> --fix-derived`
- **THEN** every derived key, the `ticket.md` heading, facts and `Parent:` lines, `relations.md` and the `comments.md` / `attachments.md` frontmatter SHALL be written and the tree SHALL validate

### Requirement: Safe subprocess and file handling

`tix` SHALL start `git`, `gcloud` and `$EDITOR` with argument arrays, never through a shell. It SHALL reject keys and ids that do not match their patterns before using them in a path. It SHALL write only under `tickets/`, the attachment cache, `<git-common-dir>/tix/` (or a `--root` journal beside `tickets/`), a private `os.tmpdir()` directory for the editor, and the files `init` is specified to write.

#### Scenario: Path traversal key
- **WHEN** `tix show ../../etc` runs
- **THEN** it SHALL fail with `usage` and read no file outside `tickets/`

#### Scenario: Hostile file name
- **WHEN** `tix attach T-1 'docs/a b;$(id).png'` runs
- **THEN** no shell SHALL be invoked and the object name SHALL end in `-` followed by the format core's `sanitizeFileName` of `a b;$(id).png`

#### Scenario: Hostile attachment name on fetch
- **WHEN** `attachments.md` records the file name `../../.bashrc` for attachment `a-7HM2QX`
- **THEN** `tix fetch` SHALL write only `<cache>/tix/<KEY>/a-7HM2QX`
