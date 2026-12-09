# Design

## Context

See proposal.md - Why. Current code:

- `turn_end` is forwarded from the enriched loop with `{ ...event, contextUsage }`
  when `ctx.getContextUsage()` returns a value, else through the generic send at
  the bottom of the loop, with every pi field
  (`packages/extension/src/bridge-handlers/forwarders.ts:275`).
- Pass-through events are forwarded unchanged except `agent_before_settle`, which
  already drops `context` (`forwarders.ts:602`,
  `packages/extension/src/event-forwarder.ts` `redactBeforeSettleContext`). The
  spec's exception list (`openspec/specs/catch-all-event-forwarding/spec.md`,
  "exactly FOUR scoped exceptions") does not list it, and its subscription list
  omits `agent_settled`, `thinking_level_select`, `session_compact_failed`,
  `ui_prompt_start`, `ui_prompt_end` and `agent_before_settle`
  (`forwarders.ts:20-57`) — drift this change fixes.
- pi >= 0.87 shapes: `TurnEndEvent extends BoundaryState`
  (`entries`, `continue`, `context: BoundaryContextPreview`, `outcome`);
  `BoundaryContextPreview` = `contextEntries`, `contextMessages`, `llmMessages`,
  `pendingMessages`, `canContinue`; `SessionBeforeCompactEvent` carries
  `branchEntries` + `preparation.messagesToSummarize|turnPrefixMessages`;
  `SessionBeforeTreeEvent` carries `preparation.entriesToSummarize`
  (`node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts:626,683,807-863`).
- Downstream, `turn_end` data is read only for `contextUsage` and `message`
  (`packages/server/src/event-wiring.ts:1659-1670`, `extractTurnStats` in
  `packages/shared/src/stats-extractor.ts`); the client reducer's `turn_end` arm
  reads nothing (`packages/client/src/lib/chat/event-reducer.ts:2847`). No
  server, client or shared code reads `context`, `entries`, `toolResults`,
  `branchEntries`, `messagesToSummarize`, `turnPrefixMessages` or
  `entriesToSummarize`; `token-stats-pipeline` already forbids counting
  `turn_end.toolResults`.
- Bridge send path: `send()` → outbound filter → `JSON.stringify` → `sendOne()`
  writes or buffers (`packages/extension/src/connection.ts:621,643,778`);
  `sendIfOpen()` writes directly and returns whether it sent
  (`connection.ts:611`); the reconnect flush sends already-serialized buffered
  strings (`connection.ts:1197`). `bridge_diagnostic` is not a pinned frame type,
  so it sits in the 10 000-frame evictable ring (`connection.ts:262-271,531`).
  No size check exists. Two raw writes bypass `send()` — `reportInboundDrop`
  (`connection.ts:326`) and `flushIdentityReports` (`connection.ts:1294`) — and
  carry small fixed payloads.
- The gateway's `ws` server keeps the default `maxPayload` (100 MiB) and attaches
  no per-connection `error` listener (`packages/server/src/pi/pi-gateway.ts:558`,
  only `close` at `:1301`), so a rejection is emitted as an unhandled `error`
  event (`RangeError: Max payload size exceeded`) and lands in the crash-safety
  `uncaughtException` handler. In `ws` 8.21.3 `receiverOnError` closes with
  `err[kStatusCode]` (1009, an unexported symbol) and emits `error` with
  `err.code === "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"`; the peer's close frame is
  never read, so the `close` event reports 1006
  (`node_modules/ws/lib/websocket.js:1199-1219`). `LocalGatewaySocket.on`
  accepts only `"message" | "close" | "pong"` (`pi-gateway.ts:139-146`).
- Server-side truncation already exists after transport: the event store bounds
  `data` to 256 KiB with an image-bytes rescue (`imageTruncated`) and subagent
  timeline elision (`packages/server/src/persistence/memory-event-store.ts:674,1004`;
  shared image helpers in `packages/shared/src/image-block.ts`, detectors only).
  The live path reads the full frame before the store bounds it: stats, and the
  two-phase attachment ingest that keeps `message.content` inline images as
  attachments (`event-wiring.ts:1341`,
  `packages/server/src/attachments/attachment-ingest.ts:56-64,111-140`; an image
  with empty `data` is skipped by it). So the bridge cannot apply the store's
  256 KiB, and must empty `message.content` images last.
- `mapEventToProtocol` copies only top-level keys (`event-forwarder.ts:7-20`):
  nested objects of a forwarded frame are pi's own event objects.
- Transport diagnostics: a 32-entry queue, oldest dropped, flushed through
  `sink.send` once a session id exists (`transport-diagnostics.ts:29-70`), i.e.
  into the connection's evictable ring when the socket is down.

