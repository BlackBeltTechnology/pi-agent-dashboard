# Design

## Context

See proposal.md - Why. Current path of one live `event`:

```mermaid
flowchart LR
  E[event message] --> P[replayPersister.record<br/>scans buffer]
  E --> S[publishSessionEvent<br/>copy, freeze, notify]
  E --> Q[live queue]
  Q -->|animation frame| A[setSessionStates]
  A --> C[new plugin context value] --> K[every context consumer]
  A --> L[SessionList and every visible card]
```

Target:

```mermaid
flowchart LR
  E[event message] --> P[record: stored max seq]
  E --> Q[live queue]
  Q -->|frame or tab hidden| S[publishSessionEvents per session]
  Q -->|frame or tab hidden| A[setSessionStates]
  A --> M[session-state mirror] -->|changed value only| K[its consumers]
  A --> W[sidebar wrapper] -->|shown data changed| L[SessionList]
  S --> G[slot gates] -->|claim set changed| C[that SessionCard]
```

Constraints:

- `useSyncExternalStore` needs a new array reference per real change and a stable one otherwise.
- Collapse of superseded snapshots must behave as today.
- Today, context churn also refreshes views that read module state without subscribing. Removing it can leave them stale.

## Goals / Non-Goals

**Goals:** no full-buffer scan per event; at most one plugin-store notification per session per frame; a text-only update renders no sidebar card and no unrelated plugin consumer.

**Non-Goals:** lower retained heap; moving `sessionStates` out of `App`; `SessionCard` memo (D7); server changes.

## Decisions

### D1. Store the max seq per session

`record` updates a `Map<sessionId, number>`, `seed` computes it once from the payload, `drop` and `resetBuffers` clear it. Collapse never removes a `message_end`, so the max stays correct.
Rejected: read the last element. The `seed` payload order is not guaranteed by its type.

### D2. Batch the plugin mirror in the message handler

`flushLiveEvents` calls the existing `publishSessionEvents` once per drained session, outside the state updater. The store is unchanged, so its reference and collapse rules hold (`appendCollapsed` handles a `message_end` inside a batch).

- Any non-`event` message already drains the queue first, so order against reset, replay and `plugin_event` holds.
- Add a `visibilitychange` flush: a frame requested just before the tab hides does not run, and it blocks rescheduling, so the queue would grow.
- `teams-feeder` ingests only the newest matching frame of an append. That is safe: frames are `(epoch, rev)` notices and the store refetches a snapshot.

Rejected: coalescing inside the store. It changes the contract for every publisher and adds a timer to the shared runtime.

### D3. Stable context value plus a session-state mirror

- `PluginContextProvider` memoizes `value`; the default registry and router become stable.
- A client module (`lib/session/session-state-mirror.ts`) holds the current `sessionStates`. `App` publishes it in `useLayoutEffect`. It exports two module-level hooks built on `useSyncExternalStore`, passed as `useSessionPluginState` and `useSessionInteractiveRequests`.
- Provider props and public hook signatures are unchanged.

Rejected: `useCallback` over `sessionStates`. The value would still change on every frame.

### D4. One sidebar wrapper

`SidebarSessionList` takes the `SessionList` props and renders `React.memo(SessionList)`:

- props named `on*`, plus `addSpawningCwd` and `clearSpawningCwd`, become stable proxies that call the latest handler; `undefined` stays `undefined`;
- `Map` and `Set` props keep their previous reference when contents are equal to depth 3 (`contextUsageMap`, `inflightBashMap`, `historyPhaseMap` and the id sets are rebuilt on every state change).

`App` also passes the already memoized `archiveSessionList` as `sessions` and memoizes `headerExtra`.
A text delta changes no `sessions` entry: the server sends `session_updated` on status and tool changes, and `lastActivityAt` at most every 30 s.
Rejected: `useCallback` at about 25 call sites. One inline handler added later would silently break the memo.

### D5. Slot gates subscribe to session events

`shouldRenderFlowsSubcard` and `hasGoal` read `getSessionEvents` during render without subscribing. `useSlotHasClaimsForSession` and `useSlotHasVisibleClaimsForSession` subscribe to the session's events; the snapshot is the list of matching claims, so only a changed list re-renders the card. `hasGoal` memoizes its full-array fold by array reference.
Rejected: `bumpSlotClaimsVersion()` per event. It re-renders every gate.

### D6. The list owns a coarse clock

`SessionList` reads `now` at render, so a skipped render freezes elapsed labels. It ticks every 5 s while the document is visible. Labels may be up to 5 s behind during streaming; idle lists, which never tick today, stay current.

### D7. No `SessionCard` memo

`renderCard` creates about 15 closures per card and passes `now`, so a memo needs a larger refactor. D4 already covers text deltas, the most frequent event. Revisit if the profile shows tool or usage updates dominate.

### Doubt review (task 1.2)

Findings from an independent review, checked against the code:

| Finding | Resolution |
|---|---|
| D5: an array snapshot loops `useSyncExternalStore`; the composer lane calls the gate with no session | Snapshot is a string key of matching claim positions; a missing session gives an empty key and no subscription |
| D5: a boolean gate would miss a second badge on an open card | The key changes with the matching set, so the gate's component re-renders its slot |
| D4: `useToast().showToast` changes on every render and defeats `headerExtra` | The three `useToast` callbacks are stable; `headerExtra` depends on primitive fields |
| D4: equality must cover arrays and `retryAttemptMap` | Covered, with tests per map |
| D3: default `sessions = []` and the `CurrentPluginLayer` value are unstable | Both are stable |
| D3: consumers can read the previous value once, before `App`'s layout effect | Accepted: they re-render before paint, as the spec requires. Writing through the state setter would run updaters twice |
| D2: the batch is published in arrival order, not sorted by `seq` | Kept: the spec requires equality with one-by-one publishing, which is arrival order |
| D2: events queued at unmount are lost to the store | Accepted: `App` unmounts only with the page; a remount subscribes from scratch |
| `SplitWorkspaceContext` and `SessionDiffContext` values change per render | Out of scope: not consumed under `SessionList` |

## Risks / Trade-offs

- [A view refreshed only by context churn goes stale] → audit memoized subtrees (sidebar, `ChatView`) for render-time reads of module state; subscribe each one.
- [A context above `SessionList` has an unstable value, so the memo never holds] → profile check in acceptance.
- [An `on*` prop is called during render and reads an old closure] → audit before wrapping.
- [A third-party plugin calls the two hooks conditionally] → it now breaks the rules of hooks. In-repo callers call them unconditionally. Document it in the runtime README.
- [Plugin views lag by one frame] → same lag the transcript already has.
- [Gate predicates now run per frame for a streaming card] → still less than today (every card, every `App` render); fold is memoized.

- [React keeps the previous event array on a consumer's alternate fiber until its next render] → if `message_end` is the last event a session sends, that message's text snapshots stay in memory until the next event or render. A normal turn end (`turn_end`, `agent_end`) avoids it; see `measurements.md`.

## Migration Plan

- Client and plugin runtime only: build and deploy the client. No data migration; the replay cache format is unchanged.
- Compatibility: no wire or server change, so old and new clients work with the same server.
- Rollback: revert and rebuild. D1, D2, D3 are independent commits; D4-D6 form one commit that requires D3.

## Open Questions

- Should the debounced replay-cache write (full `JSON.stringify` and clone) get its own change?
