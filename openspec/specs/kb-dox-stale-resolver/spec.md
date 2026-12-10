# kb-dox-stale-resolver Specification

## Purpose
TBD - created by archiving change redesign-kb-folder-page-and-stale-resolver. Update Purpose after archive.

## Requirements

### Requirement: Stale summary route

The kb plugin SHALL serve the read-only `GET /api/kb/stale-summary?cwd=<abs>` (route tier `observe`, immediate `403` on a cwd refusal). It returns `{ stale, withDiff, noBaseline, agentsFiles, fastModel, subagentsInstalled, subagentLimit, running }`:
- the counts come from the same stale-row set as `kb dox triage`;
- `fastModel` is the model `@fast` resolves to through the `roles.bindings` service (consumed when the request is handled), or `null`;
- `subagentsInstalled` is `true`/`false` for the `@blackbelt-technology/pi-dashboard-subagents` extension, or `null` when the host cannot tell;
- `subagentLimit` is its configured `maxConcurrent` (default 4, where `0` means unlimited);
- `running` is `{ sessionId? }` while a resolver runs, else `null`.

#### Scenario: Summary of a drifted tree
- **GIVEN** a folder whose triage reports 37 stale rows, 36 with a baseline across 14 AGENTS.md files, a resolved fast role, and the subagents extension with `maxConcurrent: 8`
- **WHEN** the client requests the stale summary
- **THEN** the response is `{ stale: 37, withDiff: 36, noBaseline: 1, agentsFiles: 14, fastModel: "<ref>", subagentsInstalled: true, subagentLimit: 8, running: null }`

#### Scenario: Refused folder
- **WHEN** the summary is requested for a folder the cwd admission refuses
- **THEN** the route answers `403 { error: "cwd not allowed" }` immediately and computes nothing

#### Scenario: Roles plugin loaded after kb
- **GIVEN** the roles plugin provides `roles.bindings` at `onReady`, after the kb plugin registered
- **WHEN** the summary is requested
- **THEN** `fastModel` is the resolved model, not `null`

### Requirement: Triage runs in a worker thread with an in-memory summary

Triage for the summary SHALL run counts-only (no diffs), with a 5 s timeout and `GIT_OPTIONAL_LOCKS=0` on every git call, in a worker thread with a 10 s deadline, and never on the server's main thread. On the deadline the worker SHALL be terminated and the route SHALL answer `504`. At most one computation SHALL run per canonical folder; concurrent callers share it. The result SHALL be cached in memory only, never on disk. The cache stays valid while the set of drifted acknowledged targets and the `dox-staleness.json` mtime are unchanged. A failed or timed-out computation SHALL be negative-cached for 60 s.

#### Scenario: Budget exceeded
- **WHEN** triage takes longer than 10 s
- **THEN** the worker is terminated, the route answers `504`, and other dashboard requests are served during the computation

#### Scenario: Event loop stays free
- **WHEN** a stale summary is computing
- **THEN** `GET /api/health` latency p95 stays below 250 ms for the duration

#### Scenario: Shared computation
- **WHEN** three summary requests for the same folder arrive while one computation runs
- **THEN** exactly one worker runs and all three receive its result

#### Scenario: No files written
- **WHEN** summaries and stats are read for a folder
- **THEN** nothing is created or modified under that folder, `.git/index` included

#### Scenario: Failure backoff
- **WHEN** a computation timed out and stats are polled every second for 30 s
- **THEN** no second computation starts for that folder within 60 s

### Requirement: Single-flight resolver spawn

`POST /api/kb/resolve-stale?cwd=<abs>` (route tier `operate`, behind the mutation-origin gate) SHALL do these steps in order:
1. Run cwd admission with hold origin `kb:resolve` and take the canonical folder from it.
2. Atomically check and set the folder's reservation, with no await in between.
3. Refuse without spawning with:
   - `409 { running }` while a reservation or a running resolver exists;
   - `422` when `withDiff` is 0;
   - `412` when no fast role resolves or the subagents extension is not installed.
4. Otherwise spawn one session with:
   - name `KB: resolve <min(withDiff, 50)> stale rows`;
   - `scope.skills` = the bundled skill directory;
   - `pluginRef: { kbStaleResolver: { reservation: <id> } }`;
   - NO initial prompt.
5. When `onSessionResolved` reports the session carrying that reservation, send the constant prompt `/skill:dox-resolve-stale --confirmed` to it with `sendToSession`.

It SHALL answer `{ status: "started", reservation, name }`. No request-supplied text SHALL reach the prompt, name or argv. Every refusal, error and spawn failure SHALL release the reservation. A reservation with no resolved session after 60 s SHALL be released.

#### Scenario: Start a resolver
- **GIVEN** a folder with `withDiff: 36`, a resolved fast role, the subagents extension, and no resolver
- **WHEN** the client posts `resolve-stale`
- **THEN** exactly one session is spawned with name `KB: resolve 36 stale rows`, the bundled skill in `scope.skills` and `pluginRef.kbStaleResolver`
- **AND** once that session resolves, it alone receives `/skill:dox-resolve-stale --confirmed`

