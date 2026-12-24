# ticket-cli Specification

## Purpose
Give people, scripts and agents in a shell one `tix` command per ticket operation, with a stable `--json` contract, and without ticket rules of its own.

## Requirements

### Requirement: Commands wrap the ticket API

Every ticket command SHALL call one operation of `@blackbelt-technology/tix-api` (`ticket-operations`, `ticket-repo-setup`, `ticket-api`) and SHALL contain no ticket logic of its own. It SHALL turn arguments and environment variables into the operation's options, print the returned object, and map an error code to an exit code. `tix` SHALL depend on exactly its own version of the API package.

#### Scenario: Command equals operation
- **WHEN** `tix move T-1 in-review --json` runs and the same move is made through the API on an identical copy
- **THEN** both trees SHALL be equal and `result` SHALL equal the returned object

#### Scenario: Private access refused
- **WHEN** a source file of `tix` imports an unexported path of the API package, starts `git` or opens a file below `tickets/`
- **THEN** the repository's checks SHALL fail

#### Scenario: Matching versions
- **WHEN** version X of `tix` is installed
- **THEN** version X of the API package SHALL be installed with it

#### Scenario: Warning on stderr
- **WHEN** an operation returns a warning
- **THEN** the warning SHALL be printed on stderr and the exit code SHALL be 0

### Requirement: Search command

`tix search <query>` SHALL search tickets through the API, with the filter flags of `tix list` and `--limit` (default 10). `tix list` and `tix search` SHALL also accept `--filter <field>:<op>:<value>`, repeatable, for every filter of the API; `in` takes a comma-separated list. It SHALL print one line per ticket with key, status, assignee, title and the matching text, and with `--json` return `{hits, notices, warnings}`. It SHALL work in root mode. Notices and warnings SHALL go to stderr. No match SHALL be a success with an empty list; an empty query SHALL be `usage` naming `tix list`.

#### Scenario: Search with a filter
- **WHEN** `tix search "login timeout" --status todo --json` runs
- **THEN** `result.hits` SHALL hold only `todo` tickets, in the order the API returned

#### Scenario: Any filter of the API
- **WHEN** `tix search login --filter updated:gte:2026-11-01` runs
- **THEN** only tickets updated on or after that date SHALL be returned

#### Scenario: No match
- **WHEN** `tix search zebra` runs and no ticket contains the word
- **THEN** it SHALL exit 0 and say that no ticket was found

#### Scenario: Empty query
- **WHEN** `tix search ""` runs
- **THEN** it SHALL fail with `usage` naming `tix list`

### Requirement: Search text cleaned for output

Without `--json`, `tix search` SHALL remove ANSI escape sequences from every ticket text field it prints, then replace each run of whitespace and Unicode Cc, Cf, Zl and Zp characters with one space and trim the ends. After that, a title longer than 200 characters SHALL be cut to 200 and the matching text longer than 300 to 300, counted in code points and including a final `…`. This SHALL apply whether or not stdout is a terminal. With `--json` the hits SHALL be the API's, unchanged.

#### Scenario: Match with a line break
- **WHEN** the matching text of one hit holds a line break and `tix search` runs without `--json`
- **THEN** stdout SHALL hold exactly one line for that ticket

#### Scenario: Escape sequence in a comment
- **WHEN** the matching text holds an ANSI escape sequence that writes to the clipboard
- **THEN** the text output SHALL NOT hold any part of the sequence, and the words around it SHALL remain

#### Scenario: JSON keeps the text
- **WHEN** the same search runs with `--json`
- **THEN** the parsed `result.hits` SHALL equal the hits the API returned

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

In `--root` / `TIX_ROOT` mode `init`, `resolve`, `fetch` and `--base` on any command SHALL fail with `usage` naming `--root`, or `TIX_ROOT` when root mode came from the variable. An inherited `TIX_BASE` SHALL be ignored with a stderr warning, never `usage` ("Key allocation" applies its `usage` rule outside root mode only). `validate --fix` SHALL work in root mode.

#### Scenario: Excluded command in root mode
- **WHEN** `tix fetch T-1 a-7HM2QX --root /tmp/out` runs
- **THEN** it SHALL fail with `usage` (exit 2) naming `--root` and write nothing

#### Scenario: Root mode from the variable
- **WHEN** `TIX_ROOT=/tmp/out tix resolve` runs
- **THEN** it SHALL fail with `usage` naming `TIX_ROOT`

#### Scenario: Fix in root mode
- **WHEN** priority `P1` carries `formerly: [High]`, `/tmp/out/tickets/T-1/ticket.md` says `priority: High`, and `tix validate --fix --root /tmp/out` runs
- **THEN** it SHALL exit 0, `T-1/ticket.md` SHALL say `priority: P1`, and no `git` process SHALL be started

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
- **THEN** `error.code` SHALL be one of `not-a-ticket-repo`, `usage`, `unknown-key`, `unknown-value`, `move-backward`, `create-done`, `assigned-to-other`, `no-identity`, `lock-busy`, `stale`, `conflict`, `validation-failed`, `external-tool`, `io`, `not-found`, `exists`

### Requirement: Outdated tix warning

When the running version is older than the last known npm `latest` version of the package, every command except `--version` SHALL print one stderr warning naming both versions and the update command. It SHALL NOT change stdout, the exit code or any file under `tickets/`. The known version SHALL come from a per-user cache, refreshed in the background when missing or older than 24 h, without delaying the command.

