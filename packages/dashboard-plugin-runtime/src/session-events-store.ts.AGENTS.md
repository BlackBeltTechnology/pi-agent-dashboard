# session-events-store.ts — index

Module-level per-session `DashboardEvent` side-channel store for plugins. Exports `publishSessionEvent`, `publishSessionEvents` (batch, O(N) not O(N²)), `clearSessionEvents`, `getSessionEvents`, `subscribeSessionEvents` (stable frozen-array refs), `__resetSessionEventsStoreForTests`. Consumed by `useSessionEvents` hook in `plugin-context.tsx`.

Publishing an assistant `message_end` (single or batch) drops that message's superseded text snapshots via `collapseSnapshotRuns` (shared) before freezing — the array is REPLACED, not extended; consumers tracking progress by length must detect a replaced prefix (`teams-feeder.tsx` compares `events[cursor.length-1]`; `chat-view-primitive.tsx` refolds on non-prefix). Still one notify per call. See change: bound-client-session-memory.
