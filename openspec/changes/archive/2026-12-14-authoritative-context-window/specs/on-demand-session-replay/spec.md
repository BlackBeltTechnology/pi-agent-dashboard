## MODIFIED Requirements

### Requirement: Replay accepts a caller-supplied contextWindow override
The system SHALL allow callers of `replayEntriesAsEvents(sessionId, entries, knownContextWindow?)` to supply an optional `knownContextWindow` value. When provided, the `contextUsage.contextWindow` field of every synthesized `stats_update` that carries `contextUsage` (assistant-message stats; non-message usage carries none) SHALL be set to that value; when omitted, the system SHALL fall back to `inferContextWindow(currentModel)`.

The server's replay paths (`directoryService.loadSessionEvents` and the retained-transcript hydration) SHALL forward a resolved window as `knownContextWindow`. That is the persisted `session.contextWindow` when it applies to the session's current model and is not heuristic-sourced; otherwise the server model-registry window for that model when known; otherwise a same-model heuristic value; otherwise nothing, so the replay falls back to the heuristic. A persisted window belonging to a different model SHALL NOT be forwarded. Windows carried by replayed events SHALL NOT be written back as the session's context window.

Rationale: pi's `.jsonl` has no persisted `contextUsage`, so without the override every replayed `stats_update` for a Claude session reports `200_000` even when the session ran on a 1M variant. This causes a visible flicker from `1M` → `200k` whenever a browser opens an ended session, until the next live `turn_end` arrives.

#### Scenario: Replay uses knownContextWindow when provided
- **GIVEN** an ended session with persisted `contextWindow: 1_000_000` in `.meta.json`
- **WHEN** the server's `loadSessionEvents` calls `replayEntriesAsEvents(sessionId, entries, 1_000_000)`
- **THEN** every emitted `stats_update` carrying `contextUsage` SHALL have `contextUsage.contextWindow` equal to `1_000_000`

#### Scenario: Replay falls back to inference when override is undefined
- **GIVEN** a caller that does not supply `knownContextWindow`
- **WHEN** `replayEntriesAsEvents` synthesizes a `stats_update` for an assistant message with `usage.totalTokens > 0` after a `model_change` to `claude-sonnet-4-20250514`
- **THEN** the emitted `stats_update.contextUsage.contextWindow` SHALL equal `inferContextWindow("claude-sonnet-4-20250514")` (`200_000`)

#### Scenario: Server forwards persisted contextWindow through subscription replay
- **GIVEN** a browser subscribes to an ended session whose `Session.contextWindow` is `1_000_000`
- **WHEN** `subscription-handler` invokes `directoryService.loadSessionEvents(sessionId, sessionFile, 1_000_000)`
- **THEN** every synthesized `stats_update` event delivered to the browser that carries `contextUsage` SHALL carry `contextUsage.contextWindow: 1_000_000`

#### Scenario: Server forwards the registry window when nothing is persisted
- **GIVEN** a session with no persisted `contextWindow` whose model the server registry reports with `contextWindow: 1_000_000`
- **WHEN** a browser subscribes and the server replays its history
- **THEN** every synthesized `stats_update` carrying `contextUsage` SHALL carry `contextUsage.contextWindow: 1_000_000`

#### Scenario: Stale other-model window is not forwarded
- **GIVEN** a session whose persisted `contextWindow: 1_000_000` applies to model M1 while the session's current model is M2, which the server registry reports at `200_000`
- **WHEN** a browser subscribes and the server replays its history
- **THEN** every synthesized `stats_update` carrying `contextUsage` SHALL carry `contextUsage.contextWindow: 200_000`

#### Scenario: Registry window beats a same-model heuristic value
- **GIVEN** a session whose persisted `contextWindow: 200_000` is heuristic-sourced for its current model, which the server registry reports at `1_000_000`
- **WHEN** a browser subscribes and the server replays its history
- **THEN** every synthesized `stats_update` carrying `contextUsage` SHALL carry `contextUsage.contextWindow: 1_000_000`