#### Scenario: Another spawn in the same folder
- **WHEN** another session spawns in the same folder while the resolver is starting
- **THEN** that session receives no resolver prompt

#### Scenario: Concurrent posts
- **WHEN** two `resolve-stale` posts for the same folder arrive before either spawn resolves
- **THEN** exactly one session is spawned and the other post answers `409`

#### Scenario: Path alias
- **WHEN** a second post names the same folder through a symlink or with a trailing slash
- **THEN** it answers `409`

#### Scenario: Nothing checkable
- **WHEN** `withDiff` is 0
- **THEN** the route answers `422`, spawns nothing and releases the reservation

#### Scenario: Spawn failure releases
- **WHEN** the host spawn returns `{ success: false }`
- **THEN** the route answers an error and a later post for the folder is accepted

### Requirement: A resolver runs until its run settles

A folder's resolver SHALL count as running while either:
- its reservation is not yet resolved; or
- a session in that folder (realpath) carries `pluginRefs.kb.kbStaleResolver`, is connected, and either has persisted status `streaming` or has sent no `agent_settled` since the resolver prompt. `agent_end` alone does not end a run. Once the run settled in this process, later `streaming` of that session SHALL NOT count.

The session id SHALL be matched to the reservation through `onSessionResolved` and the ref's `reservation`. When the run settles or the session ends:
- the folder SHALL accept a new resolver;
- its summary SHALL be recomputed;
- a KB reindex job SHALL start for the folder.

#### Scenario: Retried attempt keeps the lock
- **GIVEN** a resolver attempt failed with `agent_end` and pi is retrying
- **WHEN** the client posts `resolve-stale`
- **THEN** the route answers `409`

#### Scenario: Finished resolver frees the folder
- **GIVEN** a resolver session sent `agent_settled` and stays open for review, idle
- **WHEN** the client posts `resolve-stale`
- **THEN** a new resolver may start (no `409`)

#### Scenario: Restart while running
- **GIVEN** a resolver session is connected with persisted status `streaming` when the server restarts
- **WHEN** the client posts `resolve-stale`
- **THEN** the route answers `409` with that session's id

#### Scenario: Dead resolver does not lock
- **GIVEN** a persisted resolver session whose process is no longer connected
- **WHEN** the client posts `resolve-stale`
- **THEN** a new resolver may start

### Requirement: Confirm before resolving

Activating a stale-count control SHALL open a confirm dialog (`ui:dialog`, `kb-resolve-dialog`) titled `Resolve <stale> stale rows?`. The dialog SHALL state:
- the folder;
- the rows to check (at most 50 per run, with the remainder shown as "N more - run again") and the rows left stale;
- the fast role through the runtime `RoleRef`;
- the parallelism: 8 when `subagentLimit` is 0 (unlimited), else `min(8, subagentLimit)`, with read-only agents;
- that rows are marked current only when confirmed or rewritten;
- that nothing is committed.

When `subagentLimit` is between 1 and 7, the dialog SHALL show a link to Subagent settings. Warning text SHALL sit on a severity background. Cancel SHALL have initial focus and Escape SHALL close it. No session SHALL spawn before **Start session** (`kb-resolve-start`) is activated.

#### Scenario: Confirm states the plan
- **GIVEN** the summary `{ stale: 37, withDiff: 36, noBaseline: 1, agentsFiles: 14, fastModel: "anthropic/claude-haiku-5-5", subagentLimit: 8 }`
- **WHEN** the dialog opens
- **THEN** it shows "36 in 14 AGENTS.md files", "1 without a recorded version - left stale for you to check", a `RoleRef` for `fast`, "8 agents at a time" and that nothing is committed

#### Scenario: Low subagent limit
- **GIVEN** `subagentLimit: 4`
- **THEN** the parallel fact reads "4 agents at a time" with a link to raise the limit in Subagent settings

#### Scenario: Unlimited subagents
- **GIVEN** `subagentLimit: 0`
- **THEN** the parallel fact reads "8 agents at a time" and shows no link

#### Scenario: Cancel spawns nothing
- **WHEN** the user presses Cancel or Escape
- **THEN** the dialog closes and no `resolve-stale` request is sent

### Requirement: Start session is disabled with a reason

Start session SHALL be disabled, with the reason shown, while any of these holds:
- the summary is loading ("Counting…");
- the summary failed (an error with **Retry**);
- `fastModel` is `null` (link to `/settings/default-model`);
- `withDiff` is 0;
- `subagentsInstalled` is `false` ("Needs the pi-dashboard-subagents extension", link to Add-ons; `null` only shows a warning);
- the shell is not `connected`.

#### Scenario: Loading
- **WHEN** the summary has not answered
- **THEN** the facts read "Counting…" and Start session is disabled

#### Scenario: Summary failed
- **WHEN** the summary answers `504`
- **THEN** the dialog shows an error with Retry and Start session stays disabled

#### Scenario: No fast role
- **WHEN** `fastModel` is `null`
- **THEN** Start session is disabled and the link navigates to `/settings/default-model`

#### Scenario: Subagents missing
- **WHEN** `subagentsInstalled` is false
- **THEN** Start session is disabled and the dialog names the missing extension

