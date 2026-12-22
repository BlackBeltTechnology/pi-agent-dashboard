# Test Plan — add-kb-scope-registry

Stage: design   Generated: 2026-12-22

All observables are literals from the spec or design. `fake bus` is a real event emitter behind a fake `pi`. `never settles` is a provider whose promise stays pending; time is driven by fake timers.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Scope names are validated | BVA | L1 | automated | names of 1, 32, 0 and 33 characters; `1a`, `My Tickets`, `Tickets`; `docs`, `git`, `lessons`, `sessions`, `web` | provider check | accepted for 1 and 32 characters; every other one refused with a reason that names the rule |
| E2 | Refused contributions are logged and isolated | EP | L1 | automated | contract `2`; owner `""` and `" "`; description empty, 200 and 201 characters, with `\n`, with `\r`; no `search`; `get: null`; `get: "x"`; `get: undefined` | provider check | accepted only for the 200-character description and `get: undefined`; all others refused |
| E3 | Modules contribute scopes / late contribution | state-transition | L1 | automated | a probe kept by a contributor after `emit` returned | `probe.add(valid provider)` | returns `false`; the scope table is unchanged |
| E4 | Modules contribute scopes / stays silent | EP | L1 | automated | `offer` that answers only for cwd `/a` | probe with cwd `/a`, then `/b` | one provider, then none |
| E5 | Modules contribute scopes | EP | L1 | automated | `pi` without `events`; `events.on` returning nothing | `contributeKbScope`, then its returned function, then a probe | no throw; after unsubscribing `offer` is not called |
| E6 | No contributor installed | characterization | L1 | automated | built-in outcomes recorded before the refactoring: ok, cancelled, empty query, building, stale, timeout, failed, git disabled, not a git repository, worker off; condensed and json | the same calls after the refactoring | definitions, text and details equal the recordings |
| E7 | Declared to the model / order | decision-table | L1 | automated | `tickets` and `notes` contributed in both load orders | `before_agent_start` | both definitions equal; `scope` is `docs, git, notes, tickets`; one description line for each contributed scope |
| E8 | Declared to the model / no contributor | state-transition | L1 | automated | fake bus without listeners; three runs | `before_agent_start` three times | `registerTool` was called once per tool in total |
| E9 | Declared to the model / removed again | state-transition | L1 | automated | `tickets` with `get` declared in run 1, silent in run 2 | second `before_agent_start` | both tools are back to the recorded definitions |
| E10 | Scope without fetch | decision-table | L1 | automated | `notes` without `get`; before and after its declaration | `kb_get.execute({path: "x", scope: "notes"})` | `(scope "notes" unavailable)`; no index pass starts; `kb_get` was not re-registered |
| E11 | One owner serves a scope name | decision-table | L1 | automated | owners `b` and `a` offer `tickets` in both orders | search | `a` is called, `b` is not; one log line contains `a` and `b` |
| E12 | One owner / stops answering | state-transition | L1 | automated | declared for `a`; then only `b` answers | search in the same run, then the next run | first `(scope "tickets" unavailable)` and `b` not called; after the next run `b` serves it, also when the definition text did not change |
| E13 | One owner / loaded twice | EP | L1 | automated | owner `a` offers `tickets` twice in every probe; three probes | search | a result is returned; exactly one duplicate log line |
| E14 | Dispatched to one provider / no docs work | EP | L1 | automated | project without a docs index | `kb_search` with `scope: "tickets"` | no index file and no index pass; no git process; no fetch |
| E15 | Providers receive normalised arguments | BVA | L1 | automated | limit absent, `0`, `1`, `100`, `5000`, `"x"`; format `json` and `JSON`; `kind: "pr"`; `doc_type: "agents"` | search | provider sees limits 10, 1, 1, 100, 100, 10; formats `json` and `condensed`; its arguments have only `query`, `limit`, `format`; `timeoutMs` equals `KB_QUERY_TIMEOUT_MS` |
| E16 | Providers / empty query | EP | L1 | automated | query `"  "`, condensed and json | search | `(no query)` and `[]`; details `{hits: 0}`; provider not called |
| E17 | Untrusted by default | decision-table | L1 | automated | `trusted` absent, `"true"`, `true`; provider details `{untrusted: false, failed: true, n: 1}` | search with outcome ok | flag and data line for the first two, neither for `true`; `n: 1` kept; no `failed` flag |
| E18 | Untrusted / JSON and stale | decision-table | L1 | automated | indented JSON array with a trailing line break; outcome ok and stale | json search | last line parses to the array; line order is stale line, data line, array |
| E19 | Refusals per session | state-transition | L1 | automated | one invalid provider, two sessions in one process, three probes each | probes | exactly two log lines, one for each session |
| E20 | Undeclared name | EP | L1 | automated | `scope: "nope"` that nobody offers, passed directly to `execute` | search | same result as a docs search |

