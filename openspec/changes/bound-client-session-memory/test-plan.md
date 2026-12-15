# Test Plan — bound-client-session-memory

Stage: design   Generated: 2026-12-15

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | session-replay-persistence: drop superseded snapshots / "keeps only its last snapshot of each run" | EP | L1 | automated | `message_start`, 500 text `message_update` for assistant M | `collapseSnapshotRuns` at M's `message_end` | output = `message_start`, update #500, `message_end`; same object references |
| E2 | "snapshot before a mid-message tool start survives" | state-transition | L1 | automated | M: 3 text updates, `tool_execution_start`, `tool_execution_end`, 4 text updates, `message_end` | collapse at `message_end` | kept: update #3, tool start, tool end, update #7, `message_end`; updates #1, #2, #4-#6 removed |
| E3 | "Thinking updates survive" | decision-table (update kind × neighbour) | L1 | automated | M: text1, `thinking_start`, `thinking_delta`×3, `thinking_end`, text2, text3, `message_end` | collapse at `message_end` | text1 removed (next non-thinking is text2); all 5 thinking updates kept in order; text2 removed; text3 kept |
| E4 | requirement scope: assistant `message_end` only | EP | L1 | automated | text updates followed by a `message_end` whose `data.message.role` is `custom`, `user` or `toolResult` | collapse call per role | output identical to input (same length, same refs) |
| E5 | range starts after the previous `message_end` | BVA | L1 | automated | `state-replay`-shaped stream: assistant A update, A `message_end`, assistant B updates ×3, B `message_end`, no assistant `message_start` | collapse at B's end | A's update kept untouched; B keeps only its last update |
| E6 | "rehydrated collapsed buffer yields the same chat" (contentless end) | EP | L1 | automated | M: text updates "a", "ab", "abc"; `message_end` with `data.message` lacking `content` | collapse, then reduce with `event-reducer` | `SessionState` deep-equals reduction of raw stream; assistant row text "abc" |
| E7 | helper boundary inputs | BVA | L1 | automated | (a) empty array; (b) `message_end` as only event; (c) range with 1 text update; (d) range with no updates | collapse | returns input unchanged, no throw |
| E8 | helper purity + accessor | EP | L1 | automated | frozen input arrays of `{seq,event}` and of bare `DashboardEvent` | collapse with the matching accessor | input not mutated (still frozen, same length); output types preserved; kept seqs unchanged |
| E9 | reduce-equivalence across real orders | equivalence over corpus | L1 | automated | every stream in `packages/server/src/__tests__/fixtures/replay-streams.ts` (incl. tool-start-before-end at `:96`, `:177`) + hand-built windowed stream starting mid-message | collapse at every assistant `message_end`, reduce raw vs collapsed | `SessionState` deep-equal for every stream; test fails if the pre-tool snapshot is dropped |
| E10 | persister: live `message_end` collapses | state-transition | L1 | automated | descended buffer seq 1..502 (start, 500 updates, end arriving live) | `record(..., "live")` of the end | buffer length 3; max seq 502; next flush persists entry with `maxSeq` 502 |
| E11 | "A message end from a delta replay collapses too" | state-transition | L1 | automated | buffer with 300 live text updates of M; reconnect | `record(batch with M's message_end, "replay")` | only M's last adjacent update remains |
| E12 | batch with two finalised messages | decision-table | L1 | automated | replay batch: A updates×5, A end, B updates×5, B end | one `record()` call | A and B each keep their last update; order and seqs preserved |
| E13 | "A still-streaming message is untouched" | state-transition | L1 | automated | buffer with 50 text updates of M, no end | `record()` of a `tool_execution_update` from another source and of a non-assistant `message_end` | all 50 updates still present |
| E14 | design D2: `seed()` is not collapsed | EP | L1 | automated | seed payload containing adjacent text updates | `seed()` then `flush()` | persisted payload equals the seeded payload exactly |
| E15 | "rehydrated collapsed buffer yields the same chat" | equivalence | L1 | automated | live stream with contentless end and a mid-message tool start, recorded through persister, flushed to fake cache | `rehydrateSession` from the cache | rebuilt `SessionState` deep-equals reduction of the raw stream |
| E16 | plugin store: non-end publish appends | EP | L1 | automated | stored [e1, e2] | `publishSessionEvent(sid, e3)` (text update) | `getSessionEvents` = [e1, e2, e3]; one notify |
| E17 | plugin store: "Publishing a message end collapses that message" | state-transition | L1 | automated | stored start + 20 text updates + 3 thinking updates of M | `publishSessionEvent(sid, M end)` | superseded text updates gone; thinking kept; new frozen reference; exactly one notify |
| E18 | plugin store: batch collapse + empty batch | decision-table | L1 | automated | (a) live updates of M stored; batch with M end; (b) empty batch | `publishSessionEvents` | (a) one notify, only M's last adjacent update left; (b) reference unchanged, zero notifies |
| E19 | plugin store: clear after collapse | state-transition | L1 | automated | collapsed session array | `clearSessionEvents(sid)` | returns `EMPTY_EVENTS`; next publish appends from empty |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | design D3: no `getAll` under limit | threshold (call count) | L1 | automated | fake-indexeddb with 10 entries, `maxEntries` 50 | `put()` → `getAll` calls = 0 | single put |
| P2 | design D3: over-limit eviction without `getAll` | threshold (call count) + order | L1 | automated | 52 entries with increasing `lastAccess`, `maxEntries` 50 | `put()` → `getAll` calls = 0; the 2 oldest (plus the new count) entries deleted; newest 50 remain | single put |
| P3 | proposal acceptance: bounded heap | soak | — | manual-only | Safari tab, one streaming session, `port-local-runtime-fixes` shipped | [judgment: two Web Inspector heap snapshots ~15 min apart; no finalised message retains two adjacent text snapshots; JS heap growth recorded in `measurement.md`] | 15 min |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | design D4: feeder detects replaced prefix | state-convergence | L1 | automated | feeder hook mounted on a session with 10 events, cursor at 10 | publish that collapses 2 updates and appends a team `agent-teams:changed` frame + `message_end` (length stays 10) | the new frame is ingested exactly once (store `ingestFrame` called with it) |
| F2 | dashboard-plugin store consumers: embedded chat view | state-convergence | L1 | automated | `ChatViewPrimitive` mounted, events streamed live for M | collapsing `message_end` publish | rendered `SessionState` deep-equals fold of the raw stream; no duplicate assistant row |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | "Collapsing does not mask a live gap" | fault-injection (dropped frame) | L1 | automated | live frame N+1 dropped | next live seq N+2, then M's `message_end` collapses | buffer non-descended; `flush()` writes nothing |
| X2 | session-replay-persistence: contaminated buffer stays contaminated | fault-injection (stray live event) | L1 | automated | buffer with only live (non-descended) content incl. adjacent updates | live `message_end` collapses, then `flush()` | entry not persisted; `seed()` afterwards makes it persistable again |

---

## Coverage summary

- Requirements covered: 11/11 delta scenarios + design D2/D3/D4 decisions
- Scenarios by class: edge 19 · perf 3 · frontend 2 · error 2
- Scenarios by level: L1 25 · L2 0 · L3 0
- Scenarios by disposition: automated 25 · manual-only 1

## New infra needed

- none (fake-indexeddb, the replay-stream fixtures and the reducer-equivalence pattern already exist)
