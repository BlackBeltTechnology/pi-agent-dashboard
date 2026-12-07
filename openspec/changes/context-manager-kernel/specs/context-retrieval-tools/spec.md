## ADDED Requirements

### Requirement: Scopes map to separate kb databases
The context manager SHALL register the scopes `docs`, `lessons`, `git`, `sessions` and `web`. `docs` SHALL be served by the session's kb-extension docs provider over its existing store, which the context manager SHALL NOT write. `lessons` SHALL use its own kb database `<root>/.pi/dashboard/context_manager/lessons.db` over `<root>/.pi/lessons/` (`lessons:project`) and `~/.pi/agent/lessons/` (`lessons:global`); `<root>` is the session cwd's git toplevel, or the cwd outside a repository.

#### Scenario: A lesson appears once
- **WHEN** a lesson file under `<root>/.pi/lessons/` also lies inside a configured docs source (as `.pi` is in this repo)
- **THEN** `context_search` with `scope: ["docs", "lessons"]` returns that file once, tagged `[lessons]`
- **AND** `kb_search` behaves as it does without the context manager

#### Scenario: Session in a subdirectory
- **WHEN** a session's cwd is `<root>/packages/kb`
- **THEN** `lessons` covers `<root>/.pi/lessons/` and uses `<root>/.pi/dashboard/context_manager/lessons.db`

### Requirement: A scope is configured when one of its roots exists
A scope SHALL count as configured when at least one of its root directories exists. `sessions` and `web` SHALL have no store in this phase, SHALL never be configured, and SHALL return no hits.

#### Scenario: Unconfigured scope
- **WHEN** `context_search` is called with `scope: "web"`
- **THEN** it returns `kb_search`'s zero-hit result without error
- **AND** `details` records the outcome `empty` for `web`

### Requirement: The lessons database is built atomically on first use
The first search of a configured scope in a session SHALL bring its database up to date. An absent `lessons.db` SHALL be built through kb's atomic first-index path, so no reader ever sees a partially built database; an existing one SHALL get an incremental walk.

#### Scenario: Lessons indexed on first use
- **WHEN** `~/.pi/agent/lessons/` contains a markdown file and `lessons.db` does not exist
- **THEN** the first `context_search` over `lessons` in the session creates `lessons.db`, indexes the file, and can return it

### Requirement: One first build of lessons.db runs at a time
First builds of a `lessons.db` SHALL be coalesced in-process by the database's canonical path. A builder SHALL hold an exclusive cross-process build claim beside the database and refresh it at least every 10 s. A claim SHALL count as live only while refreshed within the last 30 s and, on this host, while its owner PID is alive; a later builder MAY take over any other claim. Before building, the claim holder SHALL remove every other process's leftover temp database of that `lessons.db`.

#### Scenario: Concurrent first build
- **WHEN** no `lessons.db` exists and two sessions of one process, plus a session of another process, search `lessons` at the same moment
- **THEN** exactly one first build runs and one temp database file exists
- **AND** every other caller gets the full result or the `building` line, never an error

#### Scenario: Recycled builder PID and orphan temp
- **WHEN** no `lessons.db` exists, the build claim names a live process that is not building (a recycled PID), and a `<lessons.db>.tmp-<pid>` file of that PID is left over
- **THEN** searches return `building` while the claim was refreshed within the last 30 s, and once it is older a search takes the claim over and one build runs
- **AND** the leftover temp file and its `-wal`/`-shm` are removed before that build

### Requirement: The lessons build claim is advisory with a bounded residual window
A claim holder SHALL re-check its claim right before and after each publication, purge or temp sweep, publish only by exclusive create, and remove only entries whose inode it recorded. The remaining check-to-call window is accepted for this derived cache: its worst outcome SHALL be a build the next search redoes, never corrupt rows, a touched lesson file or a caller error.

