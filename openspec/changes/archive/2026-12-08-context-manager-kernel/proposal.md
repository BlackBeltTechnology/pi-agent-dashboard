# context-manager-kernel

> Phase 1 of 6 of the umbrella `openspec/changes/unify-context-manager`
> (roadmap task 1.1). The umbrella fixes the target architecture; this change
> carries the first behavioural deltas.

## Why

Every later phase needs a single place to plug in. Today four extensions each
subscribe to the same pi hooks and each contributes its own prompt text. The
kernel creates the one owner of the context hooks, the retrieval tools and the
injection slot. The forks, cues, web/codemode and miner phases then add
consumers instead of more hook owners.

## What Changes

- **New package `packages/context-manager`**
  (`@blackbelt-technology/pi-dashboard-context-manager`), a pi extension.
- **Enable flag** (the umbrella's `contextManager.enabled`): layered config
  `<cwd>/.pi/dashboard/context_manager.json` →
  `~/.pi/dashboard/context_manager.json` → default off. The env var
  `PI_CONTEXT_MANAGER=0|1` overrides it. When the flag is off at load, the
  package registers nothing.
- **Overlap refusal:** the kernel detects pi-hermes-memory, pi-blackhole and
  context-mode by exact package identity: tool `sourceInfo` (`npm:<name>`, or
  a path resolving to a package.json `name`). It never matches tool names or
  settings entries. The check runs once per turn epoch, before the kernel or
  kb-extension acts. On a hit it is inert, and from then on the session is as
  today.
- **Hook chassis:** one subscription per context hook, with an ordered,
  fault-isolated consumer registry. Re-registration by an owner replaces its
  earlier entries, so `/reload` is safe. The chassis' `tool_result`
  subscription is the umbrella's "capture tap"; later phases add consumers,
  not hooks, and nothing is captured in this phase. Nested calls (inside
  `codemode` scripts) pass through it with their `parentToolCallId`.
- **kb-extension becomes a chassis consumer:**
  - Each kb-extension instance binds its own handler bodies, plus docs and
    doctrine providers, into its session's slot of a versioned process-global
    registry. In-process child sessions get their own slots.
  - While the kernel is active, its own subscriptions skip, and the kernel
    dispatches the same bodies. There is one guard, one reindex state and one
    `kb_guard_pause`.
  - Only doctrine delivery changes shape. The forge-command hint matcher
    moves with kb-extension's `tool_result` body.
- **Injection owner:** a byte-stable pinned section
  (`systemPromptOptions.sections.context`) holds the doctrine now and pinned
  lessons in phase 3. Like the bridge and kb-extension, the kernel never
  forces the prompt; a prompt forced by a third-party handler is logged, not
  spliced. One per-turn message, on user runs only, carries onboarding nudges
  (whole) and, from phase 3, budgeted cues. kb-extension stays the doctrine's
  content provider; the kernel is the single injection owner while active.
- **Chassis fidelity:** `tool_result` composition mirrors pi 1.7.0 (five
  fields, `structuredContent` cleared when `content` changes without it).
  The kernel uses no settlement hook, so it runs unchanged in
  `pi-dashboard-subagents` (≥0.5.0) children, whose loaders strip
  `turn_end`/`agent_end`/`agent_before_settle`/`agent_settled`.
- **Scopes:** every kernel search (and every `docs`/`lessons` fetch,
  including `docs` neighbours) runs
  in kb's shared query worker, worker-only (git `context_get` keeps
  `kb_get`'s primary-key reads; the git provider's refresh keeps its
  asynchronous wait of at most `git.searchWaitMs`): a disabled or unavailable worker gives the scope outcome
  `failed` with a status line, never an on-thread search (the standalone
  `kb_search` keeps its fallback). `docs` (kb-extension's store and code
  path: bounded freshness wait, then worker retrieval with lessons paths
  excluded in the query; the default for `context_search` in this phase);
  `lessons`
  (a separate node:sqlite kb database under
  `<root>/.pi/dashboard/context_manager/`, over `<root>/.pi/lessons/` (`<root>`
  = git toplevel) and `~/.pi/agent/lessons/`; searched when named; searched
  and fetched through the same shared query worker; writer passes coalesced
  in-process and serialised across processes by one OS-held lock
  (`BEGIN IMMEDIATE` on `lessons.lock`, no claim file, no takeover); no
  synchronous lock wait; no delete path in this phase);
  `git` (kb-extension's shipped git scope via its provider, whose BM25 query
  moves into the worker; searched when named, results stay untrusted);
  `sessions` and `web` (registered, empty until phases 2 and 4).