### Performance

None. The spec sets no budget: a probe is one synchronous event per run and per contributed call.

### Frontend-quirk

None. The change has no rendered UI.

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | A failing scope is contained | fault-injection (abort) | L1 | automated | provider throws at once, rejects, or reports `failed`, with `secret-path` in text and details | condensed and json search | `(scope "tickets" failed)`, for json followed by `[]`; `failed: true`; `secret-path` is not in text or details, but in the log; a docs search afterwards works |
| X2 | Failing scope / nonsense | EP | L1 | automated | resolves with `undefined`, `null`, `text: 5`, outcome `"great"`; for json `"{}"` and `"x"` | search | `(scope "tickets" failed)` each time |
| X3 | Failing scope / unavailable in JSON | decision-table | L1 | automated | outcome `unavailable` with plain text | json search | `(scope "tickets" unavailable)`, then `[]` |
| X4 | Deadline | fault-injection (delay) | L1 | automated | provider never settles and ignores its signal; `KB_QUERY_TIMEOUT_MS=1000` | clock advanced by 999 ms, then 1 ms | pending at 999 ms; at 1000 ms `(scope "tickets" timed out after 1s)` and `timedOut: true` |
| X5 | Cancellation | fault-injection (abort) | L1 | automated | provider never settles | caller aborts | `(cancelled — no results retrieved)`, `aborted: true`, with the provider still pending |
| X6 | Provider fails because it was cancelled | race | L1 | automated | provider rejects synchronously in its abort listener; after a stop, and after the deadline | search | cancellation line, and timeout line; never the failed line |
| X7 | Rejection after the deadline | race | L1 | automated | provider rejects 500 ms after the deadline | clock advanced further | no unhandled rejection; the error text is logged; no timer or abort listener remains |
| X8 | One contributor fails to answer | fault-injection (abort) | L1 | automated | first `offer` throws, second is valid; separately, `emit` itself throws at call time | run, then search | second scope works; with the throwing `emit` the unavailable line is returned; both logged |
| X9 | Two different errors | EP | L1 | automated | two calls failing with texts `e1` and `e2` | search twice | the log contains both |
| X10 | Fault in the probe step | fault-injection (abort) | L1 | automated | `setActiveTools` throws | `before_agent_start` | the doctrine section is still returned as in the unmodified handler |

### Agent session

Real pi agent sessions with a stub model; run in vitest.

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| S1 | Modules contribute scopes / load order | decision-table | L1 | automated | contributor loaded before and after kb-extension | first run; the model calls `kb_search` with `scope: "tickets"` | the provider's text is in the tool result in both orders |
| S2 | Child session | state-transition | L1 | automated | session created without `bindExtensions` | first run | the definition sent to the model contains `tickets`; the call succeeds |
| S3 | Inactive tool stays inactive | decision-table | L1 | automated | `kb_search` deactivated; session with and without a tool allowlist containing it | first run | the active tool list equals the one before the run |
| S4 | Sessions do not share contributions | state-transition | L1 | automated | two sessions in one process, contributor only in the first | one run each | `tickets` is declared only in the first |
| S5 | Context manager active | decision-table | L1 | automated | context manager on, off, and loaded in both orders | first run | kb tool definitions are equal in all cases and contain `tickets` |

## Coverage summary

- Requirements covered: 11/11 of `kb-scope-registry`; the MODIFIED requirements are covered by E6, E14 and E15
- Scenarios by class: edge 20 · perf 0 · frontend 0 · error 10 · agent session 5
- Scenarios by level: L1 35 · L2 0 · L3 0
- Scenarios by disposition: automated 35 · manual-only 0

## New infra needed

- none. `packages/context-manager/src/__tests__/helpers/fake-pi.ts` must learn `pi.events` (task 3.1).
