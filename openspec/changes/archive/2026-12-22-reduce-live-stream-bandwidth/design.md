# Design

## Context

See proposal.md - Why. Checked in code:

- `broadcastEvent` (`pairing/browser-gateway.ts`) sends every `event` frame to every subscriber. The main client never sends `unsubscribe` (only `team-app` does).
- A viewed-session signal exists: `session_view` / `session_unview`. It covers the `/session/:id` route only and drives unread state (`viewed-session-tracker.ts`, `useViewDispatcher.ts`).
- The bridge coalesces `text_*` updates at 50 ms. Thinking and toolcall updates are forwarded per token (`message-update-coalescer.ts`).
- Every update carries the content twice: `data.message` and `assistantMessageEvent.partial` (pi-ai types; `extractSerializable` copies all keys).
- The reducer reads only `delta` from thinking updates. Every other assistant update overwrites `streamingText` (`event-reducer.ts`, `message_update`). `collapseSnapshotRuns` (shared) encodes the same rule.
- The replay persister treats a live `seq` jump as frame loss (`replay-persist.ts` `appendNewEvents`).
- `event` frames also leave through `broadcast` (`command_feedback`, `session-action-handler.ts`), not only `broadcastEvent`.
- Other sessions' events are read by session-card chips and plugins (`useSessionEvents`, for example `GoalChip`). `ui:chat-view` embeds any session's chat.
- `new WebSocketServer({ noServer: true })` at `browser-gateway.ts:785`: no compression.

### Baseline

| Measure | Value |
|---|---|
| Nothing opened | 0 live `event` frames |
| 12 sessions opened | ~1.26 MB/s |
| `message_update` in 30 s | 949 frames, 36.7 MB (avg 39 KB) |
| Largest producer | 85%, background |
| deflate level 1 per message, ratio | local 0.22–0.50; remote 0.29–0.33 |
| Threshold effect | 16 KB ≈ none; 64 KB 0.36–0.70 |
| Replay, remote, 10 sessions | 7.8 MB at 2000; 5.8 MB at 500 |
| Browser JS heap, 12 sessions | 88–147 MB |

Sub-type split, from `scripts/measure-live-bandwidth.mjs` (30 s, one undeclared socket, no compression):

| Measure | Local, 12 sessions, 2 streaming | Remote, 5 sessions, none streaming |
|---|---|---|
| Decoded | 140.1 kB/s | 0.0 kB/s |
| Wire | 140.3 kB/s | 0.0 kB/s |
| `toolcall_delta` | 524 frames, 95.0 kB/s, avg 5.4 kB | - |
| `thinking_delta` | 99 frames, 15.5 kB/s, avg 4.7 kB | - |
| `toolcall_end` | 15 frames, 3.1 kB/s | - |
| `toolcall_start` | 14 frames, 2.1 kB/s | - |
| `thinking_end` | 6 frames, 1.1 kB/s | - |
| `text_end` | 2 frames, 0.4 kB/s | - |
| `thinking_start` | 5 frames, 0.2 kB/s | - |

The remote server was idle, so it gives no split. The local window was light (avg 5 kB per update against 39 kB in the first baseline) and held almost no text streaming. Tool-call deltas dominate: the bridge forwards them per token, and holding covers them.

### Result on the docker harness

Same script, both sockets at once on the same traffic: 6 sessions, all streaming synthetic turns, nothing on screen, 30 s.

| Measure | Undeclared | Declared `[]` |
|---|---|---|
| Decoded | 350.8 kB/s | 41.9 kB/s (88.1% less; target 80%) |
| Wire | 329.5 kB/s | 21.8 kB/s |
| Wire / decoded | 0.94 | 0.52 |
| `text_delta` | 1440 frames | 56 frames |

The 0.6 compression target is not judged here: the synthetic frames average 6 kB, under the 16 KB threshold.

### Result on the live servers

Final code, both sockets at once, 30 minutes, nothing on screen.