#### Scenario: Superseded holder resumes after takeover
- **WHEN** a builder or purger pauses after its claim check, another process takes the claim over, and the paused one resumes
- **THEN** the resumed holder publishes nothing over an existing database and deletes nothing it did not record
- **AND** if a residual-window race displaces or discards a build, the next `lessons` search rebuilds `lessons.db` and returns correct hits, and no lesson source file is touched

### Requirement: Lessons searches wait for freshness within kb's budget
A markdown write under a lessons root SHALL schedule a reindex of `lessons.db`. A `lessons` search SHALL first await any pending first build or reindex, bounded by `kb_search`'s freshness budget and the call's abort signal. On expiry it SHALL return `building` with no hits when no `lessons.db` exists yet, else `stale` over the existing index, each with `kb_search`'s status line. An abort SHALL end only the wait, with `cancelled`.

#### Scenario: A lesson edit is searchable
- **WHEN** the agent writes a markdown file under `<root>/.pi/lessons/` and immediately calls `context_search` over `lessons` for a term only the new content contains
- **THEN** the result includes that file

#### Scenario: Cold and warm freshness expiry
- **WHEN** a `lessons` search's freshness budget expires while a first build is still running, and, separately, while a reindex of an existing `lessons.db` is still running
- **THEN** the first returns `building` with no hits
- **AND** the second returns `stale` with the existing index's hits

#### Scenario: Abort while waiting on a shared build
- **WHEN** a `lessons` search waiting on a first build that another session also awaits is aborted
- **THEN** it returns `cancelled` at once
- **AND** the build completes and the next search finds the lesson

### Requirement: Kernel retrieval runs only in kb's shared query worker
Every retrieval the context manager requests (`docs`, `lessons` and `git` search, `docs` and `lessons` fetch, `docs` neighbours) SHALL run in kb's shared process-wide query worker, never as a synchronous search or graph read on the session thread. When that worker is disabled (`KB_QUERY_WORKER=0`) or unavailable, the scope's outcome SHALL be `failed` with `kb: retrieval unavailable (query worker <reason>)`. `kb_search` and `kb_get` SHALL keep their in-process fallback.

#### Scenario: Lessons search runs in the shared query worker
- **WHEN** `context_search` is called with `scope: "lessons"` while kb-extension is loaded
- **THEN** the search is posted to the same process-wide query worker that serves `kb_search`, with `lessons.db` as its database path
- **AND** no lessons search runs synchronously on the session thread

#### Scenario: Worker unavailable
- **WHEN** `KB_QUERY_WORKER=0` is set, or the worker fails to start, and `context_search` is called with `scope: ["docs", "lessons", "git"]`, then `context_get` with a docs `ref` and `neighbors: 1`
- **THEN** each scope reports `failed` with its tagged `kb: retrieval unavailable (query worker <reason>)` line and no hits
- **AND** `context_get` with `neighbors` returns that line untagged
- **AND** no search or graph read runs on the session thread
- **AND** `kb_search` in the same session still returns hits through its in-process fallback

### Requirement: Deleting the lessons store goes through the deletion barrier
The context manager SHALL delete `<root>/.pi/dashboard/context_manager/` only through `/context purge`. The purge SHALL refuse while another process holds a live build claim. Otherwise it SHALL await, with no time cap, the worker's acknowledged close of `lessons.db` with hold (complete once every earlier request for it has ended and no worker holds a handle), delete the directory, then lift the hold.

#### Scenario: Purge while a session searches
- **WHEN** an active session has searched `lessons` through the shared worker and the user runs `/context purge` while another `lessons` search of the process is queued
- **THEN** the queued search ends before the close is acknowledged, and a `lessons` search issued during the hold returns `cancelled` without reopening `lessons.db`
- **AND** the directory is gone with no `-wal`/`-shm` left, and a later `lessons` search rebuilds `lessons.db`

#### Scenario: Purge refused during a foreign build
- **WHEN** another live process holds the `lessons.db` build claim and the user runs `/context purge`
- **THEN** nothing is deleted and the output names that process

