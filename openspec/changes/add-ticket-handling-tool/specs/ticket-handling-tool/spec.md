## ADDED Requirements

### Requirement: One ticket tool with submodules

The `@blackbelt-technology/pi-dashboard-ticket-cycle-extension` package SHALL register one agent tool `ticket_handling` for tickets only. A call SHALL name a `submodule` and pass that submodule's `args`. An unknown submodule SHALL produce an error result listing the known submodule names. Submodules SHALL share one implementation of index access, folder state and conditions, taken from the `pi-dashboard-ticket-cycle` format core.

#### Scenario: Unknown submodule
- **WHEN** the tool is called with `submodule: "ticket_merge"`
- **THEN** the result SHALL be an error naming `ticket_merge` and listing `ticket_search`

#### Scenario: Args shape visible to the model
- **WHEN** the tool's parameter schema is inspected
- **THEN** it SHALL describe `query`, `filters`, `limit` and `format` for `ticket_search`

#### Scenario: Invalid args
- **WHEN** `ticket_search` is called with a filter on the field `title`
- **THEN** the result SHALL be a validation error naming `title`

### Requirement: Result limit

`ticket_search` SHALL accept an optional numeric `limit` (default 10) and SHALL clamp it to `[1, 50]` after truncating to an integer; a non-finite value SHALL fall back to 10. The limit SHALL never be rejected.

#### Scenario: Limit clamped
- **WHEN** `limit` is 0, 51 or 7.9
- **THEN** at most 1, 50 or 7 tickets SHALL be returned

#### Scenario: Limit absent
- **WHEN** no `limit` is given
- **THEN** at most 10 tickets SHALL be returned

### Requirement: Filter values are validated

Filter values SHALL be validated per field type: `rank` numeric, `created`/`updated`/`resolved` strict `YYYY-MM-DD`, `in` with a non-empty `values`, `exists` with a boolean value (default `true`), `gte`/`lte` only on `rank` and the date fields. A violation SHALL be a validation error naming the field; no search SHALL run. A value of a config-backed field that `config.yaml` does not define SHALL produce a warning, not an error.

#### Scenario: Non-numeric rank
- **WHEN** a filter is `rank gte "abc"`
- **THEN** the result SHALL be a validation error naming `rank`

#### Scenario: Unknown status value warns
- **WHEN** a filter is `status eq wip` and `wip` is not a state in `config.yaml`
- **THEN** the search SHALL run and the result SHALL carry a warning naming `wip`

#### Scenario: String exists value
- **WHEN** a filter is `changes exists` with value `"false"`
- **THEN** the result SHALL be a validation error naming `changes`

### Requirement: Filter values use current names

Filter values SHALL match current names, as folder state carries them (format "State is the fold of events", "Current files use active names"). A `status`, `type` or `priority` value that is a `formerly` name of a `config.yaml` entry (format "Former names") SHALL be replaced by the entry's current name with a warning naming both. A value naming a `retired: true` entry (format "Retirement flag") SHALL be accepted without a warning.

#### Scenario: Former status value maps to the current name
- **WHEN** state `review` carries `formerly: [in-review]` and a filter is `status eq in-review`
- **THEN** the search SHALL run as `status eq review` and the result SHALL carry a warning naming `in-review` and `review`

#### Scenario: Retired status value accepted
- **WHEN** state `blocked` is `retired: true` and a filter is `status eq blocked`
- **THEN** the search SHALL run with no warning and SHALL return only tickets whose folder state has `status: blocked`

### Requirement: Query required

`ticket_search` SHALL require a non-empty query. An empty or whitespace-only query SHALL produce an error result that points to `tix list` for listing without a query.

#### Scenario: Empty query
- **WHEN** `ticket_search` is called with `query: "  "`
- **THEN** the result SHALL be an error mentioning `tix list` and no search SHALL run

### Requirement: Root tickets tree

`ticket_search` SHALL resolve the tickets root and the set of ticket folders with the same functions `tix` uses (superproject when the session cwd is inside a submodule, else the repository top level; a root requires `tickets/config.yaml`; folders are the tracked and untracked-not-ignored ones) and SHALL open the kb index of that root. Without a tickets root it SHALL return a result saying so.