| Measure | Local, 12 sessions, undeclared | Local, declared `[]` |
|---|---|---|
| Decoded | 161.6 kB/s | 13.6 kB/s (91.6% less; target 80%) |
| Wire | 64.8 kB/s | 9.7 kB/s |
| Wire / decoded | 0.40 (target at most 0.6) | 0.71 |
| `toolcall_delta` | 10173 frames, avg 25.5 kB | 260 frames |

- The declared socket compresses less because few large frames are left. Its wire bytes are still 85% lower than the undeclared socket's.
- RSS over the 30 minutes: local 560 to 800 MB, remote 814 to 840 MB after start-up; no steady growth on either.
- Server CPU time over the 30 minutes, whole process: local about 100 s, remote about 27 s. There is no before figure for the same load.
- Not shown: the remote server had 5 sessions and none streamed, so it gives no ratio, and its flat RSS is an idle one.

## Goals / Non-Goals

**Goals:** less live traffic with the same rendered transcript; old clients unchanged; each phase ships and rolls back alone.

**Non-Goals:** see proposal.md. Replay frames are not slimmed, although exempt thinking updates carry the same duplication (follow-up).

## Decisions

### D1. The server holds snapshots for transcripts the connection does not show (durable)

Context: traffic is dominated by snapshots of hidden sessions, but other frames of those sessions are still read by cards, prompts and plugins.

Choice: the browser declares the full set of on-screen transcripts (`visible_transcripts`). The declaration opts that connection in. Per (socket, session) outside the set, only streaming snapshots are held. All other frames flow.

Rejected:
- Client `unsubscribe` + LRU. Card chips and plugins read other sessions' events and reducer state, so they would freeze. `prompt_request` goes to subscribers only. Switching back costs a replay. A busy session inside the LRU still streams.
- Reuse `session_view`. Old clients already send it, so their behaviour would change. It misses `ui:chat-view` embeds and hidden tabs. It drives unread state.
- Longer bridge window. The bridge does not know who is watching, so the viewed session would lag.
- Delta encoding. Changes protocol, reducer, replay and compaction.

### D2. Strict per-socket order, fixed 2 s window (durable)

Context: the reducer flushes `streamingText` at `tool_execution_start`, and the persister needs rising `seq`.

Choice:
- Held: assistant `message_update` that is not a thinking update (the `collapseSnapshotRuns` predicate, exported and reused). This includes toolcall deltas.
- A newer snapshot replaces the held one. The window starts at the first hold and is not restarted.
- Released by: window end; any `event` frame for that (socket, session) on any send path (the barrier sits at the per-socket send, not in `broadcastEvent`); any frame on the per-session subscriber road; the session becoming visible.
- Discarded, never released, on: subscribe, replay start, unsubscribe, state reset, socket close. Releasing before a replay would make the replay overlap (`firstSeq <= maxSeq`) and force a full rebuild.
- Broadcast `state` frames such as `session_updated` do not release.
- Released frames pass through the normal shed path.

Rejected: no timer (a surface that fails to declare would freeze); debounce (starves under a steady stream); letting side events overtake the held frame (the persister would drop it and flag a gap).

```mermaid
sequenceDiagram
    participant B as Browser
    participant G as browser-gateway
    participant S as bridge of session X
    B->>G: visible_transcripts [Y]
    S->>G: message_update seq 10
    Note over G: hold for X, start 2 s window
    S->>G: message_update seq 11..40
    Note over G: replace held snapshot
    S->>G: tool_execution_start seq 41
    G->>B: event seq 40, coalescedFrom 10
    G->>B: event seq 41
    B->>G: visible_transcripts [X]
    Note over G: release held, then pass X through
```

### Other decisions