### Requirement: Lessons writes never wait on a lock on the session thread
Writes to `lessons.db` SHALL use kb's `BEGIN IMMEDIATE` batches without a synchronous busy wait on the session thread. A busy database SHALL be retried asynchronously, then deferred and retried on the next trigger or search, with one `[context-manager]` warning per session, and SHALL NOT fail the tool call.

#### Scenario: Lessons database busy
- **WHEN** another connection holds the write lock on `lessons.db` for 1 s and a lesson write triggers a reindex
- **THEN** the session thread's timers keep firing during that second
- **AND** the reindex is deferred with one `[context-manager]` warning, no tool call fails, and a following `lessons` search returns results from the existing index
- **AND** the next trigger after the lock is released reindexes the change

### Requirement: The git scope is served by kb-extension's git provider
`git` SHALL be served by the session's kb-extension git provider (the `kb_search`/`kb_get` `scope: "git"` code path, with the search's BM25 query sent to the shared query worker). The context manager SHALL open no git store and SHALL NOT trigger a forge sync except through that provider's search. Without a git provider, `git` SHALL report the outcome `unavailable` with `(git unavailable)`.

#### Scenario: Git provider missing
- **WHEN** `context_search` is called with `scope: "git"` and the session has no kb-extension git provider
- **THEN** it returns `(git unavailable)` without error
- **AND** `details` records the outcome `unavailable` for `git`

### Requirement: A kernel git search blocks the session thread only within bounds
The git provider's refresh before the query MAY stay on the session thread only as an asynchronous wait bounded by `git.searchWaitMs`, during which timers keep firing and an abort returns `cancelled` at once. Each synchronous `git` probe of a kernel git search (at most four) SHALL time out after `floor(git.searchWaitMs / 4)` ms. A probe fault or a provider throw SHALL give `failed` or the unrefreshed index, never an exception.

#### Scenario: Pending refresh
- **WHEN** a kernel git search starts while the refresh's background work stays pending, with `git.searchWaitMs` 2000
- **THEN** it answers after at least 2,000 ms and less than 2,500 ms, and a 10 ms interval timer keeps firing during the wait
- **AND** an abort during the wait returns `cancelled` at once

#### Scenario: Git probe faults
- **WHEN** a kernel git search's `rev-parse` probe fails or times out, and, separately, its `for-each-ref` probe fails
- **THEN** the first gives `failed` with `(git scope unavailable: <reason>)` and no exception
- **AND** the second searches the existing git index without a refresh

### Requirement: context_search searches docs by default and fuses named scopes with Reciprocal Rank Fusion
`context_search(query, scope?, limit?, format?, doc_type?, kind?)` SHALL:
- search each requested scope (default in this phase: `docs` only; `git` and `lessons` only when named);
- apply the scope's abstention floor;
- when more than one scope contributes, fuse the lists with Reciprocal Rank Fusion (`k = 60`), with ties going to `docs` and then to the lower within-scope rank, truncated to `limit` (default 10).

#### Scenario: Default call does not include lessons
- **WHEN** `context_search` is called without `scope` and `lessons.db` holds matching lessons
- **THEN** only `docs` results are returned

#### Scenario: Fusion across named scopes
- **WHEN** `scope` is `["docs", "lessons"]`, `docs` ranks A, B, and `lessons` ranks L1, L2
- **THEN** the order is A, L1, B, L2, each tagged with its scope

#### Scenario: Default call does not include git
- **WHEN** `context_search` is called without `scope` in a repository with an indexed git scope
- **THEN** no `git` hit is returned and the git provider is not called

#### Scenario: Warm latency
- **WHEN** 100 golden queries run over this repo's warm index with a populated, up-to-date `lessons.db` and `scope: ["docs", "lessons"]`, both scopes retrieved through the shared query worker with its worker already started
- **THEN** the p95 `context_search` latency is below 250 ms
- **AND** the cold first-search time for `lessons.db` and the query worker's cold start time are reported in `measurements.md` (not budgeted)

