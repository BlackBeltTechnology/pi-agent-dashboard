# Test Plan: authoritative-context-window

Stage: design   Generated: 2026-07-11

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | session-context-window: Bridge reports window / Unknown omitted | EP+BVA | L1 | automated | stub ctx variants: `getContextUsage().contextWindow` = 1_000_000; = 0 with `modelRegistry.find()` → 200_000; all absent; `getContextUsage` throws with `ctx.model.contextWindow` = 128_000; NaN / -1 / Infinity everywhere | `resolveBridgeContextWindow(ctx)` | returns 1_000_000; 200_000; `undefined`; 128_000; `undefined` respectively |
| E2 | Bridge reports window: Fresh session at register | state | L1 | automated | ctx with model `anthropic/claude-opus-4` and `getContextUsage().contextWindow` 1_000_000 | `session_start` lifecycle register | the sent `session_register` has `model` and `contextWindow: 1000000`; with no valid window the key is absent (`"contextWindow" in msg === false`) |
| E3 | Bridge reports window: Model switch / dedup | state-transition | L1 | automated | bridge context with lastModel=M1, lastContextWindow=1_000_000 | `sendModelUpdateIfChanged` with (a) M2 at 200_000, (b) M1 at 1_000_000 again, (c) M1 at 400_000 | (a) one `model_update {model:M2, contextWindow:200000}`; (b) no send; (c) one send with 400000 |
| E4 | Bridge reports window: Reconnect replay | state | L1 | automated | `bc.cachedCtx` with a branch of 2 assistant messages with usage, window 1_000_000 | `replaySessionEntries(bc)` | every sent `stats_update` has `contextUsage.contextWindow === 1000000` |
| E5 | Bridge: incoming ctx on session switch | state-transition | L1 | automated | outgoing ctx model M1 at 200k; incoming ctx model M2 at 1M | `handleSessionChange(bc, incomingCtx)` | the register sends `model: M2, contextWindow: 1000000` (never M1 or 200k paired) |
| E6 | Context window wire input is validated | EP+BVA | L1 | automated | values 1, 100_000_000, 100_000_001, 0, -1, 1.5, NaN, Infinity, "1000000", 1e12, undefined | `normalizeWindow(x)` | 1 → 1; 100_000_000 → 100_000_000; every other → `undefined` |
| E7 | Source precedence | decision-table | L1 | automated | stored ∈ {none, bridge 1M@M, registry 1M@M, heuristic 200k@M, untagged 1M@M, bridge 1M@M_other} × candidate ∈ {bridge 400k, registry 1M, registry 500k, heuristic 200k} with model M | `decideContextWindow(stored, candidate, M)` | applies exactly when stored is none, or bound to another model, or the candidate rank ≥ stored rank with a different value; returns `null` for identical values; untagged ranks as registry |
| E8 | Registry window lookup / fallback marker | EP | L1 | automated | settled snapshot with: `a/m1` 1M native; `a/m2` 128k `contextWindowDefaulted`; `a/m3` native window but missing reasoning (aggregate metadataSource=fallback); `a/m4` defaulted then override sets 300k | `registryWindow(model)` for each, plus unsettled registry | 1M; `undefined`; m3's native window; 300k; `undefined` when unsettled |
| E9 | Fallback marker at synthesis sites | EP | L1 | automated | custom provider discovery with no advertised window (anthropic-messages); a models.json block model without `contextWindow`; the same block with a `modelOverrides.contextWindow` | build registry | first two entries have `contextWindowDefaulted: true`; the override entry has `false` and the override value |
| E10 | Heuristic last resort / D8 unify | EP | L1 | automated | `anthropic/claude-opus-4`, `claude-sonnet-4`, `deepseek/deepseek-chat`, `openai/gpt-4o`, `google/gemini-2.5-pro`, `o3-mini`, `undefined`, a provider prefix containing `o3` with a non-matching id | `inferContextWindow(x)` | 200k, 200k, 128k, 128k, 1M, 200k, 200k, and the provider segment never triggers a rule |
| E11 | Model binding: model change invalidates | state-transition | L1 | automated | session model M1 with bridge 1M@M1; registry knows M2 = 200k | `model_update {model:M2}` without a window via event-wiring (after pi-gateway pre-wrote `model`) | session `contextWindow` 200_000, source `registry`, `contextWindowModel` M2; the `session_updated` broadcast includes `contextWindow: 200000` |
| E12 | Model binding via model_select | state-transition | L1 | automated | session bridge 1M@M1; registry M2 = 200k | live `model_select` event_forward to M2, both normally and inside the replay-skip window | the window is re-resolved to 200k@M2 in both branches; the exitReplay broadcast carries `contextWindow: 200000` |
| E13 | Model binding: reattach with a different model | state-transition | L1 | automated | in-memory session bridge 1M@M1 | `session_register {model:M2}` without a window | window re-resolved for M2 (registry, else heuristic); not 1M |
| E14 | Idle session shows true window | state | L1 | automated | empty registry, a fresh session | `session_register {model:"anthropic/claude-opus-4", contextWindow:1000000}`, then `contextTokens` 50_000 | session `contextWindow` 1_000_000, source `bridge`; `buildContextUsageMap` → `{tokens:50000, contextWindow:1000000}` |
| E15 | Replayed turn-end does not set window | state | L1 | automated | session bridge 1M@M | `turn_end` event_forward with `replay:true` carrying `contextUsage {tokens:10, contextWindow:200000}` | tokensIn and cost accumulate; `contextWindow` stays 1_000_000 |
| E16 | Malformed live turn_end window | EP | L1 | automated | session bridge 1M@M | live `turn_end` with `contextUsage.contextWindow: -1` | session window stays 1M; the synthesized `stats_update.contextUsage.contextWindow === 1000000` |
| E17 | Old bridge against new server | state | L1 | automated | registry settled with M = 1M | `session_register {model:M}` without `contextWindow` | no throw; window 1M with source `registry` |
| E18 | Replay forward precedence (on-demand-session-replay) | decision-table | L1 | automated | sessions: bridge 1M@M; heuristic 200k@M with registry M=1M; bridge 1M@M1 while current M2 (registry 200k); nothing stored with registry 1M; nothing stored and no registry | subscribe → `loadSessionEvents` / `readRetainedTranscript` | `knownContextWindow` passed = 1M; 1M; 200k; 1M; `undefined` |
| E19 | Replayed windows not written back | state | L1 | automated | session registry 1M@M; replay events report 200k | subscription load completes | tokens and cost update; `contextWindow`, source and model binding unchanged |
| E20 | meta-json: stale re-extract preserves bridge value | state | L1 | automated | `.meta.json` model M, contextWindow 1M, source bridge; jsonl newer than cachedAt | scanner re-extract | contextWindow 1M persisted |
| E21 | meta-json: version re-extract preserves legacy untagged | state | L1 | automated | legacy `.meta.json` (no source, no contextWindowModel, no extractor version) model M, 1M; registry unsettled | scanner re-extract | contextWindow 1M; `contextWindowModel` backfilled to M |
| E22 | meta-json: model change adopts inferred | state | L1 | automated | meta model `openai/gpt-4o` 128k; jsonl now `anthropic/claude-sonnet-4-20250514`; registry does not know it | scanner re-extract | model updated; contextWindow 200_000, source heuristic |
| E23 | meta-json: first-extract prefers registry / infers otherwise | EP | L1 | automated | jsonl without meta; (a) settled registry knows model = 1M; (b) registry unsettled | scanner first-extract | (a) 1M source registry; (b) `inferContextWindow(model)` source heuristic |
| E24 | meta-json: heuristic-marked upgraded | state | L1 | automated | meta heuristic 200k@M; settled registry M = 1M | scanner re-extract | 1M source registry |
| E25 | Usage displays use the resolved window (D7) | decision-table | L1 | automated | reducer state `{tokens:50000, contextWindow:200000}` × session `{contextWindow:1000000}`; session window absent; session window 0 | `buildContextUsageMap` | window 1M with tokens 50000; falls back to 200k when the session window is absent or 0 |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Usage displays: model switch updates ring immediately | state-convergence | L1 | automated | context-usage map from reducer state 1M plus session update `{model:M2, contextWindow:200000}` | apply `session_updated` | the map converges to window 200_000 without any `turn_end` (remapped L3 → L1: the observable is the map the ring reads; no harness needed) |
| F2 | Idle Opus 1M session ring | visual | — | manual-only | real pi Opus 1M session, idle, dashboard restarted | open the dashboard without prompting | [judgment: the ring tooltip reads "/ 1M" and the card bar and header ring agree] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Registry becoming ready upgrades lower-tier values | fault-injection (delay) | L1 | automated | registry discovery delayed (deferred `registryIdle`) with 3 in-memory sessions: heuristic 200k@M, untagged 200k@M, bridge 400k@M; registry M = 1M | resolve `registryIdle` | the settle hook fires once; the first two become 1M source registry and are persisted plus broadcast once each; the bridge session is unchanged; no hook fires before idle |
| X2 | Registry settle: reconcilePackageProviders resolves early | fault-injection (delay) | L1 | automated | `reconcilePackageProviders()` resolves while discovery is pending | call reconcile | no snapshot or settle callback until `registryIdle()` resolves |
| X3 | Registry dispose race | fault-injection (abort) | L1 | automated | settle pending | `disposeModelRegistry()` then idle resolves | listener not invoked (generation dropped) |
| X4 | Sessions loaded after settle are resolved on load | state | L1 | automated | registry settled with M = 1M; archived meta heuristic 200k@M; seeded discovered history of model M | `unarchiveSession`, `seedDiscoveredHistory` | both restored sessions hold 1M source registry immediately |
| X5 | Boot registry build failure | fault-injection (abort) | L1 | automated | `getModelRegistry()` rejects in the deferred boot build | server boot | boot completes; error logged; sessions keep their heuristic or bridge values |

## Coverage summary

- Requirements covered: session-context-window 8/8 (bridge reports, precedence, binding, validation, displays, compat, plus load and settle scenarios), on-demand-session-replay 1/1, meta-json-session-cache 1/1, server-side-event-processing 1/1
- Scenarios by class: edge 25 · perf 0 · frontend 2 · error 5
- Scenarios by level: L1 31 · L2 0 · L3 0 (F1 remapped L3 → L1)
- Scenarios by disposition: automated 31 · manual-only 1

## New infra needed

- none (stub ctx and the fake registry follow existing patterns in `session-sync.test.ts` and `registry-singleton-seam.test.ts`)