#### Scenario: Newer version published
- **WHEN** the cache holds `latest` `1.5.0` and `tix note T-1 "x" --json` from version `1.4.0` runs
- **THEN** the note SHALL be written with exit 0, stdout SHALL hold only the JSON document, and stderr SHALL hold one line naming `1.4.0`, `1.5.0` and the update command

#### Scenario: Running version is current or newer
- **WHEN** the running version equals `latest` or is higher
- **THEN** no warning SHALL be printed

#### Scenario: Registry unreachable
- **WHEN** no cache exists and the npm registry does not answer
- **THEN** the command SHALL finish without waiting for it, with its normal result and no warning or error about the check

#### Scenario: Check skipped
- **WHEN** the cache holds a newer `latest` and `tix` runs with `--root`, with `CI` set or with `TIX_NO_UPDATE_CHECK=1`
- **THEN** no warning SHALL be printed and no registry request SHALL be made

### Requirement: Result shapes

The package SHALL ship under `cli-schemas/` (export `./cli-schemas/*`) a JSON Schema per command `result` and error `details`. In envelope version 1 schemas SHALL only gain optional properties. `validation-failed` details SHALL carry `diagnostics`; `conflict` details a `cause`: `merge` (every `resolve` conflict, with `paths`, `conflicts`, `warnings`, `followUps`), `journal` or `lfs-url`. A core-check `conflicts` entry SHALL carry `rule` and `key`, and `eventId` only when it concerns one event.

#### Scenario: Result matches its published schema
- **WHEN** any command runs with `--json`
- **THEN** its `result` or `error.details` SHALL validate against the matching schema resolved from `@blackbelt-technology/tix/cli-schemas/`

#### Scenario: Failed validation keeps its diagnostics
- **WHEN** `tix validate --json` finds an error
- **THEN** `error.details.diagnostics` SHALL list every diagnostic

#### Scenario: Show for a PR body
- **WHEN** `tix show T-1 --json` runs
- **THEN** `result.title` SHALL be the title and `result.description` the description text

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

### Requirement: Edit from the command line

`tix edit KEY` with field flags (`--title`, `--type`, `--priority`, `--rank`, `--component`, `--module`, `--label`, `--fix-version`, `--add-*`/`--remove-*`, `--body-file`, `--set`, `--unset`) SHALL change those fields without a prompt ("Changing static fields"). Without these or `--parent` it SHALL open `$EDITOR` only on a TTY without `--json` (on Windows only when `EDITOR` is set), else `usage`. It SHALL pass the revision it read, so a ticket changed while the editor was open fails with `stale`.

#### Scenario: Non-interactive rank change
- **WHEN** `tix edit T-1 --rank 1500 --json` runs with stdin closed
- **THEN** it SHALL exit 0 and start no editor

#### Scenario: No TTY without flags
- **WHEN** `tix edit T-1 --json` runs with no field flag
- **THEN** it SHALL fail with `usage` and start no editor

#### Scenario: Changed while editing
- **WHEN** another writer moves `T-1` while the editor is open
- **THEN** saving SHALL fail with `stale` and write nothing

### Requirement: Performance budgets

`tix show` SHALL finish in under 1 s at p95 of 20 runs on its largest-ticket fixture regardless of tree size, `tix list` in under 3 s at p95 (the slowest of 10 runs), and a full-tree `tix validate` and a full-tree `tix validate --fix` each in under 60 s in one run, all on a synthetic 6,324-ticket tree following the JNG distribution (design D17).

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
#### Scenario: Fix over the full tree
- **WHEN** state `done` is renamed `closed` (`formerly: [done]`) in `config.yaml` and `tix validate --fix --root <tree>` runs once on the 6,324-ticket tree
- **THEN** it SHALL finish in under 60 s and `tix validate` SHALL then report no error

#### Scenario: JNG-shaped tickets
- **WHEN** `tix show --json --root <fixture>` runs 20 times each on a ticket shaped like JNG-3541 (32 KB description) and one shaped like JNG-3491 (221 children, 227 events)
- **THEN** each p95 wall time SHALL be under 1 s

#### Scenario: Validate in git mode
- **WHEN** `tix validate --base origin/develop` runs once in a synthetic repository holding the 6,324-ticket tree with a two-commit history
- **THEN** it SHALL finish in under 60 s

### Requirement: Budget measurement

The budgets SHALL be measured in the existing nightly budget job (`*.budget.test.ts` files, not `npm test`) over fixtures generated from a fixed seed, in `--root` mode except git-mode `validate --base`, with 2 discarded warm-up runs for `show` and `list` only.

#### Scenario: Budget tests stay out of npm test
- **WHEN** `npm test` runs
- **THEN** no `packages/tix` `*.budget.test.ts` file SHALL execute

### Requirement: Supported platforms

Every `tix` command SHALL work on Linux, macOS and Windows. A qa smoke per OS SHALL pack the package, install it globally on a clean VM and run `tix --version`, `init`, `new`, `move`, `validate`, and `attach` plus `fetch` against a local LFS remote.

#### Scenario: Linux and macOS install smoke
- **WHEN** the packed package is installed globally on a clean Linux or macOS VM and the smoke commands run in a fresh git repository
- **THEN** every command SHALL exit 0 and the final `tix validate` SHALL report no error

#### Scenario: Windows install smoke
- **WHEN** the same smoke runs on a clean Windows VM with `core.autocrlf=true`
- **THEN** every command SHALL exit 0, `tickets/` files SHALL keep LF line endings, and the final `tix validate` SHALL report no error
