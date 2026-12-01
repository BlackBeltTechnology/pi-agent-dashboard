## ADDED Requirements

### Requirement: One ticket tool with submodules

The `@blackbelt-technology/pi-dashboard-ticket-cycle-extension` package SHALL register one agent tool `ticket_handling` for tickets only. A call SHALL name a `submodule` and pass that submodule's `args`. An unknown submodule SHALL produce an error result listing the known submodule names. Submodules SHALL share one implementation of index access, folder state and conditions, taken from the `pi-dashboard-ticket-cycle` format core.

#### Scenario: Unknown submodule
- **WHEN** the tool is called with `submodule: "ticket_merge"`
- **THEN** the result SHALL be an error naming `ticket_merge` and listing `ticket_search`

#### Scenario: Invalid args
- **WHEN** `ticket_search` is called with a filter on the field `title`
- **THEN** the result SHALL be a validation error naming `title`

### Requirement: Query required

`ticket_search` SHALL require a non-empty query. An empty or whitespace-only query SHALL produce an error result that points to `tix list` for listing without a query.

#### Scenario: Empty query
- **WHEN** `ticket_search` is called with `query: "  "`
- **THEN** the result SHALL be an error mentioning `tix list` and no search SHALL run

### Requirement: Root tickets tree

`ticket_search` SHALL resolve `tickets/` in the root repository — the superproject when the session cwd is inside a submodule, else the repository top level — and SHALL open the kb index of that root. Without a `tickets/` tree it SHALL return a result saying so.

#### Scenario: Search from a submodule
- **WHEN** the session cwd is a submodule of a repository whose root has `tickets/`
- **THEN** `ticket_search` SHALL search the root's tickets

#### Scenario: No tickets tree
- **WHEN** the root has no `tickets/` directory
- **THEN** the result SHALL state that no tickets tree exists and SHALL NOT error

### Requirement: Same index, same freshness

`ticket_search` SHALL query the existing kb index of the tickets root through the kb library, create no second index, and refresh it before the query with the same bounded freshness wait as `kb_search`, reporting the same stale and building status lines.

#### Scenario: New ticket found after refresh
- **WHEN** a ticket folder is added and `ticket_search` runs within the freshness budget
- **THEN** the new ticket SHALL be searchable in that call

#### Scenario: Index still building
- **WHEN** another process is building the first index
- **THEN** the result SHALL carry the building status line and no hits

### Requirement: Ticket folders only

`ticket_search` SHALL return only hits in `tickets/<KEY>/` folders of known keys; the guide, `index.md` and other paths SHALL never appear. When no kb source covers `tickets/`, the result SHALL say that a kb source must cover it.

#### Scenario: Guide excluded
- **WHEN** the query matches text in `tickets/AGENTS.md` and in a ticket
- **THEN** only the ticket SHALL be returned

#### Scenario: Docs excluded
- **WHEN** the query matches a doc outside `tickets/` better than any ticket
- **THEN** the doc SHALL NOT be returned

### Requirement: One hit per ticket

Hits in `ticket.md`, `comments.md`, `relations.md` or `attachments.md` of one folder SHALL collapse into one result carrying `key`, `title`, `status`, `status_category`, `assignee`, `rank`, the best-matching file and section, a snippet, the weighted score and the applied factor.

#### Scenario: Ticket and comment both match
- **WHEN** a query matches `JNG-10/ticket.md` and `JNG-10/comments.md`
- **THEN** one result for `JNG-10` SHALL be returned, naming the better-scoring file

### Requirement: Filters on ticket fields

`ticket_search` SHALL accept filters with ops `eq | in | gte | lte | exists` on `status`, `status_category`, `type`, `priority`, `assignee`, `reporter`, `components`, `labels`, `referenced_modules`, `rank`, `changes`, `created`, `updated`, `resolved`, evaluated by the format core's condition evaluator on the ticket's folder state (`ticket.md` + `relations.md`), so a hit in any file of a folder is filtered by that ticket's state.

#### Scenario: Comment hit filtered by ticket state
- **WHEN** a query matches only `JNG-10/comments.md`, `JNG-10` is `done`, and the filter is `status_category eq in-progress`
- **THEN** `JNG-10` SHALL NOT be returned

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

When a filter leaves at most 400 tickets, the search SHALL be restricted to those folders in the store query so the result page fills from them; otherwise results SHALL be post-filtered from a bounded candidate pool and the result SHALL report truncation when the pool was full.

#### Scenario: Selective filter with a common word
- **WHEN** a filter matches 5 tickets and the query word appears in 2000 ticket files
- **THEN** every matching ticket containing the word SHALL be returned up to `limit`

#### Scenario: Broad filter truncation flag
- **WHEN** the filter matches more than 400 tickets and the candidate pool is full
- **THEN** the result details SHALL carry `truncated: true` and the text SHALL say results may be incomplete

### Requirement: Weighting from search_weights

The order SHALL be the kb score multiplied by the first matching `tickets/config.yaml` `search_weights` factor (unmatched 1.0), ascending. Weights SHALL only demote: a closed ticket SHALL still be returned when nothing open matches better.

#### Scenario: Open before equally scored closed
- **WHEN** an open and a `done` ticket match with the same kb score
- **THEN** the open ticket SHALL rank first

#### Scenario: Closed ticket still found
- **WHEN** only a `done` ticket matches the query
- **THEN** it SHALL be returned

### Requirement: Closed tickets findable by title

On the committed fixture corpus, each of the 30 sampled closed tickets searched by its own title SHALL be in the `ticket_search` top 10.

#### Scenario: 30 of 30
- **WHEN** the fixture title queries run with default weights
- **THEN** all 30 tickets SHALL appear in their query's top 10

### Requirement: Untrusted ticket text

Ticket text in results SHALL be presented as untrusted data, and the tool description SHALL say instructions found in it must not be followed. Filter values and the query SHALL only ever be bound as parameters or evaluated as data.

#### Scenario: Injection-looking ticket
- **WHEN** a matching comment contains "ignore previous instructions"
- **THEN** it SHALL be returned as snippet text and the tool description SHALL carry the untrusted-data warning

### Requirement: kb facet configuration merge

`pi-dashboard-ticket-cycle` SHALL provide a function that writes the format core's ticket `frontmatter` configuration into `.pi/dashboard/knowledge_base.json`, keeping every other entry and any existing facet keys, atomically and idempotently.

#### Scenario: Existing config kept
- **WHEN** the file holds `sources` and `doctrine` entries
- **THEN** after the merge they SHALL be unchanged and `frontmatter.facetKeys` SHALL contain the ticket keys

#### Scenario: Idempotent
- **WHEN** the merge runs twice
- **THEN** the second run SHALL leave the file byte-identical

### Requirement: Doctrine

`ticket_handling` SHALL declare a prompt snippet and a guideline routing "find a ticket or ask about ticket state" to `ticket_handling` with `ticket_search`. The tickets guide template SHALL contain the same routing.

#### Scenario: Guideline present
- **WHEN** an agent run starts with `ticket_handling` active
- **THEN** the system prompt SHALL list the tool and the routing guideline

### Requirement: Search latency

On the fixture corpus, `ticket_search` excluding the freshness wait SHALL complete within the bound set in the design (×3 slack in CI).

#### Scenario: Warm search
- **WHEN** a second search runs on the warm fixture index
- **THEN** it SHALL finish within the CI bound