- D3. A released frame carries `coalescedFrom` (first omitted `seq`); the persister flags a gap only if `(coalescedFrom ?? seq) > max + 1`, so a shed frame is still detected.
- D4. Slimming (`partial` on all updates, `data.message` on thinking updates) applies to declared connections only; the store and in-process subscribers keep full events.
- D5. `ChatView` registers its `sessionId` in a ref-counted registry, which covers the route view and `ui:chat-view`; a hidden page declares an empty set; over-reporting only loses savings.
- D6. `visible_transcripts` is tier `observe`, scope `non-session` (returns no data, changes only the sender's delivery); strings only, first 64 kept.
- D7. Compression options, no config knob:

```ts
perMessageDeflate: {
  threshold: 16 * 1024,
  zlibDeflateOptions: { level: 1 },
  serverNoContextTakeover: true, // ws applies threshold only with this
  clientNoContextTakeover: true,
  concurrencyLimit: 4,
}
```

- D8. `concurrencyLimit` is best effort: ws keeps one process-wide limiter, sized by the first `PerMessageDeflate` instance, and ws clients in the same process create one too.

### Compression and back-pressure

- `bufferedAmount` is socket bytes plus the sender's queued bytes. Frames waiting for compression count uncompressed; written frames count compressed.
- The `maxWsBufferBytes` shed threshold still bounds held memory. A slow link fits more logical data before shedding.
- Found on the live server: opening 12 sessions at once shed 10 to 13 frames without compression and 22 to 28 with it. `sendEventBatches` checked the buffer only after a send, so concurrent replays all saw it drained and sent together; compression keeps bytes counted for longer. It now waits right before each batch, which bounds a burst to the pause threshold plus one batch.
- Pings queue behind pending compression, as they queue behind buffered data today.
- Server memory: each connection keeps its deflate state (about 256 KB at zlib defaults), and each tab compresses its own copy.
- ws warns of zlib memory fragmentation on Linux. Check RSS on the remote server.

## Seams under test

- Live-delivery module `(new: no existing per-socket delivery policy seam)`, fake timers: hold, replace, window, release, discard. Misses gateway wiring.
- `createBrowserGateway` with a real `ws` client: opt-in, undeclared stream unchanged, broadcast-path ordering, compression negotiation. Misses client rendering.
- Shared reducer over `__tests__/fixtures/replay-streams.ts` (pattern of `collapse-snapshot-runs-equivalence.test.ts`): delivered stream reduces like the raw one. Misses timing.
- `createReplayPersister().record`: declared omission vs real gap. Misses message handler wiring.
- Visible-transcript dispatcher `(new: no existing on-screen signal)`, jsdom: connect, change, hidden page. Misses server behaviour.
- Playwright against the docker harness: switching to a hidden session shows its full transcript. Misses byte counts.
- `scripts/measure-live-bandwidth.mjs`, manual: decoded and wire bytes/s. Not a CI gate.

## Risks / Trade-offs

- A surface shows a live transcript without declaring → it updates every 2 s; it never freezes.
- Frequent events of the same hidden session (async subagent ticks) release often → smaller savings, never worse than today. Measure.
- A future reducer reads `partial` or thinking `data.message` → the equivalence test fails.
- A third-party plugin reads `partial` from `useSessionEvents` → none in this repo.
- Compression side channel on transcript content → no context takeover, one message per deflate context. Accepted.
- Phase B ratios were measured on frames that still hold `partial` → re-measure after Phase A.
- The archived `bound-client-session-memory` names `port-local-runtime-fixes` to strip `partial` at the store. That change is not in the repo. If it lands, D4 becomes a no-op.

## Migration Plan

- Phase A: build client, restart server. New client on old server is safe: the unknown message is ignored (`handlePiGatewayForward` has no default). Old client on new server never declares. Rollback: revert; no persisted schema. Cached events stay reducer-equivalent.
- Phase B: restart server. Clients without the extension stay uncompressed. Rollback: remove the options, restart.
- The phases have no order.

## Open Questions

- Is 2 s the right window? Constant; tune after measurement.
- Are the proposed targets right? Adjust after the sub-type split is known.
