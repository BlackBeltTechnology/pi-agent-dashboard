# Proposal

Status: draft, not approved. Depends on `harden-protocol-reconnect`.

## Why

On every reconnect the bridge replays the whole session branch before the server can say what it already holds.

- The server decides on `session_register` whether to skip the wipe (`decideSkipWipe`). When it skips, it drops every replayed event on arrival. The bridge is never told.
- In one `server.log` (757 registers) the transcripts behind those replays add up to about 1.8 GB. About 0.9 GB belongs to registers where the server skipped. This is an estimate from current transcript file sizes, not measured wire bytes.
- One new message since the last register is enough for a full wipe and replay, and every browser viewing the session reloads its transcript.

## What Changes

- The server answers a register with a replay plan: `none` (it holds this exact branch), `after <entryId>` (it holds a prefix), or `full`.
- The bridge sends only what the plan asks for. The server does not wipe for `none` and `after`.
- Both sides announce support through the existing capability fields: `session_register.capabilities` and `dashboard_identity.features`. There is no new version handshake.
- An unknown message type is logged once per type and connection on both sides instead of being ignored.
- Mockup: skipped — no visual change.

Non-goals: acknowledging commands, a message registry, a binary format, per-frame sequence numbers.

## Capabilities

### New Capabilities

- `bridge-replay-negotiation`: how server and bridge agree on what a reconnect replays.

### Modified Capabilities

- `incremental-event-sync`, `event-wiring`: skip-wipe becomes the plan `none` (deltas to be written after approval of the design).

## Discipline Skills

- `doubt-driven-review`: a wrong prefix decision loses transcript rows silently.
- `performance-optimization`: measure replayed bytes before and after.
- `observability-instrumentation`: replay plan and byte counters.
- `stable-tests`: reconnect timing tests.

## Impact

- Shared `protocol.ts`; bridge `session-sync.ts`, `bridge.ts`; server `event-wiring.ts`, `hydration-state.ts`, `replay-exit-controller.ts`; the ACP adapter must keep full replay.
- Compatibility: if either side lacks support, behaviour is today's full replay.
- Migration: none. Rollback: stop announcing the feature; both sides fall back to full replay.
- Docs: none - no user-visible behaviour change.