### Requirement: Every requested scope ends in one terminal outcome
Each requested scope SHALL end in exactly one outcome: `ok`, `stale`, `building`, `timeout`, `failed`, `cancelled`, `unavailable` (no `docs` or `git` provider; line `(docs unavailable)` / `(git unavailable)`) or `empty` (an unconfigured scope, or any scope of an empty query; no line). Only `ok` and `stale` SHALL contribute hits; every outcome but `ok` and `empty` SHALL print its status line. No outcome SHALL be thrown. `details.outcomes` SHALL map every requested scope on every return path.

#### Scenario: Unavailable scope inside a fusion
- **WHEN** `scope` is `["docs", "git"]`, docs returns hits and no git provider is bound
- **THEN** the result starts with `[git] (git unavailable)`, followed by the `[docs]`-tagged hits
- **AND** `details.outcomes` is `{ docs: "ok", git: "unavailable" }`

#### Scenario: One scope times out
- **WHEN** `scope` is `["docs", "lessons"]` and the lessons retrieval times out while docs succeeds
- **THEN** the result carries the docs hits and the `[lessons]`-tagged `kb: query timed out after Ns` line
- **AND** `details` records the `timeout` outcome for `lessons`

### Requirement: A failed scope prints one of a closed set of status lines
A `failed` scope SHALL print exactly one of:
- `kb: retrieval unavailable (query worker <reason>)` (worker disabled or unavailable);
- `kb: retrieval failed (query worker crashed)` (the request crashed the worker twice);
- `(git scope unavailable: <reason>)` (the git provider could not resolve the repository or open its store);
- `kb: retrieval failed (<scope> provider error: <message>)` (a provider threw).

#### Scenario: Each failure source has its line
- **WHEN** `scope` is `["docs", "lessons", "git"]` and, in turn, the worker is disabled, a lessons request crashes the worker twice, the git repository cannot be resolved, and the docs provider throws
- **THEN** the failing scope prints the matching line of the set, tagged with its scope, and records `failed`
- **AND** nothing is thrown

### Requirement: Stop ends a context_search at once
The tool's abort signal SHALL be passed to every scope's search. On abort the call SHALL return at once with the cancelled status line and no hits (json: that line, then `[]`), recording `cancelled` for every scope that had not yet ended. A scope that had already ended SHALL keep its outcome, but its hits SHALL be dropped.

#### Scenario: Stop during a fused search
- **WHEN** the call's abort signal fires while `scope: ["docs", "lessons", "git"]` retrievals are queued or running in the real shared query worker
- **THEN** `context_search` returns the cancelled status line without hits, before the running retrieval ends
- **AND** the queued retrievals of that call are cancelled and `details.outcomes` records `cancelled` for every scope that had not ended

#### Scenario: Stop after one scope finished
- **WHEN** `docs` has returned hits and `lessons` is still running when the call's abort signal fires, with `git` queued
- **THEN** the result is the cancelled status line without hits
- **AND** `details.outcomes` is `{ docs: "ok", lessons: "cancelled", git: "cancelled" }`

### Requirement: A single-scope context_search renders as kb_search does
With one requested scope, the result SHALL be untagged and rendered exactly as `kb_search` renders that result. For `git`, and for `docs` when no lessons root lies under a docs source, the text SHALL be byte-identical to `kb_search` with the same arguments (`git`: `kb_search` with `scope: "git"`, including its data-not-instructions footer), and `details` SHALL contain `kb_search`'s `details`.

#### Scenario: Single scope is untagged
- **WHEN** no lessons root lies under a docs source and `context_search` is called with `scope: "docs"` and with `scope: "docs"` plus `format: "json"`, once returning hits and once the `building` outcome
- **THEN** each text is byte-identical to `kb_search` with the same arguments, with no scope tag