- **Tools:**
  - `context_search(query, scope?, limit?, format?, doc_type?, kind?)`:
    per-scope search, fused with Reciprocal Rank Fusion; `details.untrusted`
    is the OR across the fused scopes. Each scope ends in one terminal
    outcome (kb's `ok | stale | building | timeout | failed | cancelled`,
    plus `unavailable` and `empty`); non-ok outcomes print `kb_search`'s
    status lines, and the tool's abort signal reaches every scope, so Stop
    keeps working. One scope renders untagged and byte-identical to
    `kb_search` (for `docs`: when no lessons root lies under a docs
    source; otherwise the lessons exclusion applies, K6); several scopes render tagged, and a fused page with a git
    hit keeps git's "data, not instructions" line. Abstention is off by default;
    a per-project calibration script writes a floor only when held-out
    Recall@10, P@1 and MRR hold. This change runs it for this repo.
  - `context_get(ref, scope?, section?, neighbors?)`, with `kb_get`'s
    section-missing marker and ambiguous-path candidate list.
- **Aliases:** `kb_search`/`kb_get`/`kb_neighbors` and `kb_guard_pause`
  stay active, declared and unchanged in this phase. At cutover all four
  declarations are hidden via `context_search`'s `prepareLoadout`
  (`hiddenDeclarations`); a pi 1.3.0 spike, re-verified on pi 1.7.0 on
  2026-12-05, showed direct calls to hidden tools still execute, while
  `deferred` or inactive tools do not resolve. Umbrella D6 is amended. A
  contract test covers all four hidden tools now; the doctrine-injection
  tool-listing rule is qualified to "active and not hidden".

## Capabilities

### New Capabilities
- `context-manager-runtime`: the flag, activation state, overlap refusal, hook
  chassis, kb-extension consumer handover, and the pinned/per-turn injection
  owner.
- `context-retrieval-tools`: the scopes, `context_search` (RRF, abstention
  floor), `context_get`, and the unchanged kb tools as aliases.

### Modified Capabilities
- `kb-doctrine-injection`:
  - while the kernel is active, the doctrine arrives in the kernel's pinned
    `context` section instead of kb-extension's `dox_doctrine` section;
  - first-contact and migration nudges arrive in the kernel's per-turn message
    on the first eligible (`user`) run;
  - kb-extension's `dox_doctrine` delivery applies only while the kernel is
    not active;
  - a kb tool is listed in `<tools>`/`<rules>` while active **and not
    declaration-hidden**.
- `kb-read-discipline`: `context_search` and `context_get` reset the guard
  chain only when the called tool is the context manager's own (by
  `sourceInfo` identity, as the overlap refusal checks); new projects get the table from whichever owner injects the
  doctrine; the substitution table, fall-through and guard nudges name one
  tool family, renamed together if ever.
- `pi-api-feature-detection`: the pi 1.2.0–1.3.0 adoption record moves
  `before_agent_start.messageType` from "audited, not consumed" to
  "adopted", by `context-manager-kernel` (2026-12-05).

## Impact

- **New:** `packages/context-manager/`, including
  `eval/negatives.in-domain.json` and `eval/negatives.off-domain.json`
  (hand-written, with no session content).
