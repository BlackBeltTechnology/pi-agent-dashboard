# Proposal

## Why

On every reconnect the bridge replays the whole session branch before the server can say what it already holds.

- The server decides on `session_register` whether to keep its stored events (`decideSkipWipe`). When it keeps them, it drops every replayed event on arrival, but the bridge is never told and sends them all.
- In one `server.log` (757 registers) the transcripts behind those replays add up to about 1.8 GB, of which about 0.9 GB belongs to registers where the server kept its store. This is an estimate from transcript file sizes, not measured wire bytes.
- The usual trigger is a short disconnect of idle sessions, for all of them at once.

## What Changes

- A reconnecting bridge with an idle agent asks for a replay plan on `session_register`. The server answers `replay_plan`: `none` (it holds this exact branch) or `full`.
- On `none` the bridge sends no history. Everything else of the reconnect is unchanged.
- The bridge asks only if the server announced the feature on an earlier connection, and falls back to a full replay when no answer arrives within 2 s.
- The gateway logs events and bytes received per replay, so the saving can be measured.
- Mockup: skipped — no visual change.

Non-goals: sending only the entries after a known point (design D5), per-frame sequence numbers, command acknowledgements, a message registry, logging of unknown message types.

## Capabilities

### New Capabilities

- `bridge-replay-negotiation`: how server and bridge agree on whether a reconnect replays the branch.

### Modified Capabilities

None. The skip-wipe decision itself is unchanged.

## Discipline Skills

- `doubt-driven-review`: a wrong `none` loses transcript rows silently.
- `performance-optimization`: replayed bytes before and after.
- `observability-instrumentation`: plan and byte log lines.
- `stable-tests`: reconnect timing tests.

## Impact

- Shared `protocol.ts`; bridge `replay-plan.ts` (new), `connection.ts`, `session-sync.ts`, `bridge.ts`; server `event-wiring.ts`, `hydration-state.ts`, `pi-gateway.ts`.
- Compatibility: an old bridge never asks, an old server never announces; both cases replay in full as today. The ACP adapter never asks.
- Migration: none. Rollback: revert; or stop announcing the feature, and every bridge replays in full.
- Docs: `docs/architecture.md` (Reconnect recovery).