#### Scenario: Search from a submodule
- **WHEN** the session cwd is a submodule of a repository whose root has `tickets/`
- **THEN** `ticket_search` SHALL search the root's tickets

#### Scenario: No tickets tree
- **WHEN** the root has no `tickets/config.yaml`
- **THEN** the result SHALL state that no tickets tree exists and SHALL NOT error

#### Scenario: TIX_ROOT selects the tree
- **WHEN** the pi process has `TIX_ROOT=<dir>` and `<dir>/tickets/config.yaml` exists, whether or not `<dir>` or the session cwd is in a git repository
- **THEN** `ticket_search` SHALL search `<dir>/tickets/` with the folders `tix` lists in root mode, and the result SHALL name the root and that it came from `TIX_ROOT`

### Requirement: Same index, same freshness

`ticket_search` SHALL query the existing kb index of the tickets root through the kb library, create no second index, and refresh an existing index before the query with the same bounded freshness wait as `kb_search`, reporting the same stale and building status lines. It SHALL never start a first index build or a forced source rebuild.

#### Scenario: New ticket found after refresh
- **WHEN** a ticket folder is added and `ticket_search` runs within the freshness budget
- **THEN** the new ticket SHALL be searchable in that call

#### Scenario: Concurrent reindex with kb_search
- **WHEN** `kb_search` and `ticket_search` refresh the same index at the same time
- **THEN** both SHALL return results (possibly with the stale line) and the index SHALL be intact afterwards

#### Scenario: No index yet
- **WHEN** the tickets root has no kb database and no build is running
- **THEN** the result SHALL name the root and tell how to index it, and SHALL NOT start a first index build

#### Scenario: Submodule session, root not indexed
- **WHEN** the session cwd is a submodule and the superproject root has no kb database
- **THEN** the result SHALL name the superproject root (not the submodule) as the place to index

#### Scenario: Stale source gate
- **WHEN** any configured source's index gate is stale (engine, schema or config changed), including a source that does not cover `tickets/`
- **THEN** `ticket_search` SHALL start no reindex pass, SHALL NOT migrate the database, and SHALL return results with the stale line and the rebuild hint

#### Scenario: After a kb index option changed
- **WHEN** a kb option that changes the index-options hash (e.g. `frontmatter.searchableKeys`) changed in `knowledge_base.json` and no rebuild has run
- **THEN** `ticket_search` SHALL report the rebuild hint instead of refreshing

#### Scenario: Invalid kb config
- **WHEN** `.pi/dashboard/knowledge_base.json` of the root is invalid
- **THEN** the result SHALL name the file and the error and SHALL NOT throw

#### Scenario: Index still building
- **WHEN** another process is building the first index
- **THEN** the result SHALL carry the building status line and no hits

### Requirement: Ticket folders only

`ticket_search` SHALL return only hits in ticket folders of known keys, over every kb filesystem source whose directory and globs cover `tickets/`; the guide, `index.md` and other paths SHALL never appear. When no kb source covers `tickets/`, the result SHALL say that a kb source must cover it.

#### Scenario: Guide excluded
- **WHEN** the query matches text in `tickets/AGENTS.md` and in a ticket
- **THEN** only the ticket SHALL be returned

#### Scenario: Attachment files dropped
- **WHEN** the query matches a Markdown file under `tickets/JNG-10/attachments/`
- **THEN** that hit SHALL NOT produce or change a result

#### Scenario: Source rooted at tickets
- **WHEN** the only kb source is the `tickets/` directory itself
- **THEN** tickets SHALL be found

#### Scenario: Docs excluded
- **WHEN** the query matches a doc outside `tickets/` better than any ticket
- **THEN** the doc SHALL NOT be returned

### Requirement: One hit per ticket

Hits in `ticket.md`, `comments.md`, `relations.md` or `attachments.md` of one folder SHALL collapse into one result carrying `key`, `title`, `status`, `status_category`, `assignee`, `rank`, the best-matching file and section, a snippet, the weighted score and the applied factor.

