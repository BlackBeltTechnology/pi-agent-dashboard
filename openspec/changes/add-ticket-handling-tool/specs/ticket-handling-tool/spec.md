## ADDED Requirements

### Requirement: One ticket tool with submodules

`pi-dashboard-ticket-cycle-extension` SHALL register one agent tool `ticket_handling` for tickets only. A call SHALL name a `submodule` and pass its `args`. An unknown submodule SHALL give an error listing the known names; `args` not matching the submodule's schema SHALL give an invalid-args error (checked in `execute`) and no search. Submodules SHALL share one implementation of index access, folder state and conditions from the `@blackbelt-technology/tix` format core.

#### Scenario: Unknown submodule
- **WHEN** the tool is called with `submodule: "ticket_merge"`
- **THEN** the result SHALL be an error naming `ticket_merge` and listing `ticket_search`

#### Scenario: Args shape visible to the model
- **WHEN** the tool's parameter schema is inspected
- **THEN** it SHALL describe `query`, `filters`, `limit` and `format` for `ticket_search`

#### Scenario: Invalid args
- **WHEN** `ticket_search` is called with a filter on the field `title`
- **THEN** the result SHALL be a validation error naming `title`

#### Scenario: Args not matching the submodule schema
- **WHEN** the tool is called with `submodule: "ticket_search"` and `args: {query: 5}`
- **THEN** the result SHALL be an invalid-args error naming `query` and no search SHALL run

### Requirement: Result limit

`ticket_search` SHALL accept an optional numeric `limit` (default 10) and SHALL clamp it to `[1, 50]` after truncating to an integer; a value whose numeric conversion is non-finite (including a non-number such as `"x"`) SHALL fall back to 10. The limit SHALL never be rejected.

#### Scenario: Limit clamped
- **WHEN** `limit` is 0, 51 or 7.9
- **THEN** at most 1, 50 or 7 tickets SHALL be returned

#### Scenario: Limit absent
- **WHEN** no `limit` is given
- **THEN** at most 10 tickets SHALL be returned

#### Scenario: Non-number limit
- **WHEN** `limit` is `"x"`
- **THEN** at most 10 tickets SHALL be returned and the call SHALL NOT be an error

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

#### Scenario: Relative TIX_ROOT
- **WHEN** `TIX_ROOT` is a relative path
- **THEN** it SHALL resolve against the session cwd

#### Scenario: Non-key folder in root mode
- **WHEN** in root mode `tickets/` holds a folder whose name does not match the ticket key pattern
- **THEN** that folder SHALL NOT be searched or read, as in git mode

### Requirement: Same index, same freshness

`ticket_search` SHALL query the existing kb index of the tickets root, create no second index and issue only reads on it. It SHALL compare the ticket files on disk with kb's file records; when they differ it SHALL run kb's own `kb index` command for that root as a separate process, wait at most `kb_search`'s freshness budget, then search. It SHALL NOT run it when no index exists or a source gate is stale, checked beforehand (residual race: design D4).

#### Scenario: New ticket found after refresh
- **WHEN** a ticket folder is added and `ticket_search` runs within the freshness budget
- **THEN** the new ticket SHALL be searchable in that call

#### Scenario: Nothing changed
- **WHEN** no ticket file differs from kb's file records
- **THEN** `ticket_search` SHALL start no `kb index` process

#### Scenario: Refresh slower than the budget
- **WHEN** `kb index` does not finish within the freshness budget
- **THEN** the result SHALL come from the existing index and SHALL say how many ticket files are not up to date, the process SHALL keep running, and a further search SHALL NOT start a second one for that root

#### Scenario: Refresh failed
- **WHEN** `kb index` cannot start or exits with an error
- **THEN** the result SHALL come from the existing index with the number of ticket files not up to date and the reason, and SHALL NOT be an error

#### Scenario: File kb does not index
- **WHEN** a ticket file is still missing from kb's file records after a completed `kb index` (for example excluded by the kb config)
- **THEN** later searches SHALL NOT start `kb index` for it again until the file or the kb config changes

#### Scenario: Deleted ticket
- **WHEN** a ticket folder was deleted after the last index
- **THEN** it SHALL count as a difference and SHALL NOT be returned

#### Scenario: Newer index schema
- **WHEN** the database's `user_version` is above kb's `SCHEMA_VERSION`
- **THEN** `ticket_search` SHALL NOT start `kb index` or query the database, and SHALL report the kb version skew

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
- **WHEN** any configured source present on disk has a stale index gate because the engine, the ontology or the kb index options changed, including a source that does not cover `tickets/`
- **THEN** `ticket_search` SHALL NOT start `kb index`, SHALL NOT migrate the database, and SHALL return results from the existing index with the stale line and the rebuild hint

#### Scenario: Old index schema
- **WHEN** the database's `user_version` is below kb's `SCHEMA_VERSION`
- **THEN** `ticket_search` SHALL NOT start `kb index`, SHALL NOT migrate or query the database, and SHALL return the rebuild hint with no hits