#### Scenario: Offline
- **WHEN** the shell connection is not `connected`
- **THEN** Start session is disabled and an alert says to reconnect

### Requirement: The resolver session is visible without taking focus

After a successful start, the client SHALL close the dialog and SHALL NOT navigate. A client-side tracker that outlives the starting component SHALL poll `/api/kb/stats` every 1 s for up to 30 s until `resolver.sessionId` is known, then raise a host toast (`useShellToast`) `Started "<name>"` with an **Open** action that navigates to that session. The toast stays until it is acted on or dismissed. If no id arrives within 30 s, the toast SHALL have no action and SHALL say the session will appear in the folder's sessions. Sessions SHALL never be matched by name.

#### Scenario: Start keeps the user in place
- **WHEN** the user activates Start session and the session registers within 30 s
- **THEN** the dialog closes, the current view does not change, the session `KB: resolve 36 stale rows` appears in the folder's sessions, and a toast with Open is shown on desktop and on phone

#### Scenario: Open from the toast
- **WHEN** the user activates Open
- **THEN** the app shows that session and the toast closes

#### Scenario: Navigating away keeps the toast
- **WHEN** the user leaves Folder settings right after Start session
- **THEN** the toast with Open still appears once the session id is known

#### Scenario: Slow registration
- **WHEN** no session id is known after 30 s
- **THEN** a toast without an action says the session will appear in the folder's sessions

### Requirement: Stale-count controls follow the running resolver

The worktree card's `kb-stale-resolve` button and the Knowledge base page's Stale rows action SHALL follow `/api/kb/stats` `resolver`. While it is running they SHALL render whatever the stale count, with a spinner. Until `resolver.sessionId` is known they are disabled and read "Starting…". After that, their accessible name is `Resolving stale rows - open the session`, and activation shows the running session instead of opening the dialog. The sidebar pill SHALL offer no resolve action: the pill opens the Knowledge base page.

#### Scenario: Click while running opens it
- **GIVEN** stats report `resolver: { running: true, sessionId: "s-kb" }`
- **WHEN** the user activates the card's stale-count control
- **THEN** no dialog opens and the app shows session `s-kb`

#### Scenario: Count drops to zero mid-run
- **GIVEN** a running resolver already acked every row, so stats report `staleCount: 0`
- **THEN** the card button and the page action still render with the spinner until the run settles

#### Scenario: Sidebar route to resolve
- **WHEN** the user activates the sidebar KB pill of a folder with `staleCount: 37`
- **THEN** the Knowledge base page opens and its Stale rows item offers Resolve…

### Requirement: dox-resolve-stale skill judges in parallel and writes only through the CLI

The `dox-resolve-stale` skill SHALL be bundled with the kb plugin and loaded per spawn through `scope.skills`. It SHALL run these steps:
1. Run `kb dox triage --json` and set aside rows without a baseline.
2. Judge the remaining rows with `Agent` subagents of type `Explore` on `model: "@fast"`:
   - at most `min(8, maxConcurrent)` in flight and at most 5 rows each;
   - each prompt instructs the judge not to modify files and to answer with JSON only;
   - a failed batch is retried once.
3. Pass the decisions to the bundled `kb-resolve.mjs resolve --decisions <file> --write --json` (the kb `resolveDecisions` API).

The skill SHALL judge at most 50 rows with a baseline per run, in triage order; the rest SHALL be reported as deferred and stay stale.

Judge prompts SHALL present diffs and purposes as data, not instructions. The skill SHALL locate its CLI script relative to its own directory.

The skill SHALL make no other write to an AGENTS.md or `dox-staleness.json`: no write or edit tool, no shell redirection. It SHALL post a summary (rewritten, kept, unchanged, skipped with reasons, left stale, and `git diff --stat -- '*AGENTS*.md'`). It SHALL NOT commit, stage or push. Without `--confirmed` it SHALL ask before judging.

#### Scenario: Parallelism cap
- **GIVEN** `maxConcurrent: 8` (or `0`) and 12 batches
- **THEN** no more than 8 judges run at the same time

#### Scenario: Per-run cap
- **GIVEN** 120 stale rows with a baseline
- **WHEN** the resolver runs
- **THEN** exactly 50 rows are judged, the session is named `KB: resolve 50 stale rows`, and the summary reports 70 deferred rows that stay stale

#### Scenario: Failed judge
- **WHEN** a judge errors twice for the same batch
- **THEN** its rows are reported as skipped and stay stale, and the other batches still apply

#### Scenario: Mixed verdicts
- **GIVEN** 36 rows with baselines, where judges return 30 KEEP, 5 REWRITE and 1 REWRITE without `purpose`
- **WHEN** the skill finishes
- **THEN** 5 rows are rewritten, only targets whose every stale row was resolved are acked, and the malformed row and the no-baseline row stay stale
- **AND** `git status` shows modified AGENTS.md files and no new commit

#### Scenario: Stale count converges
- **GIVEN** the scenario "Mixed verdicts" completed and the resolver's turn ended
- **WHEN** the folder's stats are next read after the summary recompute
- **THEN** `staleCount` equals 2
