# Proposal

## Why

A long-lived dashboard tab (reported in Safari) grows to several GB and frees the memory only when the tab is closed. pi's `message_update` carries the full accumulated assistant message, and the bridge forwards one snapshot per 50 ms window. The browser keeps every live snapshot forever in two per-session stores: the raw replay buffer (`packages/client/src/lib/replay/replay-persist.ts`) and the plugin-runtime event store (`packages/dashboard-plugin-runtime/src/session-events-store.ts`). The server already drops these superseded snapshots on replay (`replay-stream-compaction`), which is why a reload "fixes" it. In addition, every debounced cache write deserialises every IndexedDB entry (`replay-cache.ts` `evictIfNeeded` → `getAll()`), up to 50 × 5 MB of transient heap per flush.

## What Changes

- When an assistant message finalises (`message_end`, live or from a replay batch), the client drops from the raw replay buffer every text snapshot of that message that is immediately superseded by another snapshot. The snapshot before a tool start or any other event stays, and so do thinking updates, so the reducer builds the same chat.
- The plugin-runtime event store collapses the same way at the same moment.
- One small pure helper in `packages/shared` does it for both stores.
- The durable replay cache stops loading every stored entry on each write: it counts first, and only walks entries one at a time when over the limit.
- Acceptance includes a before/after heap measurement on a streaming session.
- Mockup: skipped — no visual change; the change only lowers memory use.

Non-goals (deferred by the user after doubt review):
- Evicting whole sessions (unsubscribe + LRU). Deferred to a separate change, only if the measurement after this change shows it is still needed.
- Stripping `assistantMessageEvent.partial` and the thinking `data.message` copy. Owned by `port-local-runtime-fixes`, which this change depends on.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `session-replay-persistence`: the in-memory replay buffer drops superseded text snapshots of each finalised message.
- `dashboard-plugin-session-side-channel-store`: publishing an assistant `message_end` (single or batch) drops that message's superseded text snapshots from the stored event array.

## Discipline Skills

- `performance-optimization`: large-data path in a long-lived tab; measure the heap before and after.
- `doubt-driven-review`: run on the plan and on the design (two reviewers per cycle); the design was changed after cycle 2.
- `review-code`: before commit.

## Impact

- Shared: `packages/shared` gains the trim helper. Server unchanged.
- Client: `lib/replay/replay-persist.ts`, `lib/replay/replay-cache.ts`, `hooks/useMessageHandler.ts`.
- Plugin runtime: `session-events-store.ts`. Consumers that track progress by array length (`agent-teams-plugin` feeder, the embedded chat view fold) see a shrink and refold; they must stay correct.
- No wire-protocol change, no new dependency.
- Docs: none - no user-visible behaviour changes; the tab only uses less memory.