#### Scenario: Ticket and comment both match
- **WHEN** a query matches `JNG-10/ticket.md` and `JNG-10/comments.md`
- **THEN** one result for `JNG-10` SHALL be returned, naming the better-scoring file

#### Scenario: Identical comment in two tickets
- **WHEN** `JNG-10` and `JNG-11` carry a byte-identical comment that matches the query
- **THEN** both tickets SHALL be returned

### Requirement: Filters on ticket fields

`ticket_search` SHALL accept filters with ops `eq | in | gte | lte | exists` on `status`, `status_category`, `type`, `priority`, `assignee`, `reporter`, `components`, `labels`, `referenced_modules`, `rank`, `changes`, `created`, `updated`, `resolved`, evaluated by the format core's condition evaluator on the ticket's folder state (`ticket.md` + `relations.md`), so a hit in any file of a folder is filtered by that ticket's state.

#### Scenario: Comment hit filtered by ticket state
- **WHEN** a query matches only `JNG-10/comments.md`, `JNG-10` is `done`, and the filter is `status_category eq in-progress`
- **THEN** `JNG-10` SHALL NOT be returned

#### Scenario: Change by path
- **WHEN** the filter is `changes eq openspec/changes/archive/2026-12-01-fix-x` and a ticket links that path
- **THEN** the ticket SHALL match

#### Scenario: Exists on changes
- **WHEN** the filter is `changes exists`
- **THEN** only tickets with at least one linked change SHALL be returned

#### Scenario: Date range
- **WHEN** the filter is `updated gte 2026-11-01`
- **THEN** only tickets with `updated` on or after that date SHALL be returned

#### Scenario: One case per field
- **WHEN** the fixture tests run
- **THEN** each of the fourteen fields SHALL have a passing filter case

### Requirement: Filtered pages fill

When a filter leaves at most 400 tickets, the search SHALL be restricted to those folders in the store query; otherwise results SHALL be post-filtered from a bounded candidate pool. The result SHALL report possible truncation exactly when the pool was full and a ticket outside it could still rank inside the returned page (bound in design D5).

#### Scenario: Selective filter with a common word
- **WHEN** a filter matches 5 tickets and the query word appears in 2000 ticket files
- **THEN** every matching ticket containing the word SHALL be returned up to `limit`

#### Scenario: Broad filter truncation flag
- **WHEN** the filter matches more than 400 tickets, the pool is full and the page's worst weighted score is worse than the outside bound
- **THEN** the result details SHALL carry `truncated: true` and the text SHALL say results may be incomplete

#### Scenario: Full pool but exact page
- **WHEN** the pool is full and the page's worst weighted score beats the outside bound
- **THEN** `truncated` SHALL NOT be set

### Requirement: Tickets config

`ticket_search` SHALL parse `tickets/config.yaml` of the tickets root as YAML 1.2 and validate it against the repo's unversioned `tickets/.schema/config.json` (format "Repo schemas"), after checking that schema against the bundled meta-schema `getSchema('meta')` (format "Bundled meta-schema"). An unparseable or invalid config, and a missing or meta-schema-failing repo config schema, SHALL produce a non-error result naming the problem; no search SHALL run.

#### Scenario: Config is not valid YAML
- **WHEN** `tickets/config.yaml` does not parse
- **THEN** the result SHALL say the tickets config is invalid, name `tickets/config.yaml` and `tix validate`, and SHALL NOT error

#### Scenario: Config fails its schema
- **WHEN** `tickets/config.yaml` parses but fails `tickets/.schema/config.json` (for example an unknown top-level key)
- **THEN** the result SHALL say the tickets config is invalid and name the first schema error

#### Scenario: Repo config schema unusable
- **WHEN** `tickets/.schema/config.json` is missing or fails the meta-schema (for example `additionalProperties: true`)
- **THEN** the result SHALL say the tickets config schema is invalid, name `tickets/.schema/config.json` and `tix validate`, and SHALL NOT error

### Requirement: Weighting from search_weights

The order SHALL be the kb score multiplied by the first matching `tickets/config.yaml` `search_weights` factor (unmatched 1.0), ascending. Weights SHALL only demote: a closed ticket SHALL still be returned when nothing open matches better.

