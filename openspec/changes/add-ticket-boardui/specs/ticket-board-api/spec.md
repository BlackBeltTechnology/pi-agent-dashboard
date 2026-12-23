## ADDED Requirements

### Requirement: Ticket folders are detected cheaply
The plugin SHALL declare the one-segment `projectTypes` marker `tickets` (type `tix-tickets`). `GET /api/plugins/ticket-boardui/summary?cwd=` SHALL return `isTicketRepo` (true only when `tickets/` is a real directory and `tickets/config.yaml` a regular file, checked with `lstat`) and, once the folder's index was built since server start, `openCount` (tickets not in a `done`-category state; after idle eviction the last computed count). The summary SHALL NOT build an index.

#### Scenario: Count survives idle eviction
- **WHEN** a folder's index was built and then dropped after 10 minutes unused
- **THEN** `/summary` SHALL still return the last computed `openCount`

#### Scenario: Unrelated tickets directory
- **WHEN** an admitted folder has a `tickets/` directory without `config.yaml`
- **THEN** `/summary` SHALL return `isTicketRepo: false` and `/board` SHALL answer 404 `not_a_ticket_repo`

#### Scenario: Large tree still detected
- **WHEN** an admitted folder's `tickets/` holds 6,322 ticket folders
- **THEN** the folder SHALL match project type `tix-tickets` and `/summary` SHALL return `isTicketRepo: true`

#### Scenario: Folder not admitted
- **WHEN** the `cwd` parameter names a folder the host does not admit
- **THEN** the response SHALL be 403 (or 503 while admission is unavailable) and no file SHALL be read

### Requirement: The server never changes tickets
The plugin server SHALL register only `GET` routes. It SHALL NOT write, rename or delete any file under the folder, SHALL NOT take `tickets/.lock`, SHALL call no ticket API operation other than the read operations `board`, `show` and `preview`, opened in tree mode without an identity, SHALL run no `tix` command, and SHALL run git only read-only with `--no-optional-locks`.

#### Scenario: Write method refused
- **WHEN** a client sends `POST`, `PUT`, `PATCH` or `DELETE` to any `/api/plugins/ticket-boardui/` path
- **THEN** the response SHALL be 404 or 405 and the folder's working tree SHALL be unchanged

#### Scenario: Only read operations
- **WHEN** the full server test suite runs with the ticket API and the subprocess helper spied
- **THEN** the only operations called SHALL be `board`, `show` and `preview`, every opening SHALL use tree mode without an identity, and every process started SHALL be `git` with `--no-optional-locks`

#### Scenario: Git index untouched
- **WHEN** `/header` runs in a repository with a stale index stat cache
- **THEN** `.git/index` SHALL keep its modification time

### Requirement: Every ticket is read through the ticket API
Everything the plugin shows from ticket files, `config.yaml` and the repo schemas SHALL come from `@blackbelt-technology/tix-api/api`. The plugin SHALL NOT open a file under `tickets/` itself. It MAY read metadata only (`lstat`, real path) to detect a ticket folder and to find changed files, and MAY watch the directory.

#### Scenario: Cards come from the API
- **WHEN** the ticket API is replaced by a fake whose `board` returns one ticket `T-9` for a folder that has no `tickets/T-9/`
- **THEN** `/board` SHALL return the card of `T-9`

#### Scenario: Plugin opens no ticket file
- **WHEN** the full server test suite runs with the fake ticket API and the plugin's file access recorded
- **THEN** no file under `tickets/` SHALL be opened

### Requirement: Board list from frontmatter
`GET /api/plugins/ticket-boardui/board?cwd=` SHALL return the workflow (see "Board returns the state order") and cards built from the API's `board` operation, which reads the frontmatter of `ticket.md`, `relations.md` and `comments.md`. It SHALL also return the configured `priorities` in configured order (highest first). The list SHALL NOT fold `events.jsonl`.

#### Scenario: Events are not read
- **WHEN** the board list is built
- **THEN** no `events.jsonl` SHALL be opened

#### Scenario: Priorities returned
- **WHEN** `config.yaml` lists `priorities: [blocker, critical, major, moderate, minor, trivial]`
- **THEN** `/board` SHALL return `priorities` in that order