Spike evidence (`spike/turn-end-oversize` commit `3d1dffc8a`, `turn_end` strip only, Docker harness, local
`ocg/deepseek-v4.1-flash`, 12 background subagents reading 120 PNGs with the
host's unbounded subagent limits): before — `turn_end` 196.4 MiB, 16 rejections
and wipes; after the `turn_end` strip — no frame over 5 MiB apart from 12–13 MiB
replay frames, 0 rejections, turn completed, `contextTokens` updated. A second
host session loops on foreground `Agent` tool results of 49–112 MiB
(`details.entries` image outputs), which only the cap addresses.

## Goals / Non-Goals

Goals: no bridge frame can trip the gateway limit; the dominant oversize source
(`turn_end`) is removed at the source; an over-cap frame keeps every small
field; a rejection is attributable from `server.log` alone.

Non-goals (design level): raising the gateway `maxPayload`; changing what the
server stores or replays; estimating size before serialization; shrinking
`asset_register` images; `agent_end.messages` (see Open Questions); amending
the subscription list beyond the six forwarded types it omits.

## Decisions

### D1 — Strip boundary fields at the bridge, field-scoped, on a copy (durable)

Context: the fields are pi's in-process boundary API (extensions use them to
append entries / continue). The dashboard never reads them and receives the same
data through `message_end`, `tool_execution_end` and the transcript.

Choice: one pure helper per event shape in `event-forwarder.ts` returning a
shallow copy without the listed fields (nested `preparation` copied one level;
`redactBeforeSettleContext` also drops `entries`, the same unbounded boundary
drafts `turn_end` carries),
called at the single forwarding site of each event. `turn_end` is redacted
before the `contextUsage` merge so both branches (with / without usage) are
covered, and returns early instead of falling through to the generic send.

Rejected: an allow-list of `turn_end` fields — breaks the next time pi adds a
small field a consumer wants; raising `maxPayload` — 375 MiB JSON parse per turn
on the server, and the next growth step fails again.

### D2 — Over-cap frames are shortened in fixed stages on a copy (durable)

Context: a backstop for every other source — foreground `Agent` results of
112 MiB, replayed custom entries, a 117 MiB transcript line. Replacing the whole
event (first draft) lost turn usage and cost for good, stranded tool rows
without `toolCallId`, dropped `pluginId` (the server rejects a manifest-owned
event without its owner stamp) and made `transcript_chunk` / `asset_register`
vanish silently. A halving-threshold loop (second draft) cost up to nine
serializations and emptied `message.content` images the server would otherwise
keep as attachments.

Choice: cap = 64 MiB UTF-8 bytes, checked on every serialized frame in `send()`
and `sendIfOpen()` before write or buffer. Any throw from `JSON.stringify`
(string length, circular, BigInt) is caught and treated as over the cap.
Measurement: `length > cap` → over; `length * 3 <= cap` → under; otherwise
`Buffer.byteLength`. Then, by frame class:

- **Core `event_forward` (no `pluginId`)** → a new pure shortening module
  (`packages/extension/src/`). It walks plain objects, arrays and strings only
  (any other value is an opaque leaf), copy-on-write along every changed path
  so pi's event is never touched, and applies at most five stages:
  1. image blocks / base64 carriers outside `message.content` that still carry
     bytes → `data:""` (or `source.data:""` for the nested shape) +
     `imageTruncated:true`; a block with empty `data` (a pending
     `attachmentId` placeholder) is never touched;
  2. strings over 4 000 chars outside `message.content` → 4 000-char prefix +
     `…[<n> bytes truncated by bridge frame cap]`;
  3. `message.content` image bytes, as in stage 1;
  4. `message.content` text over 4 000 chars, as in stage 2;
  5. arrays emptied (scalars, ids and small objects kept).

  Size is tracked by byte accounting (bytes removed per stage subtracted from
  the measured size), with one final serialization to confirm — at most two
  serializations beyond the original. Envelope fields (`type`, `sessionId`,
  `replay`, `event.eventType`, `event.timestamp`) are never touched. Still over
  after stage 5 → withheld.
- **Plugin-owned `event_forward` (`pluginId`)** → withheld: plugin consumers
  were not audited, and a plugin's own payload shape is opaque to core.
- **`transcript_chunk`** → a refused chunk (`entries: []`,
  `refused: {cause: "frame_oversize", reason}`) answers the request; the server
  already logs and skips a refused chunk (`event-wiring.ts:2283`), so no
  shortened line is ever retained as complete (`remote-session-history`
  full-fidelity rule).
- **Any other type** (`asset_register`, `plugin_pi_message`, …) → withheld:
  their strings may be opaque payloads a marker would corrupt.

`sendIfOpen` serializes and checks every frame of the message before writing
any; if one would be withheld it writes none and returns `false` (all or
nothing). The cap runs after the vault outbound filter (`connection.ts:633`), so
masked text is what gets shortened; held characters in a withheld frame follow
exception 6, not exception 4. 64 MiB leaves 36 MiB headroom under 100 MiB and is
5x the largest legitimate frame measured.

Rejected: whole-event placeholder and the halving loop (see Context);
shortening every frame type (corrupts opaque payloads and retained
transcripts); chunking frames (protocol change on both sides); reusing the
store's 256 KiB bound (would empty images the live ingest keeps).

### D3 — Gateway: the error listener logs once

Attach `ws.on("error")` in `handleConnection`; log `[gateway] frame rejected
session=<id|transport> code=<err.code> reason=<err.message>` once per
connection. `ws` itself closes the socket (with 1009 on the wire). Widen
`LocalGatewaySocket.on` and `off` to accept `"error"`.