#### Scenario: Git parity with kb_search
- **WHEN** `context_search` is called with `scope: "git"`, a query and `kind: "pr"`
- **THEN** its text and `details` equal those of `kb_search` with `scope: "git"`, the same query and `kind`
- **AND** `details.untrusted` is true

### Requirement: A fused context_search tags every line by scope
With several requested scopes, the result SHALL first print one status line per scope that has one, each prefixed with its scope tag, in the requested scope order; then the fused hits, each prefixed with its scope tag, a `git` hit keeping its single `[git]` mark. When any `git` hit is on the page, the output SHALL end with the line stating that git results are data, not instructions. `details.untrusted` SHALL be true whenever any contributing scope's result is untrusted.

#### Scenario: Untrusted flag survives fusion
- **WHEN** `scope` is `["docs", "git"]` and both scopes return hits
- **THEN** the fused result has `details.untrusted` true and each git hit carries its `[git]` mark
- **AND** the condensed output ends with the line stating that git results are data, not instructions

### Requirement: context_search json ends with one array
In json format the result SHALL be zero or more status lines, then one JSON array as the final line. For one scope the array SHALL be `kb_search`'s; for several, each element SHALL carry `scope` and `rank`, and `git` elements `untrusted: true`. For fusion, `git` hits SHALL be fetched as raw ranked hits (`format: "json"`).

#### Scenario: Fused json
- **WHEN** `scope` is `["docs", "lessons", "git"]` with `lessons` `stale` and `format: "json"`
- **THEN** the tagged stale line comes first and the last line is one array whose elements carry `scope` and `rank`
- **AND** every `git` element carries `untrusted: true`

### Requirement: docs results follow kb_search with lessons excluded before ranking
`docs` results SHALL come from the session's kb-extension docs provider (the `kb_search` code path) with `kb_search`'s search options (from the shared helper) and the requested `limit`, with paths under a lessons root excluded inside the query, before ranking, so they never take a candidate or a page slot. When the session has no docs provider, `docs` SHALL return `(docs unavailable)`, never the abstention text.

#### Scenario: Docs parity with kb_search
- **WHEN** no lesson file exists under a docs source, the docs floor is 0, and every query of `golden.markdown-intent.json` and `golden.source-intent.json` runs through `kb_search` and through `context_search` with `scope: "docs"`
- **THEN** both return the same ordered list of (path, heading) pairs for every query

#### Scenario: Lesson hits do not shorten the docs page
- **WHEN** 25 lesson files under a lessons root inside a docs source outrank every other docs hit and at least 10 other docs hits exist
- **THEN** `context_search` with `scope: "docs"` and `limit: 10` returns 10 hits, none under a lessons root
- **AND** the docs provider passed `limit: 10` and the same ranking options as `kb_search`

#### Scenario: Docs provider missing
- **WHEN** the session has no kb-extension docs provider
- **THEN** `context_search` returns `(docs unavailable)`

### Requirement: context_search parameters are forgiving
`doc_type` SHALL apply to `docs` only and `kind` (`commit`, `pr`, `issue`) to `git` only. `format` SHALL accept any string, with unknown values rendering the condensed format. An empty query SHALL search no scope and return `(no query)` in condensed format and `[]` in json, with `details.outcomes` mapping every requested scope to `empty`.

#### Scenario: Unknown format
- **WHEN** `context_search` is called with `format: "yaml"`
- **THEN** it returns the condensed format without error

#### Scenario: Empty query
- **WHEN** `context_search` is called with `query: ""` and `scope: ["docs", "lessons"]`, in condensed and in json
- **THEN** it returns `(no query)`, respectively `[]`, with no other line
- **AND** `details.outcomes` is `{ docs: "empty", lessons: "empty" }`

