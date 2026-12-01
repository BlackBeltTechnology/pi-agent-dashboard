## ADDED Requirements

### Requirement: Ticket folders are detected cheaply
The plugin SHALL declare the one-segment `projectTypes` marker `tickets` (type `tix-tickets`). `GET /api/plugins/ticket-boardui/summary?cwd=` SHALL return `isTicketRepo` (true only when `tickets/config.yaml` exists) and, once the folder's index exists, `openCount` (tickets not in a `done`-category state). The summary SHALL NOT build an index.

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
The plugin server SHALL register only `GET` routes. It SHALL NOT write, rename or delete any file under the folder, SHALL NOT take `tickets/.lock`, SHALL spawn no `tix` subcommand other than `show` and `--version`, and SHALL run git only read-only with `--no-optional-locks`.

#### Scenario: Write method refused
- **WHEN** a client sends `POST`, `PUT`, `PATCH` or `DELETE` to any `/api/plugins/ticket-boardui/` path
- **THEN** the response SHALL be 404 or 405 and the folder's working tree SHALL be unchanged

#### Scenario: Only read-only subprocesses
- **WHEN** the full server test suite runs with the subprocess helper spied
- **THEN** every `tix` invocation SHALL start with `show` or `--version`, and every `git` invocation SHALL carry `--no-optional-locks`

#### Scenario: Git index untouched
- **WHEN** `/header` runs in a repository with a stale index stat cache
- **THEN** `.git/index` SHALL keep its modification time

### Requirement: Board list from frontmatter
`GET /api/plugins/ticket-boardui/board?cwd=` SHALL return the workflow (states in configured order, categories, `labels` when configured) and cards built with the `ticket-cycle` format core from the frontmatter of `ticket.md`, `relations.md` and `comments.md`. The list SHALL NOT fold `events.jsonl` or read `index.md`.

#### Scenario: Events are not read
- **WHEN** the board list is built
- **THEN** no `events.jsonl` and no `index.md` SHALL be opened

### Requirement: Card fields
A card SHALL carry key, title, status, type, priority, assignee, `rank`, `created`, `resolved`, components, labels, `referenced_modules`, parent key, relation count and comment count.

#### Scenario: Card fields
- **WHEN** `T-1/ticket.md` has `status: in-progress` and `rank: 2000`, and `T-1/comments.md` records 3 comments
- **THEN** the card for `T-1` SHALL carry `status: "in-progress"`, `rank: 2000` and `commentCount: 3`

### Requirement: Board payload is bounded
By default `/board` SHALL return tickets not in a `done`-category state plus tickets in the first `done`-category state resolved within the last 14 days (UTC dates). `closed=1` SHALL add the rest. `keys=K1,K2,…` SHALL return only those cards.

#### Scenario: Old closed tickets left out
- **WHEN** a ticket in `done` was resolved 30 days ago
- **THEN** it SHALL be absent from `/board` and present in `/board?closed=1`

#### Scenario: Partial refetch
- **WHEN** `/board?keys=T-1` is requested
- **THEN** the response SHALL hold exactly the card for `T-1`

### Requirement: Broken input is reported, not fatal
A ticket whose frontmatter fails to parse SHALL appear in `diagnostics` with its key and a plain-text message, never file content. When `config.yaml` fails to parse, `/board` SHALL answer 200 with `configError` and no cards.

#### Scenario: Broken ticket does not break the board
- **WHEN** one ticket's `ticket.md` frontmatter is malformed
- **THEN** the response SHALL be 200, that key SHALL be in `diagnostics`, and all other tickets SHALL be present

#### Scenario: Broken config
- **WHEN** `tickets/config.yaml` is not valid YAML
- **THEN** `/board` SHALL answer 200 with `configError` set and an empty card list

### Requirement: No symlinks are followed
The index SHALL `lstat` `tickets/`, every ticket folder and every file it reads, and SHALL skip any symlink or path whose real path lies outside `<cwd>/tickets`, reporting it as a diagnostic.

#### Scenario: Symlinked ticket file
- **WHEN** `tickets/T-1/ticket.md` is a symlink to a file outside the repository
- **THEN** the target SHALL NOT be read and `T-1` SHALL be listed in `diagnostics`

### Requirement: Ticket detail through `tix show`
`GET /api/plugins/ticket-boardui/ticket?cwd=&key=` SHALL validate `key` against `^[A-Z][A-Z0-9]*-[0-9]+$`, run `tix show <key> --json --root <cwd>`, validate the result against `cli-schemas/show@1`, and return it with the card fields, a `schemaValid` flag and the cached `tix --version` result. A `tix` error envelope SHALL pass through with its `error.code`.

#### Scenario: Invalid key
- **WHEN** `key=../../etc` is requested
- **THEN** the response SHALL be 400 `invalid_key` and no subprocess SHALL be spawned

#### Scenario: Unknown key
- **WHEN** `tix show T-999 --json` reports `unknown-key`
- **THEN** the response SHALL be 404 carrying `code: "unknown-key"`

