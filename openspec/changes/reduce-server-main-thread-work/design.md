# Design

## Context

See `proposal.md` for measurements. Code facts that constrain the approach:

- `ctx.onEvent` (automation `index.ts`) debounces 15 s, then calls `engine.refresh()` and `attachWatchers()`. `refresh()` scans every scope and calls `scheduler.armAll`, which disposes and re-arms every trigger.
- That periodic re-arm repairs state: a `file` trigger whose folder was missing or recreated gets a new watch; its `seen` set resets; cron delays are recomputed from wall-clock time.
- `reapScopeFromDisk` calls `listRuns` (every `run.json`, sequential), then `readChildRuns` for each parent. A scope has one run-store fs permit, so the sweep competes with listings and writes.
- The session-load worker pool already serves hydration and `/api/session-diff`. On worker timeout or crash it re-runs the job on the main thread.

Callers of whole-transcript reads:

| Caller | Where it runs | This change |
|---|---|---|
| Hydration, `/api/session-diff` | Worker | none |
| `findSessionToolCallPayload` (session-change route) | Main | move |
| `findSessionCustomEntry` (entry route) | Main | move |
| `createBranchedSessionFile` (fork) | Main | stays |
| `extractSessionStats`, boot scan | Main, before listen | stays |
| `extractSessionStats`, discovery seed | Main, only sidecar-less transcripts | stays |

## Goals / Non-Goals

**Goals:** less log noise and disk I/O; no main-thread parse for the two lookup routes; enough data to attribute slow turns.

**Non-Goals:** see `proposal.md`. No change to arming behaviour, HTTP responses, or on-disk formats.

## Decisions

- **Log dedupe, not re-arm gating:** `armAll` keeps dispose-and-re-arm, keeps a per-automation state signature (armed, disabled, failed, plus config) for logging, and returns whether anything changed; `refresh()` logs its summary only on a change or a different summary text.
- **Settled cache in memory:** per scope, the ids of occurrences whose record and every listed child were read and are not `running`; the sweep lists run directories, forgets vanished ids, and reads only the rest. Rejected: persisted index (new format to keep consistent), `stat` per record (same operation count).
- **Cache is safe across restarts:** it starts empty, so orphans left by an earlier process are always read; live runs are reaped by the in-memory pass; a failed terminal write leaves `running` on disk, so it never settles.
- **Reuse the load worker:** add a lookup request that runs the existing `find*` functions, so results match by construction. Rejected: streaming scan on the main thread (would reimplement branch resolution).
- **One lookup at a time:** concurrent requests queue, keeping peak parse memory at today's level instead of one copy per pool slot.
- **Attribute before fixing:** extend the slow-turn warning with `process.threadCpuUsage` time (Node 26 per `engines`) and per-step wall time. CPU far below wall means waiting or suspension, not computation.

```mermaid
flowchart LR
  R[Lookup route] --> G[Owner gate and id check]
  G --> Q[One-at-a-time queue]
  Q --> P{Load pool}
  P -->|worker| W[Read, parse, find]
  P -->|"disposed, worker off, timeout or crash"| M[Same function on main thread]
  W --> S[Payload or not found]
  M --> S
```

## Seams under test

- `createScheduler` with injected `log`/`warn`: catches repeated or missing lines and lost re-arm; misses real `fs.watch` behaviour.
- `createEngine().refresh()`: catches summary dedupe; misses the plugin's event debounce.
- `engine.reapStaleRuns()` over a temp scope: catches wrong skips; misses cloud-storage latency.
- `loadAndReplay(request)`: catches result parity; misses thread transfer.
- Session routes with injected `loadWorkerPool`: catches dispatch, status codes, gate order, queueing; misses real heap use.
- `createDirectoryService` with `perTurnWarnMs`: catches warning content; misses production stall causes.

## Risks / Trade-offs

- [A sync tool or person flips a finished record back to `running`] → not seen until restart; acceptable, the engine never does this.
- [Lookup waits behind hydration jobs] → higher latency for one click instead of a stalled server.
- [Worker fails on a huge transcript and the pool parses it on the main thread] → same cost as today; unchanged.
- [Worker clones a large payload back] → only the matched payload crosses, not the transcript.
- [The process RSS still spikes during a parse] → the allocation leaves the main isolate's heap; it does not disappear.
- [Neither lookup route applies the local-origin check that `/api/session-diff` applies] → pre-existing, unchanged here; needs its own change.

## Migration Plan

- **Compatibility:** same requests, responses, status codes, and `run.json` format. `armAll` gains a return value; existing callers may ignore it.
- **Migration:** none. No stored data changes; the caches live in memory.
- **Deploy:** server restart.
- **Rollback:** revert the commit and restart. `sessions.useLoadWorker: false` returns lookups (and hydration) to the main thread without a revert.

## Open Questions

- **What blocks the `openspec-poll` turns?** Not established. Known: offline, the `stat` and `fs.watch` calls these turns make cost under 20 ms cold and about 2 ms warm across 31 directories, so those calls alone do not explain the durations; JSON serialisation, group-key computation, GC, and process suspension were not measured. 64% of `slow turn` lines follow a gateway `heartbeat timeout` line within 5 lines (4% for random lines). This is a correlation and may mean the whole process stalled; it is not a cause. Task group 4 profiles it.
- **Remote heap exhaustion:** cause unknown. A heap snapshot is written on the next occurrence.