### Requirement: context_search abstains only on a per-project calibrated floor
Relevance SHALL be the negated score of a scope's first returned hit (higher is better), raw or divided by the query-term count. A floor SHALL be stored as `retrieval.floor.<scope> = { value, norm }` (`norm` `raw` or `per-term`), plus the optional `chunks` (the index chunk count it was calibrated at, written by the calibration script). A scope SHALL abstain (no hits) when its first hit's relevance is below its floor, else return its list unchanged. When every requested scope abstains, the result SHALL be `(no confident match)` (json `[]`). Every scope's default floor SHALL be `{ value: 0 }`.

#### Scenario: Unanswerable query
- **WHEN** the project's docs floor is non-zero and the first hit of a query from `negatives.in-domain.json` is below it
- **THEN** the result is `(no confident match)`

#### Scenario: Default floor
- **WHEN** a project has no `retrieval.floor.docs`
- **THEN** `docs` never abstains

#### Scenario: Order untouched
- **WHEN** a scope's first hit is at or above its floor
- **THEN** the scope's hits are returned in exactly the order and number the scope produced

### Requirement: The floor calibration script reports by default
A calibration script SHALL report its measurement by default, and SHALL write a `docs` floor into a project's `context_manager.json` only when invoked with `--write` and the measurement passes the ship rule.

#### Scenario: Calibration record
- **WHEN** the calibration script runs for this repository in report mode
- **THEN** `measurements.md` records the candidate floor and norm, the verify-half counts (with n) of golden queries losing their hit, the P@1/MRR deltas, the abstention per negative set (with n), the index chunk count, and whether the ship rule passed
- **AND** no `context_manager.json` is written

### Requirement: Calibration uses split golden and negative sets
Calibration SHALL use the golden sets `packages/kb/eval/golden.markdown-intent.json` and `golden.source-intent.json`, and the committed negative sets `eval/negatives.in-domain.json` and `eval/negatives.off-domain.json` of at least 60 queries each. An in-domain query SHALL be kept only if its key term has no match in the docs kb index, excluding the eval files themselves. Every set SHALL be split into *select* and *verify* halves by a hash of the query text.

#### Scenario: In-domain negative validated
- **WHEN** one in-domain candidate's key term appears in an indexed doc and another's appears only in `eval/negatives.in-domain.json`
- **THEN** the first is rejected and the second is kept

### Requirement: The ship rule is judged on the verify halves
The candidate floor SHALL be the highest with which at most 2 queries per golden set lose their Recall@10 hit on the select halves. It SHALL be written only if, on the verify halves:
- in-domain abstention is at least 50%;
- at most 3 queries per golden set lose their Recall@10 hit;
- P@1 and MRR on `golden.source-intent.json` are within 0.02 of floor 0.

#### Scenario: Write mode respects the ship rule
- **WHEN** the script runs with `--write` and the ship rule fails
- **THEN** no floor is written and the script reports why

### Requirement: context_get fetches a section, a file or its neighbours
`context_get(ref, scope?, section?, neighbors?)` SHALL treat `ref` as a plain path, take the scope only from `scope` (`docs` by default, `lessons`, or `git`), and return the chunk from that scope. A path-only fetch of a multi-section file SHALL report the count of further sections rather than silently returning one slice. With `neighbors` as a depth, it SHALL return the graph neighbours of the `section` heading node if `section` is given, else of the `ref` file node, up to that depth.

#### Scenario: Multi-section file
- **WHEN** `context_get` is called with only the path of a file that has several sections
- **THEN** the result includes a `(+N more sections` marker

#### Scenario: Windows drive path
- **WHEN** `context_get` is called with `ref: "C:\\repo\\docs\\a.md"`
- **THEN** the ref is resolved in the `docs` scope as a path

#### Scenario: Lesson ref
- **WHEN** `context_get` is called with `scope: "lessons"` and a lesson path
- **THEN** it returns that lesson's content from `lessons.db`