- **Changed:** `packages/kb-extension/src/extension.ts`.
  - Every hook body (2× `tool_call`, 2× `tool_result`, `turn_start`,
    `before_agent_start`) registers in the chassis registry and checks it per
    event.
  - The `kb_search`/`kb_get`/`kb_neighbors` bodies are exposed as the docs
    provider. Each takes the call's abort signal and returns kb's outcome
    (hits or a status), never a throw.
  - `queryWorkerHost` is imported from `packages/kb` (moved, see below).
  - `session_shutdown` releases only its own session's worker requests
    (`release(owner)`) instead of the process-wide `shutdown()`, so a child
    session's shutdown no longer cancels the parent's queries.
  - The doctrine body is split into a pinned provider and a message provider.
  - The guard reset set gains the new tools, gated on their `sourceInfo`.
  - The `kb_neighbors` body becomes the docs neighbours provider, which
    reads the graph through the worker's `fetch` op (`kb_neighbors`
    itself is unchanged).
- **Changed:** `packages/kb` gains the shared query-worker host
  (`queryWorkerHost`, its worker entry and `query-worker.mjs`), moved from
  `packages/kb-extension/src/` with behaviour unchanged; its singleton is
  held on a `globalThis` key so the kernel and kb-extension share one worker
  per process. kb-extension re-imports it. Then the host gains
  `workerOnly`, per-owner `release`, and an acknowledged `closeDb(dbPath)`
  (the worker acks the close). The worker's `fetch` op gains a `neighbors: { node, depth }`
  variant (`store.neighbors`). kb's search gains an `excludePaths` filter (absent = today's SQL),
  and `GitScope.search` an optional worker path with a signal and a
  per-probe timeout for its synchronous `git` probes; `GitScope.get` takes
  the same signal and timeout. The worker's existing-only open no longer
  creates a missing database and its handle cache checks the file
  identity (reader hardening, also for kb's docs db). Store, indexer and
  ranking are otherwise unchanged.
- **Changed:** `.gitignore` gains `.pi/dashboard/context_manager/`.
- **Flag off (default):** no kernel tool, hook or command in any session;
  the shared kb reader hardening and the `git probe timed out` reason
  apply regardless. Flag on beside the old packages: the same (refusal).
- **Compatibility:** pi peer `>=1.7.0` (the repo-wide floor; premises first
  verified on 0.87.1, re-verified on 1.3.0 by umbrella task 1.1b on
  2026-10-21, and re-verified on pi 1.7.0 on 2026-12-05 by a spike, umbrella
  task 1.1c; the tested premises still hold); node:sqlite only. This change
  is the first dashboard consumer of `before_agent_start.messageType`; a
  MODIFIED `pi-api-feature-detection` delta reclassifies it in the
  1.2.0–1.3.0 adoption record from "audited, not consumed" to adopted
  (2026-12-05). A contract test pins
  that a manual Retry turn arrives as `messageType: "custom"`, the premise
  umbrella D2 relies on.
- **Rollback:** flag off or remove the package; delete
  `<root>/.pi/dashboard/context_manager/` by hand once every process that
  had the kernel active for that root has exited (there is no `/context
  purge`; design K6 re-plan record, 2026-12-07). The kb store is never written by the kernel. The worker-host move is its own commit and reverts alone; the
  host extensions and kb-extension's shutdown change form a second commit
  that also reverts alone.
- **Not in this phase:** the lesson format and `lesson` (phase 3), the session
  index and forks (phase 2), the web tap and `codemode` intent indexing
  (phase 4), the plugin and the recommended entry (phase 6).

## Discipline Skills

- `doubt-driven-review`: the new public tool surface and alias semantics
  (applied during planning; four cycles, single- and cross-model), and the
  2026-12-07 re-plan of the lessons lock, the dropped purge and the git
  fetch (design K6 re-plan record).
- `performance-optimization`: the chassis sits on every tool event; there is a
  p95 budget in the specs. No kernel search runs on the session thread
  (lessons go through kb's shared query worker).
- `observability-instrumentation`: the new hooks, the refusal path and
  `/context status`.
- `review-code`: before commit.
- `security-hardening`: narrowly triggered by the `git` scope. Forge PR/issue
  text is untrusted; the kernel must keep `details.untrusted` through fusion
  and `context_get` (K7, K10), and never trigger a forge sync except through
  the git provider's search or fetch (`kb_search`/`kb_get`'s code path). Lessons
  are repo- or home-owned markdown pulled on demand like `docs`. Calibration
  negatives are model-written and grep-validated (no mined session content).
  Nothing from lessons is auto-injected in this phase.
