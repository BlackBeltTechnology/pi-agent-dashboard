# Proposal

## Why

The context ring and bar divide the session's used tokens by a context-window size. Except for the live `turn_end` path, every source of that size is a hardcoded guess from the model name (`inferContextWindow`), and the guess sets every Claude model to 200k. The guess comes from the bridge's own replay on reconnect or restore, the server's on-demand replay, and the scanner. The client also prefers the event-derived value over the session's. So an idle, reconnected or rescanned Opus or Sonnet session with a 1M window shows about 25% when the real figure is about 5%. The true value is available in pi (`ctx.getContextUsage()` / `ModelRegistry`) and in the server's model registry, but neither is used until a turn ends.

## What Changes

- **Bridge sends the real window (option 2).** `session_register` (every send site that carries a model; the provisional pre-commit register is out of scope) and `model_update` carry an optional `contextWindow`, resolved from pi in this order: `ctx.getContextUsage()?.contextWindow` (which covers routed and virtual models), then `ctx.modelRegistry.find(provider,id)?.contextWindow`, then `ctx.model?.contextWindow`. Only positive finite values are sent.
- **Bridge replay uses it.** The bridge's own history replay (`replaySessionEntries`) passes that resolved window as `knownContextWindow`, so replayed `stats_update` events no longer carry 200k.
- **Server: one write path and a model-bound window.** After every register, `model_update`, `model_select` and non-replayed `turn_end`, one helper reconciles the window against the session's current model. Binding by model makes this independent of which handler wrote `model` first. The session records `contextWindow`, `contextWindowSource` (`bridge` | `registry` | `heuristic`) and `contextWindowModel` (the model the window applies to). The precedence is bridge or live `turn_end` → server registry (option 1 fallback) → name heuristic. A value whose `contextWindowModel` differs from the current model is stale and is re-resolved. The server validates bridge-sent values.
- **Server registry tier is used even at boot.** Lookups use a sync, credential-independent snapshot taken when the registry *settles* (blocks plus custom discovery), and skip windows the registry synthesized (a new per-field `contextWindowDefaulted` marker at every synthesis site, including the custom-provider discovery floors). On settle and on each refresh, one pass upgrades every non-bridge session. One deferred background registry build runs after boot.
- **Replay windows are derived, never facts.** Server replay paths (on-demand and retained-transcript) forward the stored window only when it is bound to the current model, else the registry window, else nothing (heuristic). Windows from replayed events are no longer written back to the session. A replayed `turn_end` (ACP reconnect) does not set the window. The replay-exit broadcast includes the window.
- **Client: the session window is the denominator.** `buildContextUsageMap` takes the session's `contextWindow` (server-resolved) over the event-derived one, so a model switch or a register correction shows immediately.
- **One heuristic.** `inferContextWindow` becomes a single shared helper, the last resort.
- **Legacy meta.** A persisted window without markers is bound on load to `meta.model` and ranks as registry, so it is upgradeable, because first-extract wrote heuristic values without a marker.
- Mockup: skipped - only the denominator changes (`lib/context-usage.ts`); the ring and bar look the same.

## Capabilities

### New Capabilities
- `session-context-window`: how the dashboard decides a session's context-window size (bridge or live, then server registry, then heuristic), binds it to a model, and keeps or replaces it.

### Modified Capabilities
- `on-demand-session-replay`: server replay forwards the resolved window by tier (a heuristic-tagged persisted value no longer beats a known registry value). The retained-transcript path does the same.
- `server-side-event-processing`: a replayed `turn_end` no longer sets `contextWindow`; live windows are validated; the synthesized `stats_update` carries the validated or resolved window.
- `meta-json-session-cache`: re-extract and first-extract use the registry before the heuristic. A persisted value is preserved only when its rank is at least the candidate's and its model is unchanged. Untagged legacy values are upgradeable.

(`context-usage-bar` rendering and thresholds are unchanged; only the denominator changes.)

## Impact

- **Protocol** (`packages/shared/src/protocol.ts`): optional `contextWindow?: number` on `SessionRegisterMessage` and `ModelUpdateMessage`. Additive.
- **Persistence**: two optional new `.meta.json` and session fields (`contextWindowSource`, `contextWindowModel`) in `packages/shared/src/session-meta.ts` and `packages/shared/src/types.ts`. No migration; absent fields are backfilled on load by the legacy rule.
- **Extension**: `bridge-handlers/lifecycle.ts`, `session-sync.ts` (register sends, `handleSessionChange` uses the incoming ctx, `replaySessionEntries`), `model-tracker.ts`, `bridge-context.ts`/`instance.ts`/`bridge.ts` (`lastContextWindow` dedup state), and a new pure resolver.
- **Server**: `event-wiring.ts` (`accumulateUsage`, `model_update`, `model_select`, the replay-exit broadcast), `session/event-status-extraction.ts`, `session/memory-session-manager.ts` (reattach), `session/session-scanner.ts` (`sessionFromMeta` backfill), `session/session-archive.ts` (unarchive), `session/session-stats-reader.ts`, `session/seed-discovered-history.ts`, `session/session-to-meta.ts`, `persistence/migrate-persistence.ts`, `browser-handlers/subscription-handler.ts`, `model-proxy/registry-singleton.ts` (settle hook + snapshot), `model-proxy/internal-registry.ts` + `models-block-apply.ts` + `custom-provider-discovery.ts` (synthesis marker), `server.ts` (deferred boot build), and a new `session/context-window.ts`.
- **Shared**: `state-replay.ts`, and the shared `inferContextWindow`.
- **Client**: `lib/context-usage.ts` (denominator precedence). There is no visual change.
- Docs: none - only an incorrect denominator is fixed; there is no new or changed UI, setting or command. (Developer docs: `docs/architecture.md` §Context Usage Tracking is updated through DocScribe; this is not end-user docs.)

## Discipline Skills

- `systematic-debugging`: regression tests reproduce the 200k denominator before the fix.
- `security-hardening`: bridge-sent `contextWindow` is untrusted wire input and is validated server-side.
- `doubt-driven-review`: wire-protocol and persisted-meta additions shared by old and new bridges and servers.