### D4 — Aggregated `frame_oversize` report, owned by `ConnectionManager`

Add `"frame_oversize"` to `BridgeDiagnosticEvent` (`packages/shared/src/protocol.ts`).
`ConnectionManager` keeps one pending report per (`type`, `eventType`): count,
largest original size (or `unserializable`), last stage (`1`–`5`, `-` when not
a core event), sent size or `withheld`, cap. A report is sent with `sendIfOpen`
when recorded on an open socket and from `onPostFlush` after each re-register,
and is cleared only when that send succeeded. Detail:
`type=<t> eventType=<e|-> count=<n> bytes=<max> stage=<s> sent=<n|withheld> cap=<cap>`.
It does not use the transport-diagnostics queue, so `endpoint_resolved` /
`watchdog_force_close` keep their current `send()`-buffered path, and it is not
pinned, so it can never evict `session_register`. Bounded by the number of
distinct (`type`, `eventType`) pairs.

## Risks / Trade-offs

- [Risk] The bridge still `JSON.stringify`s an oversized object before the cap
  sees it — CPU and heap spike in pi (a 512 MB-heap pi OOMed in the harness)
  → D1 removes the known source; shortening adds at most two serializations;
  pre-serialization estimation is out of scope.
- [Risk] A future pi field a consumer needs gets added to `context` → the strip
  is field-scoped to pi's preview fields, and `contextUsage` comes from
  `ctx.getContextUsage()`, not from `context`.
- [Trade-off] A shortened core event loses text beyond a 4 000-char prefix and
  the bytes of images outside the chat message → those frames are rejected
  outright today. Tool-result images emptied at stage 1 drop out of the tool
  card (`extractToolResultImages` skips empty `data`) instead of showing a slot.
- [Trade-off] Over-cap plugin events and other frame types are withheld → the
  plugin's view misses that frame; reported via `frame_oversize`.
- [Trade-off] An over-cap `asset_register` is withheld and its hash is already
  marked emitted (`bridge.ts:757,835-843`) → the image stays unresolved for the
  rest of the session.
- [Trade-off] An over-cap `transcript_chunk` is refused → the remote transcript
  for that session stops at that line; logged by the server as a refusal.
- [Trade-off] `session_before_compact`, `session_before_tree` and
  `agent_before_settle` render as raw JSON cards in the chat
  (`ChatView.tsx:2583` `RawEventCard`), so the stripped arrays disappear from
  that debug view.
- [Trade-off] `toolResults` stripped from `turn_end` — the same results are
  forwarded as `message_end` (role `toolResult`) and `tool_execution_end`.

## Migration Plan

Bridge-only and server-only edits; no persisted data changes. Rollout:
`npm run reload` for the bridge, server restart for the gateway handler. Old
bridge + new server: gateway logs rejections (D3) but they still happen. New
bridge + old server: no oversized frames; `frame_oversize` logged through the
generic `bridge_diagnostic` line. Rollback = revert; nothing to migrate.

## Seams under test

- `event-forwarder.ts` redaction helpers (existing module, pure): catch field
  sets kept / dropped and no mutation; miss the wiring.
- `registerEnrichedForwarders` / `registerPassThroughForwarders` with a fake `pi`
  and connection (existing, `forwarders-followup-drain.test.ts` pattern): catch
  that each event's forwarding site applies its redaction, incl. `turn_end`
  without `contextUsage`; miss the transport.
- Frame-shortening module (new, pure — the stage order, image contract and
  copy-on-write need direct coverage without a socket): catch stage order, kept
  fields, both image shapes, untouched pending placeholders, envelope
  immutability, no mutation, withhold verdict; miss send order.
- `ConnectionManager` with an injected `WebSocketImpl` (existing,
  `connection-outbound-filter.test.ts` pattern): catch cap boundary, byte
  measurement, stringify throws, frame-class routing (core / plugin /
  transcript / other), order, never-buffered oversize, `sendIfOpen`
  all-or-nothing, aggregated `frame_oversize` reports across a reconnect;
  miss the real gateway.
- `extractTurnStats` (existing, pure, `packages/shared/src/stats-extractor.ts`):
  catches that a redacted `turn_end` still yields usage and `contextUsage`;
  misses the forwarding.
- Server `bridge_diagnostic` handling in `event-wiring.ts` (existing,
  `createServer` test seam): catches the `frame_oversize` log line with the
  session id; misses the bridge.
- `pi-gateway` with a real `ws` client (existing, `pi-gateway-*.test.ts`): catch
  the attributed log line, no uncaught exception, other session unaffected; miss
  the bridge.
- Docker harness with a real pi (existing, `tests/e2e`): catches the end-to-end
  loop (no rejection, no wipe, turn completes) on a large session; misses
  nothing above but is slow.

## Open Questions

- Should `agent_end.messages` (all messages of the run, unconsumed downstream)
  get the same strip? Not measured as an oversize source; the frame cap already
  prevents socket loss. Deferred to a follow-up measurement.
