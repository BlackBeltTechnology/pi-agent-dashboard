# Design

## Context

See proposal.md - Why. Relevant current state:

- The only client consumer of `message_update` is the core reducer (`packages/client/src/lib/chat/event-reducer.ts:2252`); plugin reducer slices and plugin consumers do not read it (checked by grep across `packages/*/src` outside server and extension).
- The reducer reads non-thinking updates as snapshots: each one overwrites `streamingText` from `data.message.content` (`:2291-2304`), unless `streamingTextFlushed` is set. Thinking updates (`assistantMessageEvent.type` starting with `thinking`, the server's predicate `replay-compaction.ts:51-54`) never read `streamingText`; `thinking_delta` appends `assistantEvent.delta` (`:2263`), so every thinking update matters.
- `streamingText` is read by non-update events: `tool_execution_start` flushes it into a `flush-<toolCallId>` row and sets `streamingTextFlushed`, which can happen BEFORE `message_end` in the same message (`event-reducer` spec, ask_user flow; fixture `replay-streams.ts:96`); `message_end` falls back to it when it carries no content (`:874`, `:2434`).
- Assistant updates from `state-replay.ts:151-173` have no assistant `message_start`. Windowed replays may start mid-message (`on-demand-session-replay`).
- Full-sweep replays go through `seed()`, not `record()` (`useMessageHandler.ts:1520-1525`). They are already compacted by the server, which collapses superseded snapshots.
- The client keeps two per-session event arrays with no limit: `replay-persist.ts` `buffers` (`CachedEvent { seq, event }`) and the plugin-runtime `session-events-store.ts` (`DashboardEvent[]`).
- `replay-cache.ts:257-268` `evictIfNeeded` runs on every `put()` and `getAll()`s every entry (up to 50 × the 5 MB cap) just to sort by `lastAccess`.
- Thinking updates are forwarded per token and currently carry `data.message` and `assistantMessageEvent.partial`. `port-local-runtime-fixes` strips both at the server store (a declared blocker).

## Goals / Non-Goals

**Goals:**
- Per-session client memory grows with finalised chat content: at most one non-thinking snapshot per finalised message, plus the thinking deltas.
- Reduce-equivalence: the reducer builds the same `SessionState` from the trimmed stream as from the raw one.

**Non-Goals:**
- Matching the server's replay compaction event-for-event. The server rule drops more; the client rule is local to one message and needs no cross-message state.
- Bounding the number of retained sessions (deferred; see proposal).

## Decisions

### D1. Collapse runs of adjacent text snapshots at each message end (durable)

Context: two earlier designs failed doubt review. Reusing the server's `compactEventsForReplay` incrementally is not equivalent to whole-window use. A keep-last-per-message rule broke the mid-message tool-start flush and the no-`message_start` replay shape.

Choice: a pure helper in `packages/shared` (`collapseSnapshotRuns`). When an assistant `message_end` is appended, it looks at the events between the previous `message_end` (or the array start) and this one. It removes a non-thinking `message_update` only when the next non-thinking event after it is also a non-thinking `message_update`; thinking updates are skipped over, not treated as breaks. Any other event (`tool_execution_start`, interactive UI, `message_start`, `message_end`) ends a run, so the snapshot before it is kept. Thinking is detected with the server's predicate. The helper keeps no state across calls and is generic over an accessor (`(item) => DashboardEvent`), so the persister (`CachedEvent`) and the plugin store (`DashboardEvent`) share it without wrapping.

Why equivalent: a removed snapshot is followed, before any event that reads `streamingText`, by another snapshot that overwrites it under the same `streamingTextFlushed` value. That flag changes only on non-update events, which end the run. Thinking updates read only their own fields. This is the server's adjacent-collapse rule (`replay-stream-compaction`, "Adjacent full text snapshots collapse…"), relaxed to skip over thinking updates and to accept mixed content. Both are safe because the reducer extracts the text parts the same way for every snapshot.

Rejected:
- Server rule applied segmentally or to the whole array: not equivalent, or O(history) (cycle 2).
- Keep only the last snapshot per message: drops the pre-tool flush snapshot (cycle 3).
- Collapsing on every update instead of at `message_end`: bounds a single long message too, but forces a full refold of the embedded chat view every 50 ms (D4).

### D2. Collapse runs inside the existing append paths

`replay-persist.ts` `record()` keeps its per-event logic unchanged (`:98-128`). After the loop, for each assistant `message_end` appended in this call, live or replay, in order, it collapses that range. The `message_end` itself is never removed, so the highest seq, and therefore the gap check on the next frame, is unchanged. `seed()` is not trimmed: its payload is a server full-sweep replay, already compacted. `publishSessionEvent` and `publishSessionEvents` collapse the same way before freezing the new array; there is still one notify per call.

### D3. Evict without loading every payload at once

`evictIfNeeded` calls `count()`. Only when the count is over `maxEntries` does it walk `openCursor()`, keeping just `{ sessionId, lastAccess }` from each value. Each value is still cloned in full, but one at a time and released, so the transient peak is about one payload plus whatever GC has not yet freed, not all 50 at once. A key-only walk would need a `lastAccess` index and a version upgrade; rejected for now because of the blocked-upgrade and rollback risks found in review. No schema or version change.

### D4. Plugin consumers must detect a replaced prefix

A trimmed plugin array is a new reference whose later entries shift. `useFoldedSessionState` already refolds from scratch when the old array is not a prefix. That costs one full re-reduce per finalised message, only while an embedded chat view is mounted (see Risks). `teams-feeder.tsx:64` resets only on a shorter array; it changes to also reset when `events[cursor.length - 1]` is no longer the event it last saw.

## Seams under test

- `collapseSnapshotRuns` (shared, new): catches run and range errors; misses store wiring.
- Reduce-equivalence over `packages/server/src/__tests__/fixtures/replay-streams.ts` (including the tool-start-before-`message_end` fixtures at `:96` and `:177`) plus hand-built streams (contentless `message_end`, text then `message_end` then `tool_execution_start`, interleaved thinking with `thinking_start`/`thinking_end`, `state-replay` shape without assistant `message_start`, windowed replay starting mid-message): reduces raw and trimmed with the real reducer and asserts equal `SessionState`. A new test next to `replay-compaction-equivalence.test.ts`, reusing its reducer import.
- `createReplayPersister(...).record/flush` with a fake cache: catches trimming on live and replay `message_end`, and unchanged gap and provenance behaviour.
- `publishSessionEvent` / `publishSessionEvents` (plugin runtime): catches trimming, one notify, new frozen reference.
- `createReplayCache` with `fake-indexeddb`: catches eviction order and that no `getAll()` runs.

## Risks / Trade-offs

- [Thinking-heavy sessions stay large until `port-local-runtime-fixes` ships] → declared blocker; the heap measurement runs after both.
- [One snapshot stays per run (per tool call segment), so memory is a small multiple of the final text] → accepted; bounded by content.
- [A single message keeps all its snapshots until its `message_end`, and an aborted message without `message_end` is never collapsed] → bounded by one message; the server replay after reload compacts it.
- [The embedded chat view refolds the whole session at each finalised message] → only while one is mounted (plugin popouts); acceptable, revisit if the measurement shows it.
- [Other cumulative payloads, such as `tool_execution_update` partial results, are not trimmed] → the measurement shows whether they matter; a follow-up change if so.
- [A future reducer change that reads intermediate text snapshots breaks equivalence] → the equivalence test guards it.

## Migration Plan

Client-only. No stored-format or IndexedDB version change; existing cache entries stay valid, and new ones are just shorter. Rollback: revert.