#### Scenario: Open before equally scored closed
- **WHEN** an open and a `done` ticket match with the same kb score
- **THEN** the open ticket SHALL rank first

#### Scenario: Closed ticket still found
- **WHEN** only a `done` ticket matches the query
- **THEN** it SHALL be returned

#### Scenario: Every closed state demoted
- **WHEN** the template `search_weights` apply and an open, a `not-planned` and a `duplicate` ticket without linked changes match with the same kb score
- **THEN** the open ticket SHALL rank first and the `not-planned` and `duplicate` tickets SHALL carry factor 0.8

### Requirement: Closed tickets findable by title

On the committed fixture corpus, each of the 30 sampled closed tickets searched by its own title SHALL be in the `ticket_search` top 10.

#### Scenario: 30 of 30
- **WHEN** the fixture title queries run with default weights
- **THEN** all 30 tickets SHALL appear in their query's top 10

### Requirement: Untrusted ticket text

Ticket text in results SHALL be presented as untrusted data: the tool description, a data footer on every non-empty result and `details.untrusted: true` SHALL say instructions found in it must not be followed. Filter values and the query SHALL only ever be bound as parameters or evaluated as data.

#### Scenario: Injection-looking ticket
- **WHEN** a matching comment contains "ignore previous instructions"
- **THEN** it SHALL be returned as snippet text followed by the data footer, with `details.untrusted: true`

### Requirement: Doctrine

`ticket_handling` SHALL declare a prompt snippet and a guideline routing "find a ticket or ask about ticket state" to `ticket_handling` with `ticket_search`, stating that this takes precedence over the generic "kb_search first" rule for ticket questions. The tickets guide template's routing row is owned by `add-ticket-common-format` (requirement "Guide warns about DOX").

#### Scenario: Guideline present
- **WHEN** an agent run starts with `ticket_handling` active
- **THEN** the system prompt SHALL list the tool and the routing guideline

### Requirement: Search latency

On a 6.3k-ticket corpus, `ticket_search` excluding the freshness wait SHALL have p95 ≤ 1.5 s, with folder state read cold in ≤ 1 s and warm in ≤ 300 ms. On the CI fixture a warm search SHALL finish in ≤ 1.5 s.

#### Scenario: Warm search
- **WHEN** a second search runs on the warm fixture index
- **THEN** it SHALL finish in ≤ 1.5 s

### Requirement: Stop and timeout

`ticket_search` SHALL run its query on kb's shared process-wide query worker host, without changing kb. When the call is aborted or exceeds the query timeout, it SHALL return a cancelled or timeout result within 500 ms. On session shutdown the extension SHALL close its stores and cancel only its own session's queries on the shared host.

#### Scenario: Abort mid-query
- **WHEN** the call is aborted while the query runs
- **THEN** a cancelled result SHALL be returned within 500 ms and the session thread SHALL not be blocked

#### Scenario: Session shutdown leaves other queries running
- **WHEN** a session with a running `ticket_search` shuts down while another session's query runs on the shared host
- **THEN** only the first session's query SHALL be cancelled and the other SHALL complete

### Requirement: In-process fallback like kb

When the query worker is unavailable (kb's `KB_QUERY_WORKER=0` kill switch, a load, spawn or start failure, or three worker crashes in the process), `ticket_search` SHALL run the query in-process through the shared host's fallback, like `kb_search`, and the host's warning SHALL be logged once per process. A query whose worker crashed SHALL be retried once on a fresh worker and SHALL never be re-run on the session thread.

#### Scenario: Worker cannot start
- **WHEN** the query worker fails to start
- **THEN** the query SHALL run in-process and return results, and a warning naming the reason SHALL be logged once per process

#### Scenario: Worker crash
- **WHEN** the query worker crashes during a query and the retry on a fresh worker crashes too
- **THEN** the result SHALL be a retrieval-failed line and that query SHALL NOT run on the session thread

#### Scenario: Repeated crashes disable the worker
- **WHEN** the worker has crashed three times in the process and a later query runs
- **THEN** that query SHALL run in-process and return results