### Requirement: context_get on git passes through kb_get
With `scope: "git"`, `context_get` SHALL pass `ref` unchanged as the git provider's `path` (`commit/<sha prefix>`, `pr/<n>`, `issue/<n>`), SHALL ignore `section` and `neighbors`, and SHALL return the provider's text and `details` (including `untrusted`) unchanged. The fetch SHALL be read-only: it reads the existing git index and cached comments and SHALL NOT refresh commits, sync the forge or fetch comments; only `context_search` over `git` refreshes.

#### Scenario: Git ref
- **WHEN** the git index already holds `pr/12` and its comments, and `context_get` is called with `scope: "git"` and `ref: "pr/12"`
- **THEN** it returns the same text and `details` as `kb_get` with `scope: "git"` and `path: "pr/12"` over that same indexed snapshot

#### Scenario: Git ref on a cold or stale index
- **WHEN** the git index does not hold the ref yet, or its forge data or comments are due a refresh
- **THEN** `context_get` returns what the existing index holds (kb's not-indexed text for an absent ref, cached comments otherwise) and starts no refresh, sync or comment fetch, while `kb_get` keeps its own refreshing behaviour

### Requirement: context_get uses kb's fetch resolution in the shared worker
`docs` and `lessons` fetches SHALL use kb's shared fetch resolution: an unknown `section` SHALL return kb's section-missing marker with up to 50 heading paths, and a `ref` matching several roots SHALL return kb's candidate list instead of a body. `docs` and `lessons` fetches and `docs` neighbour reads SHALL run in kb's shared query worker under the worker-only rule, and `context_get` SHALL return the `context_search` outcome union, rendered untagged.

#### Scenario: Unknown section
- **WHEN** `context_get` is called with a lesson path and a `section` that the file does not contain
- **THEN** it returns kb's section-missing marker and the file's heading paths, as `kb_get` does for a docs file

#### Scenario: Ambiguous lesson path
- **WHEN** `context_get` is called with `scope: "lessons"` and a relative path present under both `lessons:project` and `lessons:global`
- **THEN** it returns kb's candidate list with `details.found` false and the candidate count

#### Scenario: Neighbours run in the shared query worker
- **WHEN** `context_get` is called with a docs `ref` and `neighbors: 1`, and again with a `section` and `neighbors: 2`
- **THEN** each graph read is posted to the shared query worker as a `fetch` op on the docs database, worker-only
- **AND** no graph read runs on the session thread for these calls
- **AND** the neighbours equal those `kb_neighbors` returns for the same node and depth

### Requirement: The kb tools stay unchanged in this phase
kb-extension SHALL keep `kb_search`, `kb_get`, `kb_neighbors` and `kb_guard_pause` registered, active, declared to the model, and unchanged in description, parameters and behaviour, whatever the context manager's state. The context manager SHALL NOT hide them in this phase.

#### Scenario: Old call in an active session
- **WHEN** the context manager is active and the model calls `kb_search`
- **THEN** the call executes and returns the same result as with the context manager disabled

### Requirement: A contract test pins the cutover hiding mechanism
A contract test on the repo's pi floor SHALL cover the cutover mechanism (`hiddenDeclarations` for `kb_search`, `kb_get`, `kb_neighbors` and `kb_guard_pause`): the hidden names leave the request's tool declarations and the system prompt's `<tools>` and `<rules>`, the persisted transcript still declares them, and direct calls to each of the four execute.

#### Scenario: Hidden declarations stay callable (cutover premise)
- **WHEN** a test tool's `prepareLoadout` returns `hiddenDeclarations` for `kb_search`, `kb_get`, `kb_neighbors` and `kb_guard_pause` in a real pi session
- **THEN** none of the four names is in the request's system-message `toolsAdded` delta, the system prompt's `<tools>` section or a `<rules>` guideline
- **AND** the persisted system message still declares all four
- **AND** direct model calls to `kb_search`, `kb_get` and `kb_neighbors` return the same results as when declared
- **AND** a direct model call to `kb_guard_pause` executes and the guard stays silent for the paused turns