### Requirement: Tones are a repo opt-in
`/board` SHALL return `workflow.tones` (state → `success | info | warning | error | neutral`) only when the repo's `tickets/.schema/config.json` declares it and `config.yaml` validates against that schema; the template schema does not declare it. Only entries naming an active state with one of the five tones SHALL be returned. An undeclared `workflow.tones` key SHALL be a `configError` ("Config errors").

#### Scenario: Tones declared by the repo schema
- **WHEN** `tickets/.schema/config.json` declares `workflow.tones` and `config.yaml` sets `workflow.tones: {in-review: warning, gone: error}` with `gone` not an active state
- **THEN** `/board` SHALL return `workflow.tones` as `{in-review: "warning"}`

#### Scenario: Tones not declared
- **WHEN** the repo schema is the template (no `workflow.tones`) and `config.yaml` has no `workflow.tones`
- **THEN** `/board` SHALL return no `workflow.tones` and the client SHALL use category tones

#### Scenario: Undeclared tones key
- **WHEN** the repo schema is the template and `config.yaml` sets `workflow.tones: {in-review: warning}`
- **THEN** `/board` SHALL return `configError` and no cards

### Requirement: Board returns the state order
The `/board` workflow SHALL carry the active states (no `retired: true`, format "Retirement flag") by current name in configured order, their categories, `initial`, `start`, `ready`, `labels` when configured, `tones` per "Tones are a repo opt-in", and a `stateRank` map (active state → rank, from the API's board config), so the client marks backward moves without its own ordering rule. It SHALL carry no transition graph.

#### Scenario: State order returned
- **WHEN** `config.yaml` has the template workflow (`backlog, todo, in-progress, in-review, done, not-planned, duplicate`; `start: in-progress`; `ready: todo`)
- **THEN** `/board` SHALL return `start: "in-progress"`, `ready: "todo"` and `stateRank` `{backlog: 0, todo: 1, in-progress: 2, in-review: 3, done: 4, not-planned: 4, duplicate: 4}`, and no `transitions` field

#### Scenario: Retired state left out
- **WHEN** the template workflow lists a further state `blocked` with `retired: true` and category `todo`
- **THEN** `/board` `workflow.states` and `stateRank` SHALL NOT contain `blocked`, and the other ranks SHALL be those of the format core's `stateRank`

### Requirement: Cards show what tix list shows
Cards SHALL carry `status`, `type` and `priority` as `tix list` returns them, that is as written in `ticket.md`; a `formerly` name SHALL NOT be a diagnostic. Where the plugin compares such a value with the config (column, filters, done window, state rank, tone), it SHALL first map a `formerly` name to the entry's current name. A ticket whose `status` is a retired state SHALL yield no card and SHALL be in `diagnostics` with a message naming the state and `tix validate` (format "Retired values are not folded"). A retired `type` or `priority` SHALL stay on the card; `priorities` SHALL list active entries only. `/board` SHALL return `formerNames`: `{status, type, priority}`, each a map of every `formerly` name of an active `config.yaml` entry to that entry's current name (empty map when none), so the client maps former filter values.

#### Scenario: Former status in the current column
- **WHEN** state `review` carries `formerly: [in-review]` and `T-1/ticket.md` still says `status: in-review`
- **THEN** the card for `T-1` SHALL carry `status: "in-review"` as `tix list` does, the board SHALL show it in the `review` column, and `diagnostics` SHALL NOT list `T-1`

#### Scenario: Former names returned
- **WHEN** state `review` carries `formerly: [in-review]`, priority `minor` carries `formerly: [low]` and no type has `formerly`
- **THEN** `/board` `formerNames` SHALL be `{status: {in-review: "review"}, type: {}, priority: {low: "minor"}}`

#### Scenario: Ticket in a retired state
- **WHEN** state `blocked` is `retired: true` and `T-2/ticket.md` says `status: blocked`
- **THEN** `/board` SHALL hold no card for `T-2`, and `diagnostics` SHALL list `T-2` with a message naming `blocked` and `tix validate`

### Requirement: Card fields
A card SHALL carry key, title, status, type, priority, assignee, `rank`, `created`, `resolved`, components, labels, `referenced_modules`, parent key, relation count and comment count. Role fields (type, priority, `rank`, components, labels, `referenced_modules`) SHALL be those of the API's record, which follows the repo's `key_roles` (format "Key roles"), never from hard-coded names.

#### Scenario: Card fields
- **WHEN** `T-1/ticket.md` has `status: in-progress` and `rank: 2000`, and `T-1/comments.md` records 3 comments
- **THEN** the card for `T-1` SHALL carry `status: "in-progress"`, `rank: 2000` and `commentCount: 3`

#### Scenario: Card reads a renamed role key
- **WHEN** the repo renamed `priority` to `severity` with `key_roles: {priority: severity}` and `T-1/ticket.md` carries `severity: P1`
- **THEN** the card for `T-1` SHALL carry `priority: "P1"`

### Requirement: Board payload is bounded

By default `/board` SHALL return tickets not in a `done`-category state plus tickets in the first `done`-category state whose `resolved` UTC date is on or after today's UTC date minus 14 days. A done ticket with an empty `resolved` SHALL count as older. `closed=1` SHALL add the rest.

#### Scenario: Old closed tickets left out
- **WHEN** a ticket in `done` was resolved 30 days ago
- **THEN** it SHALL be absent from `/board` and present in `/board?closed=1`

#### Scenario: Window boundary
- **WHEN** today is 2026-12-17 (UTC) and done tickets were resolved on 2026-12-03 and 2026-12-02
- **THEN** `/board` SHALL contain the 2026-12-03 ticket and not the 2026-12-02 ticket

#### Scenario: Done without a resolved date
- **WHEN** a ticket in `done` has an empty `resolved`
- **THEN** it SHALL be absent from `/board` and present in `/board?closed=1`

### Requirement: Partial refetch by key

`/board?keys=K1,K2,…` SHALL return only the current cards for those keys, regardless of the done window and `closed`, and SHALL list requested keys that no longer exist in `removedKeys`. A requested key that exists but yields no card SHALL be listed in that response's `diagnostics`.

#### Scenario: Partial refetch
- **WHEN** `/board?keys=T-1` is requested
- **THEN** the response SHALL hold exactly the card for `T-1`

#### Scenario: Deleted ticket in a refetch
- **WHEN** the folder `tickets/T-2/` was deleted and `/board?keys=T-2` is requested
- **THEN** the response SHALL hold no card and `removedKeys` SHALL be `["T-2"]`

### Requirement: Broken input is reported, not fatal

A ticket that yields no card (unreadable file; frontmatter failing to parse; a skipped symlink or out-of-tree path; a `status` naming no state or a retired state) SHALL appear in `diagnostics` with its key and a plain-text message, never file content. A ticket that parses but fails its repo schema SHALL keep its card, as in `tix list`. Warnings that still yield a card, and `tickets/` entries not named as ticket keys (`.schema/`, `config.yaml`), SHALL NOT be listed. At most 200 diagnostics SHALL be returned, with the full count in `diagnosticsTotal`.

#### Scenario: Unreadable ticket file
- **WHEN** `T-4/ticket.md` exists but reading it fails with `EACCES`
- **THEN** `/board` SHALL hold no card for `T-4`, `diagnostics` SHALL list `T-4`, and all other tickets SHALL be present

#### Scenario: Status outside the workflow
- **WHEN** `T-1` has `status: triage` and `config.yaml` has no state `triage`
- **THEN** `/board` SHALL hold no card for `T-1` and `diagnostics` SHALL list `T-1`

#### Scenario: Diagnostics are capped
- **WHEN** 500 tickets have malformed frontmatter
- **THEN** `diagnostics` SHALL hold 200 entries and `diagnosticsTotal` SHALL be 500

#### Scenario: Broken ticket does not break the board
- **WHEN** one ticket's `ticket.md` frontmatter is malformed
- **THEN** the response SHALL be 200, that key SHALL be in `diagnostics`, and all other tickets SHALL be present

### Requirement: Config errors

`/board` SHALL rely on the API for reading and checking `tickets/config.yaml` and its repo schema. When `board` rejects with `validation-failed` because of them (an unparseable or invalid config, or a missing, non-JSON, meta-schema-failing or non-compiling repo config schema), `/board` SHALL answer 200 with `configError` naming the file, its first error and `tix validate`, and no cards.

#### Scenario: Config failing its schema
- **WHEN** `tickets/config.yaml` parses but carries a top-level key `foo` that `tickets/.schema/config.json` does not allow
- **THEN** `/board` SHALL answer 200 with `configError` naming `tickets/config.yaml` and `foo`, and an empty card list

#### Scenario: Broken config
- **WHEN** `tickets/config.yaml` is not valid YAML
- **THEN** `/board` SHALL answer 200 with `configError` set and an empty card list

#### Scenario: Repo config schema unusable
- **WHEN** `tickets/.schema/config.json` is missing or sets `additionalProperties: true` at the root
- **THEN** `/board` SHALL answer 200 with `configError` naming `tickets/.schema/config.json` and `tix validate`, and an empty card list

#### Scenario: Pattern in the repo config schema
- **WHEN** `tickets/.schema/config.json` constrains `workflow.labels` values with `pattern: "^([a-z]+-?)*$"`
- **THEN** `/board` SHALL answer 200 with `configError` naming `tickets/.schema/config.json` and `tix validate`, and an empty card list, because repo schemas carry no regex and the bundled meta-schema rejects one

### Requirement: No symlinks are followed
The plugin SHALL check with `lstat` that `tickets/` is a real directory and SHALL NOT follow a symlink when it looks for changed files. A ticket folder or file that is a symlink is refused by the API and SHALL be reported as a diagnostic.

#### Scenario: Symlinked ticket file
- **WHEN** `tickets/T-1/ticket.md` is a symlink to a file outside the repository
- **THEN** the target SHALL NOT be read and `T-1` SHALL be listed in `diagnostics`

#### Scenario: Skipped key has no detail
- **WHEN** `T-1` was skipped as a symlink and `/ticket?key=T-1` is requested
- **THEN** the response SHALL be 404 `unreadable_ticket` and `show` SHALL NOT be called

### Requirement: Ticket detail through the ticket API

`GET /api/plugins/ticket-boardui/ticket?cwd=&key=` SHALL validate `key` against `^[A-Z][A-Z0-9]*-[1-9][0-9]{0,14}$` (the format core's local-key pattern, common-format "Ticket keys"), build the folder's index when none exists, call `show` of `@blackbelt-technology/tix-api/api` for that key, opened in tree mode with the folder as explicit root, and return the result unchanged together with the card fields.

#### Scenario: Invalid key
- **WHEN** `key=../../etc` is requested
- **THEN** the response SHALL be 400 `invalid_key` and the ticket API SHALL NOT be called

#### Scenario: Result passed on unchanged
- **WHEN** `/ticket?key=T-1` is requested and `show` is called directly for `T-1` in tree mode on the same unchanged tree
- **THEN** the detail in the response SHALL equal that result

### Requirement: Ticket detail errors

`/ticket` SHALL answer 404 with `not_a_ticket_repo` (`isTicketRepo` false, or the API's `not-a-ticket-repo`), `unknown-key` (no folder, or reported by the API), or `unreadable_ticket` (key in `diagnostics`, with its message). Any other failure of the call SHALL answer 200 with the card fields and `detailError: "detail_failed"`, carrying the `TicketError` code as `detailCode` when there is one.

#### Scenario: Other ticket error
- **WHEN** `show` for `T-1` fails with the code `validation-failed`
- **THEN** the response SHALL be 200 with the card fields, `detailError: "detail_failed"` and `detailCode: "validation-failed"`

#### Scenario: Unexpected failure
- **WHEN** `show` throws an error that is not a `TicketError`
- **THEN** the response SHALL be 200 with the card fields and `detailError: "detail_failed"` without `detailCode`

#### Scenario: Unknown key
- **WHEN** `show` for `T-999` fails with `unknown-key`
- **THEN** the response SHALL be 404 carrying `code: "unknown-key"`

### Requirement: No `tix` is needed

The plugin SHALL work without an installed or bundled `tix` command and SHALL never look one up or run one, also not from the opened folder. The plugin manifest SHALL NOT declare `requires.binaries`.

#### Scenario: No tix on PATH
- **WHEN** no `tix` is on the server host's `PATH`
- **THEN** `/ticket` SHALL still return the ticket's details, and the plugin status SHALL report no missing requirement

#### Scenario: Committed shim ignored
- **WHEN** the opened folder contains an executable `tix` or `tix.cmd` at its root
- **THEN** it SHALL NOT be executed

### Requirement: Detail calls run in their own worker

`show` SHALL run in a worker thread that does no index work, so that a slow or ended detail call affects neither the dashboard server nor the board's index and live updates.

#### Scenario: Server stays responsive
- **WHEN** a `show` call blocks its thread for 5 s
- **THEN** an unrelated dashboard request made during those 5 s SHALL be answered within 100 ms

#### Scenario: Live updates go on
- **WHEN** a ticket changes in a watched folder while a `show` call blocks its thread
- **THEN** its `ticket_board_changed` message SHALL still be broadcast within 1 s

### Requirement: Detail calls are bounded
One detail call SHALL run at a time and at most 16 further requests SHALL wait; a request beyond that, or one still waiting after 10 s, SHALL answer 503 `busy`. A call running for 10 s SHALL be ended by terminating the worker, and the next waiting request SHALL run in a new one. A result over 16 MiB as JSON SHALL be dropped in the worker. A request closed by the client SHALL drop its waiting call or cancel its running one.

#### Scenario: Timeout restarts the worker
- **WHEN** `show` for `T-1` does not finish within 10 s and a request for `T-2` has been waiting for 5 s
- **THEN** the `T-1` response SHALL carry `detailError: "detail_timeout"`, the worker SHALL be terminated, and `T-2` SHALL be answered from a new worker

#### Scenario: Index survives a detail timeout
- **WHEN** a detail call is ended by the time limit while another folder's index build runs
- **THEN** that build SHALL finish, and `/board` of an already indexed folder SHALL answer from its existing index

### Requirement: Detail degrades instead of failing
When a detail call reaches the time limit, its result is over the size limit, or its worker fails, the detail response SHALL be 200 with the card fields and `detailError` set to `detail_timeout`, `detail_too_large` or `detail_failed` (other errors: see "Ticket detail errors"). After a worker failure the next request SHALL use a new worker.

#### Scenario: Worker fails during a call
- **WHEN** the detail worker exits while it handles `T-1`
- **THEN** the `T-1` response SHALL carry `detailError: "detail_failed"` and the card fields, and the next `/ticket` request SHALL be answered from a new worker

### Requirement: Too-large detail is partial
With `detail_too_large` the response SHALL also carry the result of the API's `preview` for that key: `show` with the description, relations and comments, and a `partial` object reporting the description's shown and total characters when cut, the comments shown and total, and the omitted sections (`history`, `changes`, `prs`, `commits`, `attachments`). When `preview` fails, `show` and `partial` SHALL be absent.

#### Scenario: Too-large ticket still shows its description
- **WHEN** the `show` result for `T-1` exceeds the size limit and `T-1/ticket.md` holds a 29,116-character description and `comments.md` 25 comments
- **THEN** the response SHALL carry `detailError: "detail_too_large"`, a description of at most 16,000 characters, the latest 20 comments, and `partial` with `description.total: 29116`, `comments: {shown: 20, total: 25}` and the five omitted sections

### Requirement: Partial detail is capped
`preview` applies these limits (`ticket-api` "Ticket preview limits"), and the plugin SHALL pass its result on unchanged. A partial description SHALL be cut at the last line break before 16,000 characters (at 16,000 when it has none), closing an open code fence. Only the latest 20 comments SHALL be included, each cut at the last line break before 4,000 characters (at 4,000 when none) and marked `shortened`.

#### Scenario: Caps and an open code fence
- **WHEN** the partial description would end inside a ``` block and `comments.md` holds a 9,000-character comment among 25
- **THEN** the description SHALL end with a closing fence, the latest 20 comments SHALL be included, and the long one SHALL be cut before 4,000 characters with `shortened: true`

### Requirement: Live updates

The server SHALL watch `<cwd>/tickets/` recursively for every folder with an index that holds a watch slot (see "Watch count is capped"), re-read only the tickets whose files changed (`board` with `keys`) after a trailing 250 ms debounce (restarted by each event, flushed at the latest 750 ms after the window's first event), ignore `.lock` and temp files, and broadcast one `{type: "ticket_board_changed", cwd, keys}` message per debounce window carrying no ticket content.

#### Scenario: CLI change reaches the board
- **WHEN** `tix move T-1 in-review` runs in a watched folder
- **THEN** within 1 s one `ticket_board_changed` message with `keys` containing `T-1` SHALL be broadcast and `/board?keys=T-1` SHALL show `T-1` in `in-review`

#### Scenario: Continuous writes
- **WHEN** ticket files change every 100 ms for 3 s
- **THEN** the first `ticket_board_changed` message SHALL be broadcast within 1 s of the first change

### Requirement: Full rebuild on broad changes

A change to `config.yaml` or any other file not inside a ticket folder (except `.lock` and `*.tix-tmp`), a watcher event without a filename, or more than 200 changed keys in one debounce window, SHALL rebuild the index and broadcast `keys: "*"`.

#### Scenario: Pull of many tickets
- **WHEN** a `git pull` changes 50 ticket folders with all writes landing within 250 ms of each other and within 750 ms overall
- **THEN** exactly one `ticket_board_changed` message SHALL be broadcast, carrying all 50 keys

#### Scenario: Change outside a ticket folder
- **WHEN** a file directly under `tickets/` other than `.lock` and `*.tix-tmp` changes, or the watcher reports an event without a filename
- **THEN** the index SHALL be rebuilt and `ticket_board_changed` with `keys: "*"` SHALL be broadcast

#### Scenario: Workflow change
- **WHEN** `tickets/config.yaml` changes its states
- **THEN** the index SHALL be rebuilt and `ticket_board_changed` with `keys: "*"` SHALL be broadcast

### Requirement: Watch count is capped
At most 3 folders SHALL be watched at once; a further in-use folder SHALL use the 60 s re-scan and report `liveUpdates: false`. When a watch slot frees, the next in-use folder without a watch that makes a request SHALL take it and report `liveUpdates: true`.

#### Scenario: Fourth folder
- **WHEN** boards of 4 ticket folders are in use
- **THEN** only 3 SHALL hold a watch and the fourth SHALL report `liveUpdates: false`

#### Scenario: Freed slot is taken
- **WHEN** one of the 3 watched folders is evicted and the fourth folder's board then requests `/header`
- **THEN** the fourth folder SHALL hold a watch and that response SHALL report `liveUpdates: true`

### Requirement: Backstop, degraded mode and lifecycle
While a folder's index is in use (a `/board`, `/ticket` or `/header` request within 10 minutes), the server SHALL re-scan it every 5 minutes, or every 60 s with `/header` reporting `liveUpdates: false` when the watch failed to attach or errored. An index unused for 10 minutes SHALL be dropped and its watcher closed; every watcher SHALL close on server shutdown.

#### Scenario: Watch unavailable
- **WHEN** attaching the watch fails
- **THEN** `/header` SHALL report `liveUpdates: false` and a ticket change SHALL appear on the board within 60 s

#### Scenario: Open board keeps its index
- **WHEN** a board stays open for 30 minutes without user interaction
- **THEN** its index SHALL stay built and live updates SHALL keep arriving

#### Scenario: Idle eviction
- **WHEN** no request for a folder arrives for 10 minutes
- **THEN** its index SHALL be dropped and its watcher closed

### Requirement: Index work stays off the request path

Index builds and re-scans SHALL call the API in a worker thread, and at most one build or re-scan SHALL run server-wide at a time. The debounced re-parse of changed keys SHALL NOT wait for that queue.

#### Scenario: Change during another folder's build
- **WHEN** a single ticket changes in a watched folder while another folder's first index build runs
- **THEN** its `ticket_board_changed` message SHALL still be broadcast within 1 s

#### Scenario: Build does not block
- **WHEN** the first index build of a 6,322-ticket tree runs
- **THEN** an unrelated dashboard request SHALL be answered within 100 ms

### Requirement: Index failures and stale results

When the worker crashes or throws during a build, `/board` SHALL answer 503 `index_unavailable` and the next request SHALL start a new build; a failed re-scan SHALL keep the existing index. Each parse SHALL record the ticket's change sequence number (incremented per watcher event for that key) at its start, and a result with a lower sequence number than the stored card SHALL be discarded.

#### Scenario: Worker crash during a build
- **WHEN** the worker thread exits with an error during a folder's first build
- **THEN** `/board` SHALL answer 503 `index_unavailable`, and the next `/board` request SHALL start a new build and answer 200 once it succeeds

#### Scenario: Stale re-scan result
- **WHEN** a re-scan read `T-1` before a later change to `T-1` was re-parsed and stored
- **THEN** the re-scan's older `T-1` card SHALL NOT replace the stored card

### Requirement: Background work stays admitted
The watch, re-parses, re-scans and broadcasts for a folder SHALL re-check that the folder is admitted before touching it; a refused folder SHALL have its index dropped and its watcher closed. Indexes SHALL be keyed by the folder's canonical real path.

#### Scenario: Folder admission revoked
- **WHEN** a folder with an index stops being admitted
- **THEN** its next re-parse or re-scan SHALL read no file, its index SHALL be dropped and its watcher closed

#### Scenario: Two spellings of one folder
- **WHEN** `/board` is requested for `/a/repo` and for `/a/repo/` (or a symlinked path to it)
- **THEN** one index and at most one watch slot SHALL be used

### Requirement: Read routes are observe-tier
The four routes SHALL be declared with tier `observe` in the plugin manifest (`pi-dashboard-plugin.routeTiers` in the plugin's `package.json`), registered at load through `registerPluginRouteTiers`. `packages/shared/src/route-tiers.ts` SHALL gain no `/api/plugins/ticket-boardui` literal (main spec `plugin-declared-route-tiers` "Core route-tiers table names zero plugins").

#### Scenario: Read-only viewer
- **WHEN** a client holding only the `observe` tier requests `/board` for an admitted ticket folder
- **THEN** the response SHALL be 200

### Requirement: Git header state

`GET /api/plugins/ticket-boardui/header?cwd=` SHALL answer 404 `not_a_ticket_repo` when `isTicketRepo` would be false, and otherwise SHALL return the current branch (short commit id if detached), the keys of tickets with uncommitted changes under `tickets/` (including new untracked ticket folders), `liveUpdates` once the folder's index exists, and, when `origin/HEAD` resolves, whether it has commits touching `tickets/` that `HEAD` lacks, from local refs only; the plugin SHALL NOT fetch.

#### Scenario: New ticket not yet committed
- **WHEN** `tix new` created the untracked folder `tickets/T-9/`
- **THEN** the header response SHALL list `T-9` under uncommitted keys

#### Scenario: Uncommitted ticket change
- **WHEN** `T-1/ticket.md` is modified and not committed
- **THEN** the header response SHALL list `T-1` under uncommitted keys

#### Scenario: No remote default branch
- **WHEN** `origin/HEAD` is unset
- **THEN** the header response SHALL omit the newer-changes flag and still return 200

### Requirement: Git header without git

When git is missing, fails or times out, `/header` SHALL answer 200 with the branch, uncommitted keys and newer-changes flag omitted, as for a folder outside git.

#### Scenario: Git times out
- **WHEN** a git call of `/header` exceeds the git timeout
- **THEN** the header response SHALL be 200 with the branch, the uncommitted keys and the newer-changes flag omitted

#### Scenario: Ticket tree outside git
- **WHEN** the folder is not inside a git repository
- **THEN** the header response SHALL omit the branch, the uncommitted keys and the newer-changes flag and still return 200

### Requirement: Performance budget
For a tree of 6,322 tickets the warm default board list SHALL respond in under 300 ms with a payload under 1 MiB for 1,000 open tickets, the `closed=1` payload SHALL stay under 5 MiB, the first index build SHALL finish in under 3 s, and a single-ticket change SHALL be reflected within 1 s while the watch is attached.

#### Scenario: Warm list on an imported-size tree
- **WHEN** the board list is requested twice for a generated 6,322-ticket tree with 1,000 open tickets
- **THEN** the second response SHALL arrive in under 300 ms on the CI runner and be smaller than 1 MiB

#### Scenario: Closed payload on an imported-size tree
- **WHEN** `/board?closed=1` is requested for the same tree
- **THEN** the response SHALL be smaller than 5 MiB

#### Scenario: First build on an imported-size tree
- **WHEN** the first `/board` request for a generated 6,322-ticket tree arrives
- **THEN** the index build SHALL finish in under 3 s on the CI runner
