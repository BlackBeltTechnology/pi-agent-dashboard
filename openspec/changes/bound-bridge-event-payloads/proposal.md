# Proposal

## Why

Large, image-heavy sessions break in the dashboard: the chat shows "No messages
yet" and resets over and over. Root cause (reproduced on the host RackAI session
and in the Docker harness): since pi 0.87 (adopted by
`update-pi-core-1-0-adopt-apis`, 2026-10-03) every `turn_end` carries a boundary
`context` preview with every projected session entry, image bytes included. The
bridge forwards it 1:1, so one `turn_end` frame reached 374–381 MiB (host) and
196 MiB (harness). The gateway's `ws` server rejects any frame over its default
100 MiB `maxPayload`, closes the socket, the bridge re-registers, the server
wipes the session and replays ~300 MB, and the next turn repeats the loop. A
second host session loops the same way on a different frame: a foreground
`Agent` tool result whose subagent timeline (`details.entries`) alone is
112 MiB. The rejection is invisible: it surfaces only as a suppressed
`uncaughtException` naming no session.

## What Changes

- The bridge forwards `turn_end` WITHOUT `context`, `entries` (boundary drafts)
  and `toolResults` (already forwarded via `message_end` / `tool_execution_end`).
  `contextUsage` enrichment and every field a consumer reads (`message`,
  `turnIndex`, `messageEntryId`, `toolResultEntryIds`, `continue`, `outcome`)
  stay. Spiked on `spike/turn-end-oversize` (commit `3d1dffc8a`, `turn_end` strip only): the 196 MiB frame disappears, no
  reconnect, the turn completes, context stats still update.
- The same field-scoped strip covers the other pass-through events that carry
  whole-branch arrays: `session_before_compact` (`branchEntries`,
  `preparation.messagesToSummarize`, `preparation.turnPrefixMessages`) and
  `session_before_tree` (`preparation.entriesToSummarize`). The existing
  `agent_before_settle` `context` strip (shipped, undocumented) is written into
  the spec's exception list and extended to its `entries` drafts.
- The bridge never puts a frame larger than a 64 MiB cap (below the gateway's
  100 MiB `maxPayload`) on the wire. An over-cap core event is shortened on a
  copy in fixed stages that keep its structure — image bytes and long
  strings outside the chat message first (images emptied and flagged
  `imageTruncated`, the server store's client contract; text cut to a
  4 000-character prefix), the chat message's own images and text last, arrays
  only at the final stage — so ids, usage, errors and every small field
  survive. Any other over-cap frame (plugin event, asset, …) is withheld; an
  over-cap `transcript_chunk` is answered as refused, so no truncated
  transcript is retained. Each case is reported as an aggregated
  `bridge_diagnostic` (`frame_oversize`), sent only on an open socket and again
  after each re-register.
- The gateway attaches an error handler to every bridge socket: a rejected frame
  is logged with the session id, close code and reason, instead of escaping as
  a suppressed `uncaughtException`.

## Non-goals

Deferred by the user to follow-up changes:

- Image claim-check at the bridge (send image bytes once, resolve lazily by
  `attachmentId` on view/click).
- Subagent producer fixes in `pi-dashboard-subagents` (duplicate
  `structuredContent` image bytes, unbounded `0` result limits).
- No session wipe on a same-pid transport reconnect.

## Capabilities

### New Capabilities
- `bridge-frame-size-limit`: the bridge's hard ceiling on a single outbound
  WebSocket frame — structure-preserving shortening of an over-cap frame,
  withholding what cannot be shortened, and the `frame_oversize` diagnostic.

### Modified Capabilities
- `catch-all-event-forwarding`: the "exactly FOUR scoped exceptions" list gains
  a field-scoped boundary-payload redaction for `turn_end`,
  `agent_before_settle`, `session_before_compact` and `session_before_tree`,
  and a size-scoped over-cap shortening; the subscription list adds the six
  forwarded event types it omitted.
- `bridge-extension`: `turn_end` is forwarded with `contextUsage` AND without
  its boundary payload.
- `pi-gateway-transport`: a bridge frame the gateway rejects is attributed to
  its session in the server log and never surfaces as an uncaught exception.

## Discipline Skills

- `observability-instrumentation` — new `frame_oversize` diagnostic and gateway
  rejection log line.
- `doubt-driven-review` — cross-boundary protocol change (what the bridge sends
  to the server).

## Impact

- `packages/extension/src/event-forwarder.ts` (redaction helpers),
  `packages/extension/src/bridge-handlers/forwarders.ts` (enriched `turn_end`
  site, pass-through site), `packages/extension/src/connection.ts` (send path,
  frame cap, frame-class routing, aggregated `frame_oversize` report), a new
  pure shortening module under `packages/extension/src/`. The vault outbound
  filter is unchanged; the cap runs after it.
- `packages/shared/src/protocol.ts` (`BridgeDiagnosticEvent` gains
  `frame_oversize`).
- `packages/server/src/pi/pi-gateway.ts` (per-connection error listener and
  log line, `LocalGatewaySocket` `on`/`off` types).
- Protocol: no new message type. Older servers log the new diagnostic event
  through the same generic `bridge_diagnostic` log line.
- Downstream consumers: none read the stripped boundary fields (verified:
  server `event-wiring.ts` reads only `contextUsage` and `message` from
  `turn_end`; `automation-plugin/src/server/index.ts` reads only `message`;
  the client reducer's `turn_end` arm reads nothing).
- Related in-flight change: `add-context-breakdown-view` reads `turn_end`'s
  `contextUsage`, which stays.