### Requirement: `tix` is run safely
`tix` SHALL be resolved once to an absolute path through a PATH lookup with a login-shell fallback, and a path inside the opened folder SHALL be refused. It SHALL run asynchronously without a shell, with the user's home as working directory and without `TIX_ROOT`, `TIX_BASE` and `TIX_PERSON`. On Windows, a `cwd` containing `& | < > ^ % ! "` SHALL be refused.

#### Scenario: Committed shim ignored
- **WHEN** the opened folder contains an executable `tix` or `tix.cmd` at its root
- **THEN** it SHALL NOT be executed

#### Scenario: Server stays responsive
- **WHEN** a `tix show` call takes 5 s
- **THEN** other dashboard requests SHALL keep being served during those 5 s

### Requirement: Subprocesses are bounded
A `tix show` call SHALL run as its own process group and time out after 10 s, terminating the whole tree, and SHALL be killed once its output exceeds 16 MiB. At most 4 calls SHALL run at once and at most 16 wait; a further request SHALL answer 503 `busy`.

#### Scenario: Timeout kills the tree
- **WHEN** `tix show` does not finish within 10 s
- **THEN** its process tree SHALL be terminated and the response SHALL carry `detailError: "tix_timeout"`

### Requirement: Detail degrades instead of failing
When `tix` is missing or refused, times out, exceeds the output cap, or the `cwd` is unsafe on Windows, the detail response SHALL be 200 with the card fields and `detailError` set to `tix_missing`, `tix_timeout`, `detail_too_large` or `unsafe_path`.

#### Scenario: tix missing
- **WHEN** `tix` does not resolve on `PATH`
- **THEN** the detail response SHALL carry `detailError: "tix_missing"` and the card fields of the ticket

### Requirement: Live updates
The server SHALL watch `<cwd>/tickets/` recursively for every folder with an index, re-parse only the tickets whose files changed after a 250 ms debounce, ignore `.lock` and temp files, and broadcast one `{type: "ticket_board_changed", cwd, keys}` message per debounce window carrying no ticket content. A `config.yaml` change, or more than 200 changed keys in one window, SHALL rebuild the index and broadcast `keys: "*"`.

#### Scenario: CLI change reaches the board
- **WHEN** `tix move T-1 in-review` runs in a watched folder
- **THEN** within 1 s one `ticket_board_changed` message with `keys` containing `T-1` SHALL be broadcast and `/board?keys=T-1` SHALL show `T-1` in `in-review`

#### Scenario: Pull of many tickets
- **WHEN** a `git pull` changes 50 ticket folders at once
- **THEN** exactly one `ticket_board_changed` message SHALL be broadcast for that debounce window

#### Scenario: Workflow change
- **WHEN** `tickets/config.yaml` changes its states
- **THEN** the index SHALL be rebuilt and `ticket_board_changed` with `keys: "*"` SHALL be broadcast

### Requirement: Watch count is capped
At most 3 folders SHALL be watched at once; a further in-use folder SHALL use the 60 s re-scan and report `liveUpdates: false`.

#### Scenario: Fourth folder
- **WHEN** boards of 4 ticket folders are in use
- **THEN** only 3 SHALL hold a watch and the fourth SHALL report `liveUpdates: false`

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
Index builds and re-scans SHALL parse in a worker thread, and at most one build or re-scan SHALL run server-wide at a time.

#### Scenario: Build does not block
- **WHEN** the first index build of a 6,322-ticket tree runs
- **THEN** an unrelated dashboard request SHALL be answered within 100 ms

### Requirement: Newer format is announced once
When `config.yaml` or the tickets declare a schema version the bundled format core does not support, `/board` SHALL return `formatTooNew: true` instead of one diagnostic per ticket.

#### Scenario: Tickets written by a newer tix
- **WHEN** the tickets declare `ticket@2` and the format core knows only `@1`
- **THEN** `/board` SHALL carry `formatTooNew: true` and `diagnostics` SHALL NOT list every ticket

### Requirement: Git header state
`GET /api/plugins/ticket-boardui/header?cwd=` SHALL return the current branch, the keys of tickets with uncommitted changes under `tickets/`, `liveUpdates`, `hostPerson` (resolved in `tix`'s person order: `TIX_PERSON`, `people` alias of the host user or git user name, else the raw name), and, when `origin/HEAD` resolves, whether it has commits touching `tickets/` that `HEAD` lacks, from local refs only. The plugin SHALL NOT fetch.

#### Scenario: Uncommitted ticket change
- **WHEN** `T-1/ticket.md` is modified and not committed
- **THEN** the header response SHALL list `T-1` under uncommitted keys

#### Scenario: No remote default branch
- **WHEN** `origin/HEAD` is unset
- **THEN** the header response SHALL omit the newer-changes flag and still return 200

### Requirement: Performance budget
For a tree of 6,322 tickets the warm default board list SHALL respond in under 300 ms with a payload under 1 MiB for 1,000 open tickets, the `closed=1` payload SHALL stay under 5 MiB, the first index build SHALL finish in under 3 s, and a single-ticket change SHALL be reflected within 1 s while the watch is attached.

#### Scenario: Warm list on an imported-size tree
- **WHEN** the board list is requested twice for a generated 6,322-ticket tree with 1,000 open tickets
- **THEN** the second response SHALL arrive in under 300 ms on the CI runner and be smaller than 1 MiB
