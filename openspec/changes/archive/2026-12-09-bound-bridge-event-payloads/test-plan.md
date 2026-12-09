# Test Plan — bound-bridge-event-payloads

Stage: design   Generated: 2026-12-09

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | catch-all exc. 5 / "turn_end is forwarded without its boundary payload" | EP (kept vs dropped fields) | L1 | automated | pi `turn_end` with `context` (contextEntries/contextMessages/llmMessages), `entries:[{type:"custom"}]`, 2 `toolResults`, `turnIndex:3`, `message`, `messageEntryId`, `toolResultEntryIds`, `continue:false`, `outcome` | turn_end redaction helper called | copy has no `context`/`entries`/`toolResults`; every other field deep-equal to input |
| E2 | catch-all "Redaction never mutates pi's event" | invariant | L1 | automated | same `turn_end` object | redaction helper called, then input inspected | input still has `context`, 1 `entries`, 2 `toolResults` |
| E3 | catch-all "session_before_compact … without branch arrays" | EP | L1 | automated | `session_before_compact` with `branchEntries:[3]`, `preparation:{messagesToSummarize:[2], turnPrefixMessages:[1], firstKeptEntryId:"e9", tokensBefore:1000}`, `reason:"threshold"`, `willRetry:false`, `customInstructions:"x"` | compact redaction helper called | no `branchEntries`, no `preparation.messagesToSummarize`/`turnPrefixMessages`; `reason`, `willRetry`, `customInstructions`, `preparation.firstKeptEntryId`, `preparation.tokensBefore` unchanged; input `preparation` still has both arrays |
| E4 | catch-all "session_before_tree … without entries to summarize" | EP | L1 | automated | `session_before_tree` with `preparation:{entriesToSummarize:[2], targetId:"t", oldLeafId:"o", userWantsSummary:true}` | tree redaction helper called | no `preparation.entriesToSummarize`; `targetId`, `oldLeafId`, `userWantsSummary` unchanged |
| E5 | catch-all "agent_before_settle is forwarded without its boundary payload" | EP | L1 | automated | `agent_before_settle` with `context`, `entries:[1]`, `continue:true`, `outcome:"completed"` | `redactBeforeSettleContext` called | no `context`, no `entries`; `continue`, `outcome` unchanged |
| E6 | bridge-extension "turn_end without contextUsage is still redacted" | decision table (usage present/absent) | L1 | automated | fake pi emits `turn_end` with `context`/`entries`/`toolResults`, `ctx.getContextUsage()` returns `undefined` | enriched forwarder handles the event | exactly one `event_forward` sent; `data` has no `contextUsage`, `context`, `entries`, `toolResults`; has `turnIndex` and `message` |
| E7 | bridge-extension "turn_end forwarded with contextUsage enrichment" | decision table | L1 | automated | same event, `getContextUsage()` returns `{tokens:46056, contextWindow:1000000}` | enriched forwarder handles the event | exactly one `event_forward`; `data.contextUsage` equals the returned object; no `context`/`entries`/`toolResults` |
| E8 | bridge-extension "Context stats still update after redaction" | EP | L1 | automated | redacted `turn_end` data `{message:{role:"assistant", usage:{input:10, output:5, cost:{total:0.01}}}}` + `contextUsage.tokens:46056` | `extractTurnStats` called | returns `tokensIn:10`, `tokensOut:5` and `contextUsage.tokens:46056` |
| E9 | catch-all pass-through wiring | EP | L1 | automated | fake pi emits `session_before_compact` and `session_before_tree` with their arrays | pass-through forwarder handles each | each forwarded `event_forward.data` lacks the stripped fields of E3/E4 |
| E10 | frame cap "Frame under the cap is sent unchanged" | BVA (nominal) | L1 | automated | `event_forward` serializing to 1 MiB | `send()` on an open fake socket | socket receives a string byte-identical to `JSON.stringify(frame)` |
| E11 | frame cap "Frame exactly at the cap" | BVA (max) | L1 | automated | frame serializing to exactly 67 108 864 bytes | `send()` | socket receives it unchanged |
| E12 | frame cap (just above max) | BVA (max+1) | L1 | automated | core `event_forward` serializing to 67 108 865 bytes via one string leaf | `send()` | no string over 67 108 864 bytes is written; a shortened frame is written |
| E13 | frame cap "Multi-byte text is measured in bytes" | BVA (encoding) | L1 | automated | frame of 30 000 000 `≈` chars (3 bytes each, 90 MB UTF-8, under 64 Mi chars) | `send()` | treated as over the cap (shortened), not sent raw |
| E14 | frame cap "Over-cap frame is not buffered raw while disconnected" | state-transition | L1 | automated | socket CLOSED; core `event_forward` of 70 MiB | `send()`, then reconnect flush | buffered and flushed frames are all ≤ 64 MiB |
| E15 | shortening "112 MiB Agent tool result keeps its row identity and usage" | EP | L1 | automated | `tool_execution_end` `{toolCallId:"c1", toolName:"Agent", isError:false, result:{details:{agentId:"a1", tokensUsage:{input:1,output:2,total:3}, entries:[174 entries, each output carrying a 640 KiB base64 image in content + structuredContent]}}}` ≈ 112 MiB | shortening module run | result ≤ 64 MiB; `toolCallId`, `toolName`, `isError`, `agentId`, `tokensUsage` deep-equal; `entries.length === 174` |
| E16 | shortening "Message images are the last bytes emptied" | decision table (stage order) | L1 | automated | `message_end` with a 10 MiB image in `message.content` and 80 MiB of image bytes in `message.details` | shortening module run | `message.content` image `data` unchanged; every `message.details` image has `data:""`, `imageTruncated:true`; last stage reported = 1 |
| E17 | shortening "Emptied image blocks follow the server store's truncation contract" | EP (flat shape) | L1 | automated | over-cap frame whose only large leaf is `{type:"image", data:"<70 MiB base64>", mimeType:"image/png"}` outside `message.content` | shortening module run | block becomes `{type:"image", data:"", mimeType:"image/png", imageTruncated:true}` at the same array index |
| E18 | shortening "Nested image shape is emptied inside its source wrapper" | EP (nested shape) | L1 | automated | `{type:"image", source:{type:"base64", media_type:"image/jpeg", data:"<70 MiB>"}}` | shortening module run | `source.data:""`, `source.type` and `media_type` unchanged, `imageTruncated:true`; `imageBlockData()` returns `""` |
| E19 | shortening "A pending attachment placeholder is never touched" | EP | L1 | automated | over-cap frame containing `{type:"image", data:"", attachmentId:"<64 hex>", attachmentState:"pending"}` plus a 70 MiB string elsewhere | shortening module run | placeholder deep-equal to input (no `imageTruncated`, `attachmentId` kept) |
| E20 | shortening "Long text keeps a prefix" | BVA (4 000 / 4 001 chars) | L1 | automated | over-cap frame with a 5 MiB tool-output string, a 4 000-char string and a 4 001-char string outside `message.content` | shortening reaches stage 2 | 5 MiB string = first 4 000 chars + marker containing `5242880`; 4 000-char string unchanged; 4 001-char string cut |
| E21 | shortening "Turn usage survives shortening" | EP | L1 | automated | over-cap `turn_end` with `message.usage`, `turnIndex:7`, `contextUsage` and an 80 MiB string | shortening module run | `message.usage`, `turnIndex`, `contextUsage` deep-equal |
| E22 | shortening "Frame envelope is never altered" | EP | L1 | automated | over-cap core `event_forward` `{replay:true, sessionId:"s", event:{eventType:"message_end", timestamp:123, data:{…80 MiB…}}}` | shortening module run | `type`, `sessionId`, `replay`, `event.eventType`, `event.timestamp` unchanged |
| E23 | shortening "Shortening never mutates pi's event" | invariant | L1 | automated | frame object sharing nested `message` with a retained reference | shortening module run, retained reference inspected | retained object still holds every original string and image byte |
| E24 | shortening withhold verdict (stage 5 insufficient) | BVA (beyond stage 5) | L1 | automated | core `event_forward` whose `data` is an object with 1 000 000 keys, each a 100-char string (≈ 110 MiB, no arrays, no strings > 4 000) | shortening module run | verdict = withhold; no output frame |
| E25 | shortening cost bound (design D2) | count | L1 | automated | 112 MiB frame of E15 | shortening module run with `JSON.stringify` spied | at most 2 serializations inside the module |
| E26 | frame cap "Shortened frame keeps its position" | state ordering | L1 | automated | `tool_execution_start` (small), over-cap `tool_execution_end`, `message_end` (small) | three `send()` calls | socket receives start, shortened end, message_end in that order |
| E27 | withhold "Over-cap plugin event is withheld, not shortened" | decision table (frame class) | L1 | automated | `event_forward` with `pluginId:"subagents"` serializing to 70 MiB | `send()` | no frame written for it; next small frame is written |
| E28 | withhold "Over-cap asset is withheld, later frames flow" | decision table | L1 | automated | `asset_register` of 70 MiB, then `session_heartbeat` | two `send()` calls | only `session_heartbeat` reaches the socket |
| E29 | withhold "Over-cap transcript chunk is refused, not truncated" | decision table | L1 | automated | `transcript_chunk` `{entries:["<117 MiB line>"], cursor:{…}, complete:false, restarted:false}` | `send()` | socket receives a `transcript_chunk` with `entries:[]` and `refused.cause === "frame_oversize"`; no entry string written |
| E30 | withhold "Synchronous send writes all or nothing" | decision table | L1 | automated | outbound filter returning [small frame, 70 MiB `asset_register`] on an OPEN socket | `sendIfOpen()` | returns `false`; zero frames written |
| E31 | report "Diagnostic for a shortened event" | EP | L1 | automated | open socket; 196 MiB core `turn_end` `event_forward` | `send()` | a `bridge_diagnostic` `event:"frame_oversize"` is written with detail containing `type=event_forward`, `eventType=turn_end`, `count=1`, `bytes=`, `stage=`, `sent=`, `cap=67108864` |
| E32 | server logs `frame_oversize` with session id | EP | L1 | automated | server test harness; registered session `S` | bridge sends `bridge_diagnostic` `{event:"frame_oversize", detail:"type=event_forward …"}` | server log contains `[bridge-transport] session=S frame_oversize: type=event_forward` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | report "Reports survive a down socket under a full send buffer" | state-transition (open → closed → reopen) | L1 | automated | socket CLOSED; 40 over-cap core `turn_end` frames, then 10 001 small `event_forward` frames | reconnect, `session_register`, post-flush | after re-register the socket receives one `frame_oversize` for `event_forward`/`turn_end` with `count=40`; the report is cleared only after that write |
| F2 | report "Endpoint diagnostics are not displaced" | state-transition | L1 | automated | an `endpoint_resolved` diagnostic recorded through transport diagnostics while CLOSED; 40 over-cap frames while CLOSED | reconnect + re-register | socket receives both the `endpoint_resolved` diagnostic and the aggregated `frame_oversize` |
| F3 | end-to-end: no oversize loop on a large session (proposal Why; bridge-extension; catch-all exc. 5) | state-convergence | L3 | automated | Docker harness, seeded faux model, `spike_bloat` fixture tool returning a 40 MiB text result | `sendPrompt(page, "[[faux:spike-bloat]] tell me the details")` | chat converges to the scripted reply `spike bloat done`; the session's earlier messages stay rendered (no `No messages yet` reset); harness `server.log` has no `frame rejected` and no `Max payload` line for the session |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | frame cap "Serialization failure does not throw out of the send path" | fault injection (abort) | L1 | automated | `event_forward` whose `data` contains a circular reference; a second with a `BigInt` | `send()` each | `send()` does not throw; no frame written for either; a `frame_oversize` report with `bytes=unserializable` and `sent=withheld` is produced |
| X2 | frame cap (string-length limit) | fault injection (abort) | L1 | automated | `JSON.stringify` stubbed to throw `RangeError: Invalid string length` for one core frame | `send()` | does not throw; frame handled as over-cap (shortened from the object or withheld) and reported |
| X3 | gateway "Oversized frame from a registered bridge" | fault injection (abort) | L1 | automated | real `ws` client registered as session `S` writes a raw frame header declaring a 101 MiB payload | gateway receives it | exactly one log line `[gateway] frame rejected session=S code=WS_ERR_UNSUPPORTED_MESSAGE_LENGTH reason=Max payload size exceeded`; a `process.on("uncaughtException")` spy is never called |
| X4 | gateway "Rejection before registration" | fault injection | L1 | automated | unregistered unix-socket client writes the same oversize header | gateway receives it | log line names the transport (`session=unix`) instead of a session id |
| X5 | gateway "Other sessions are unaffected" | fault injection (isolation) | L1 | automated | sessions `S` and `T` registered; `S` sends the oversize header | then `T` sends an `event_forward` | `T`'s socket stays OPEN and its event is processed (session T's event count increments) |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | proposal Why (host recovery) | real-data check | — | manual-only | host RackAI session `01a2405e…` (319 MB) and session `01a23b2f…` (112 MiB Agent results) after deploy + `npm run reload` | open each session page and prompt once | [judgment on real user data: chat history renders and stays; `server.log` shows no new `Max payload` / `frame rejected` for them — not reproducible in CI] |

---

## Coverage summary

- Requirements covered: 7/7 (bridge-frame-size-limit 4, catch-all-event-forwarding 1, bridge-extension 1, pi-gateway-transport 1; every spec scenario mapped) + design D2 cost bound
- Scenarios by class: edge 32 · perf 0 · frontend 3 · error 5 · manual 1
- Scenarios by level: L1 39 · L2 0 · L3 1
- Scenarios by disposition: automated 40 · manual-only 1

## New infra needed

- L3 fixture: `qa/fixtures/spike-bloat.ext.ts` (tool returning a 40 MiB text result) + a `spike-bloat` scenario in `qa/fixtures/faux-scenarios.ts`, staged by `docker/test-entrypoint.sh` under `PI_E2E_SEED=1` like the other fixture extensions. Prototype exists on `spike/turn-end-oversize` (`3d1dffc8a`).