#### Scenario: Source directory missing on disk
- **WHEN** a configured kb source's directory does not exist and every other source's gate is fresh
- **THEN** `ticket_search` SHALL refresh and search as with a fresh gate, without the stale line

#### Scenario: After a kb index option changed
- **WHEN** a kb option that changes the index-options hash (e.g. `frontmatter.searchableKeys`) changed in `knowledge_base.json` and no rebuild has run
- **THEN** `ticket_search` SHALL report the rebuild hint instead of refreshing

#### Scenario: Invalid kb config
- **WHEN** `.pi/dashboard/knowledge_base.json` of the root is invalid
- **THEN** the result SHALL name the file and the error and SHALL NOT throw

#### Scenario: Index still building
- **WHEN** another process is building the first index
- **THEN** the result SHALL carry the building status line and no hits

#### Scenario: Same process is building
- **WHEN** `kb_search` in the same pi process is building the root's first index
- **THEN** the result SHALL carry the building status line and no hits, not the no-index line

### Requirement: Ticket folders only

`ticket_search` SHALL return only hits in ticket folders of known keys, over every kb filesystem source whose directory and globs cover `tickets/`; the guide and other paths SHALL never appear. When no kb source covers `tickets/`, the result SHALL say that a kb source must cover it.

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

### Requirement: Filters follow key roles

A filter on a role field (`type`, `priority`, `reporter`, `components`, `labels`, `referenced_modules`, `rank`) SHALL read the key the format core's `keyRoles(config)` binds (format "Key roles"), so filter names stay stable across a confirmed rename.

#### Scenario: Filter on a renamed role key
- **WHEN** the repo renamed `priority` to `severity` with `key_roles: {priority: severity}`, `JNG-10/ticket.md` carries `severity: P1`, and the filter is `priority eq P1`
- **THEN** `JNG-10` SHALL be returned

### Requirement: Damaged tickets skipped

A ticket folder whose state the format core's folder-state reader skips with diagnostics (an unparseable block, conflict markers, a value failing its schema) SHALL be omitted from the results, with or without filters, as `tix list` skips it. The result SHALL carry one warning line counting the omitted tickets and SHALL list each in `details.diagnostics` with its key and reason. Other tickets SHALL be returned as usual.

#### Scenario: Hit in a damaged ticket
- **WHEN** a query matches `JNG-10` and `JNG-11`, and `JNG-11/ticket.md` carries conflict markers in its frontmatter
- **THEN** only `JNG-10` SHALL be returned, the text SHALL carry one warning line, and `details.diagnostics` SHALL hold `JNG-11` with a reason

#### Scenario: Damaged ticket under a filter
- **WHEN** a filter is given and a ticket's folder state cannot be read
- **THEN** that ticket SHALL NOT be returned and SHALL be counted in the warning line and `details.diagnostics`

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

`ticket_search` SHALL parse `tickets/config.yaml` of the tickets root as YAML 1.2 and validate it against the repo's unversioned `tickets/.schema/config.json` (format "Repo schemas"), compiling that schema only through `compileRepoSchema` (format "One repo-schema compile path"). An unparseable or invalid config, and a missing or meta-schema-failing repo config schema, SHALL produce a non-error result naming the problem; no search SHALL run.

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

The order SHALL be the kb score multiplied by the first matching `tickets/config.yaml` `search_weights` factor (unmatched 1.0), ascending. Weights SHALL only demote: a closed ticket SHALL still be returned when nothing open matches better. A rule whose `factor` is outside (0,1] (0, negative, above 1 or non-finite) SHALL be ignored, applying 1.0, with a warning naming the rule.

#### Scenario: Open before equally scored closed
- **WHEN** an open and a `done` ticket match with the same kb score
- **THEN** the open ticket SHALL rank first

#### Scenario: Closed ticket still found
- **WHEN** only a `done` ticket matches the query
- **THEN** it SHALL be returned

#### Scenario: Factor out of range ignored
- **WHEN** the first matching `search_weights` rule of a `done` ticket has `factor: 1.5`
- **THEN** that ticket SHALL carry factor 1.0 and the result SHALL carry a warning naming the rule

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

`ticket_search` SHALL run its query on kb's shared process-wide query worker host, without changing kb. When the call is aborted or exceeds the query timeout while the query runs on the worker, it SHALL return a cancelled or timeout result within 500 ms; the in-process fallback runs on the session thread and cannot be aborted. On session shutdown the extension SHALL close its stores and cancel only its own session's queries on the shared host.

#### Scenario: Abort mid-query
- **WHEN** the call is aborted while the query runs on the query worker
- **THEN** a cancelled result SHALL be returned within 500 ms and the session thread SHALL not be blocked

#### Scenario: Session shutdown leaves other queries running
- **WHEN** session A shuts down while its `ticket_search` runs on the shared host and session B's query is queued behind it
- **THEN** A's query SHALL be cancelled and B's queued query SHALL complete (on a respawned worker)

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
