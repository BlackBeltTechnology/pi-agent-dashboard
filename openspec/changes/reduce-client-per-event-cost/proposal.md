# Proposal

## Why

The browser does work proportional to history size, or to the number of sessions, for every live event. Verified in code:

- The replay persister scans its whole buffer on each live event to find the highest `seq` (`replay-persist.ts` `maxSeqOf`): about 0.15 ms at 20k buffered events, 0.5 ms at 50k (Node 26 micro-benchmark).
- Each live event is published to the plugin event store at once. The store copies and freezes the array (about 0.06 ms at 20k) and notifies, so subscribed plugin views render per event, on top of the per-frame state render.
- The plugin context value is a new object on every `App` render, so every context consumer re-renders, even below `React.memo`.
- `SessionList` is not memoized and gets a fresh `sessions` array and inline callbacks, so each streamed frame renders the list and every visible card.

The copies are cheap on their own. The repeated renders are the larger cost, but they are not measured yet; the first task measures them.

None of this changes retained memory. The measured heap growth (17 MB to 88-147 MB after opening 12 sessions) is not expected to drop here.

## What Changes

- The replay persister keeps the highest `seq` per session instead of scanning.
- Live events reach the plugin event store once per animation frame, in one batch per session, inside the existing frame flush. A pending flush also runs when the tab is hidden.
- The plugin context value stays the same object when its inputs are unchanged. Plugin state and interactive requests are read through a subscription, so only consumers of a changed value re-render.
- The sidebar skips rendering when an update changes nothing it shows. Slot gates subscribe to the session events they read, and time labels tick on their own.
- The snapshot collapse from `bound-client-session-memory` is unchanged.
- Mockup: skipped — no visual change.

Non-goals:

- Unsubscribing or evicting sessions (not planned; also a non-goal of `reduce-live-stream-bandwidth`).
- WebSocket compression (owned by `reduce-live-stream-bandwidth`).
- `React.memo` on `SessionCard` (see design D7).
- The cost of each debounced replay-cache write (`JSON.stringify` plus structured clone of the whole buffer).

## Capabilities

### New Capabilities

- `client-render-isolation`: which client views may re-render, or must stay current, when live session data changes.

### Modified Capabilities

- `chat-event-render-batching`: the plugin event mirror is published per frame instead of per event.

## Discipline Skills

- `performance-optimization`: large-data render path; measure before and after.
- `doubt-driven-review`: memo boundaries can leave UI silently stale, and two public plugin hooks start to subscribe.
- `review-code`: before commit.

## Impact

- Client: `lib/replay/replay-persist.ts`, `hooks/useMessageHandler.ts`, `App.tsx`, new session-state mirror and sidebar wrapper, `components/session/SessionList.tsx`.
- Plugin runtime: `plugin-context.tsx`, `slot-consumers.tsx`. No new public export.
- Goal plugin: `predicates.ts` memoizes its event fold.
- Plugin authors: `useSessionPluginState` and `useSessionInteractiveRequests` must follow the rules of hooks.
- No server, wire-protocol, storage or dependency change.
