# Tasks

## 1. Measurement and baseline

Blocked by: none

- [x] 1.1 Write `scripts/measure-live-bandwidth.mjs`: authenticated headless `/ws` client; subscribes up to 12 sessions; optional second socket that sends `visible_transcripts`; reports decoded bytes/s, wire bytes/s (socket `bytesRead`) and `message_update` frames/bytes by sub-type; sends nothing else that changes session state. Verify it prints these against the local server.
- [x] 1.2 Run it against the local and remote servers and add the sub-type split and both byte rates to design.md Baseline. Verify the table is filled from the script output.

## 2. Phase A: the server holds hidden snapshots

Blocked by: 1

- [x] 2.1 Seam live-delivery module (new): write failing fake-timer tests for hold, replace, fixed 2 s window, release on barrier and on becoming visible, discard, undeclared pass-through, slimming and `coalescedFrom`. Verify they fail.
- [x] 2.2 Seam shared reducer: write a failing equivalence test over `fixtures/replay-streams.ts` plus text→tool, thinking→text and toolcall-delta streams, comparing state at every non-snapshot event. Verify it fails.
- [x] 2.3 Seam `createBrowserGateway`: write failing tests for an undeclared socket (stream unchanged), broadcast `command_feedback` after a held snapshot, prompt after a held snapshot, resubscribe (no stale frame), malformed and oversize declarations. Verify they fail.
- [x] 2.4 Add `visible_transcripts` and `EventMessage.coalescedFrom` to `browser-protocol.ts`; register tier `observe`, scope `non-session`, road classification and the MCP denylist entry. Verify the classification coverage tests pass.
- [x] 2.5 Export the snapshot and thinking predicates from `collapse-snapshot-runs.ts` and implement the live-delivery module. Verify 2.1, 2.2 and the existing collapse tests pass.
- [x] 2.6 Wire it into the gateway: `broadcastEvent`, the barrier at both per-socket send paths and `sendToSubscribers`, discard on subscribe/replay/unsubscribe/reset/close. Verify 2.3 and the dropped-frame tests pass.
- [x] 2.7 Add the omitted-snapshot counter to the health dropped-frame stats, outside the totals. Verify with a test.
- [x] 2.8 Update the `AGENTS.md` rows of the touched server and shared files. Verify each new file has a row.

## 3. Phase A: the client declares and tolerates omissions

Blocked by: 2

- [x] 3.1 Seam `createReplayPersister`: write failing tests for declared omission, real gap and loss before an omission. Verify they fail.
- [x] 3.2 Pass `coalescedFrom` from `useMessageHandler.ts` to `record` and apply design D3 without persisting the field. Verify 3.1 and existing persister tests pass.
- [x] 3.3 Seam dispatcher (new): write failing jsdom tests for connect, mount, unmount, two views of one session, hidden page. Verify they fail.
- [x] 3.4 Add the ref-counted registry and dispatcher; register from `ChatView`. Verify 3.3 passes and `ui:chat-view` declares its session.
- [x] 3.5 Seam Playwright: add a `tests/e2e/` spec that streams in a hidden session, switches to it and sees the full transcript, then reloads and sees the same. Verify with `npm run test:e2e`.
- [x] 3.6 Delegate to DocScribe: record design D1 and D2 in `docs/architecture.md`. Verify the section exists.
- [x] 3.7 Update the touched client `AGENTS.md` rows. Verify each new file has a row.
- [x] 3.8 Run `npm test`, then build and restart (coordinate: other sessions use the checkout). Run the script with a declared and an undeclared socket at once, local and remote. Record both rates in design.md; target at least 80% lower.

## 4. Phase B: compression on the browser socket

Blocked by: 1

- [x] 4.1 Seam `createBrowserGateway`: write failing tests for negotiation with no context takeover, a client without the extension, the 16 KB threshold (wire bytes), order of large then small, and shedding with a paused reader. Verify they fail.
- [x] 4.2 Add the `perMessageDeflate` options from design D7 to the browser `WebSocketServer`. Verify 4.1 passes.
- [x] 4.3 Run the browser-gateway load, budget, dropped-frame and critical-frame tests. Verify they pass.
- [x] 4.4 Update the `browser-gateway.ts` `AGENTS.md` row. Verify it names the compression settings.
- [x] 4.6 Found while measuring: pace concurrent session replays on the shared send buffer (`sendEventBatches` waits before each batch). Verify with `replay-burst-backpressure.test.ts`, with and without compression.
- [x] 4.5 Restart the remote server, run the script and record wire/decoded ratio, CPU and RSS with 12 sessions before and after in design.md; target ratio at most 0.6 and no steady RSS growth over 30 minutes. Result: done on both servers; the ratio (0.40) comes from the local one, because nothing streamed on the remote (5 sessions) during its 30 minutes. No CPU figure from before under the same load.
