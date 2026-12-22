# Proposal

## Why

A browser tab that has opened 12 sessions receives about 1.26 MB/s of live frames. About 97% is `message_update`, each carrying the whole assistant message so far, mostly for sessions not on screen. The client never sends `unsubscribe`, and `/ws` has no compression. Over a remote link this is the main cost.

Measured baseline (headless client, running servers):

| Measure | Value |
|---|---|
| Nothing opened | 0 live `event` frames |
| 12 sessions opened | ~1.26 MB/s |
| `message_update` in 30 s | 949 frames, 36.7 MB (avg 39 KB) |
| Largest producer | one background session, 85%; none of the top three was on screen |

## What Changes

**Phase A: hidden transcripts stop streaming every snapshot** (ships alone)
- New additive browser→server message `visible_transcripts`: the sessions whose transcript is on screen.
- For a connection that sent it, superseded streaming snapshots of other sessions are held. The latest is delivered within 2 s, and always before any later event of that session. Tool calls, status and prompts stay live.
- For that connection, `message_update` drops the duplicated `assistantMessageEvent.partial`; thinking updates also drop `data.message`.
- New optional `coalescedFrom` on `event` frames, so an intentional omission is not read as frame loss.
- A connection that never sends the message gets today's stream.
- A health counter counts omitted snapshots.

**Phase B: WebSocket compression** (ships alone)
- `/ws` accepts `permessage-deflate`: 16 KB threshold, level 1, no context takeover, bounded concurrency.

**Success metric:** live bytes/s with 12 sessions opened. Proposed targets: Phase A, at least 80% lower than an undeclared connection on the same traffic when no streaming session is on screen. Phase B, wire bytes at most 0.6 of decoded bytes.

Non-goals:
- Client `unsubscribe` and LRU eviction. Compared and not chosen (design D1). The memory case is weak (88–147 MB heap for 12 sessions).
- Replay size (remote, 10 sessions: 7.8 MB at `maxReplayEvents` 2000, 5.8 MB at 500).
- Delta encoding of `message_update`.
- Compression of the bridge and terminal sockets.

## Capabilities

### New Capabilities

- `live-stream-delivery`: how often and how large live transcript frames are, given what a browser shows.
- `browser-ws-compression`: compression on the browser WebSocket.

### Modified Capabilities

- `session-replay-persistence`: the live sequence-gap rule accepts a declared omission.

## Discipline Skills

- `performance-optimization`: bandwidth budget; measure before and after.
- `security-hardening`: new untrusted browser message; compression of transcript content.
- `observability-instrumentation`: omitted-snapshot counter.
- `doubt-driven-review`: wire contract change that touches frame-loss detection.
- `review-code`: before commit.

## Impact

- Server: `pairing/browser-gateway.ts`, new live-delivery module, `identity/ws-message-scope.ts`, `identity/ws-road-classification.ts`, `routes/system-routes.ts`.
- Shared: `browser-protocol.ts`, `ws-message-tiers.ts`, `collapse-snapshot-runs.ts`.
- Client: `hooks/useMessageHandler.ts`, `lib/replay/replay-persist.ts`, `components/chat/ChatView.tsx`, new visible-transcript registry and dispatcher.
- MCP server plugin: `tools.denylist.ts`.
- Additive protocol only. No storage, config or dependency change.
- Docs: none - transport behaviour only; no UI, setting, command or flag change.
