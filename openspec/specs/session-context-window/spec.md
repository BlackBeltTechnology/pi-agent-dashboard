# session-context-window Specification

## Purpose
Defines how the dashboard determines a session's context-window size, which is used as the denominator of context-usage displays. It sets a precedence of sources and binds the value to a model, so the value is correct before the first live turn and never outlives a model change.

## Requirements

### Requirement: Bridge reports the model's context window without a turn
The bridge SHALL include the active model's context-window size, as reported by pi (including the effective limit of routed or virtual models), on every session registration that carries a model and on every model or thinking-level update. The bridge SHALL use the same value as the window of the `stats_update` events it synthesizes when replaying session history. When pi exposes no positive finite value, the bridge SHALL omit the field rather than send a guess.

#### Scenario: Fresh session reports window at register
- **WHEN** a session using a model whose pi-reported window is 1,000,000 registers with the dashboard
- **THEN** the register message SHALL carry `contextWindow: 1000000` before any turn has run

#### Scenario: Reconnect replay uses the real window
- **WHEN** the bridge reconnects and replays history for a session whose model's pi-reported window is 1,000,000
- **THEN** every replayed `stats_update` carrying `contextUsage` SHALL report `contextWindow: 1000000`

#### Scenario: Model switch reports the new window
- **WHEN** the user switches a session from a 1,000,000-token model to a 200,000-token model
- **THEN** the next model update SHALL carry `contextWindow: 200000`

#### Scenario: Unknown window is omitted
- **WHEN** pi exposes no positive finite window for the current model
- **THEN** the register or model update SHALL NOT contain a `contextWindow` field

### Requirement: Context-window source precedence
The server SHALL record each session's context window with its source and rank sources as: bridge (register, model update, turn-end usage) > server registry (excluding fallback-synthesized metadata) > name heuristic. A same-model candidate SHALL replace the stored value only when its rank is at least the stored rank. An untagged stored value SHALL rank as registry.

#### Scenario: Idle session shows the true window
- **WHEN** an Opus session with a 1M window registers with 50,000 context tokens and no turn has run since the dashboard connected
- **THEN** the session's context usage SHALL be computed against 1,000,000 (about 5%), not 200,000

#### Scenario: Offline session resolves via server registry
- **WHEN** a session file is scanned or replayed with no live bridge, and the server registry knows its model's window
- **THEN** the session SHALL use the registry window instead of the name heuristic

#### Scenario: Registry becoming ready upgrades lower-tier values
- **WHEN** sessions were scanned before the server registry was built and hold heuristic or untagged windows, and the registry then becomes ready knowing their models
- **THEN** those sessions SHALL be updated to the registry window, persisted and broadcast without any user interaction

#### Scenario: Sessions loaded after the registry settled are resolved on load
- **WHEN** a session with a heuristic or untagged window is restored, unarchived or discovered after the registry has settled, and the registry knows its model
- **THEN** the session SHALL hold the registry window as soon as it is loaded

#### Scenario: Fallback-synthesized registry metadata is ignored
- **WHEN** the server registry's window for the session's model was synthesized by any default or floor (no configured, native or advertised value)
- **THEN** the server SHALL NOT use it as a registry-tier value

#### Scenario: Heuristic is the last resort
- **WHEN** neither the bridge nor the server registry provides a window for the session's model
- **THEN** the server SHALL use the name heuristic so a usage figure is still shown

#### Scenario: Replayed windows are not written back
- **WHEN** a session's history is replayed and the replayed events report a window
- **THEN** the session's stored window, source and model binding SHALL be unchanged by the replay

#### Scenario: Replay does not downgrade an authoritative value
- **WHEN** a session has a bridge-sourced window for model M and its history is replayed or rescanned while the model is still M
- **THEN** the bridge-sourced window SHALL be kept

### Requirement: Context window is bound to a model
The server SHALL record the model each stored window applies to. When the session's model differs from that model, the stored window SHALL be treated as stale and replaced: by a bridge value for the new model if one arrives, else by the registry window, else by the heuristic.

#### Scenario: Model change invalidates the old window
- **WHEN** the session's model changes from M1 to M2 (by any message) and no bridge value for M2 arrives
- **THEN** the session SHALL NOT keep M1's window and SHALL resolve M2's window from the registry, then the heuristic

#### Scenario: Reattach with a different model does not carry the old window
- **WHEN** a session re-registers with a model different from the one its stored window applies to, and without a window
- **THEN** the stored window SHALL be re-resolved for the new model

### Requirement: Context window wire input is validated
The server SHALL accept a bridge-supplied context window (on register, model update or turn-end usage) only if it is a positive safe integer no greater than 100,000,000. Any other value SHALL be ignored as if absent, without error.

#### Scenario: Replayed turn-end usage does not set the window
- **WHEN** a turn-end event is received with the replayed marker (for example on an ACP reconnect)
- **THEN** its context usage SHALL NOT change the session's stored window

#### Scenario: Malformed window is ignored
- **WHEN** a register or model update carries `contextWindow` equal to `0`, `-1`, `NaN`, `Infinity`, a string, or `1e12`
- **THEN** the server SHALL ignore it and resolve the window via the registry, then the heuristic

### Requirement: Usage displays use the session's resolved window
Context-usage displays SHALL use the session's server-resolved context window as the denominator whenever it is present, even if event-derived state carries a different window. Token counts SHALL continue to prefer the live event-derived value.

#### Scenario: Model switch updates the ring immediately
- **WHEN** a live session switches from a 1M model to a 200k model and no turn has run since
- **THEN** the ring and bar SHALL compute usage against 200,000 as soon as the session update arrives

#### Scenario: Stale event window is overridden
- **WHEN** event-derived state reports a 200,000 window but the session's resolved window is 1,000,000
- **THEN** the displayed percentage SHALL be computed against 1,000,000

### Requirement: Backward compatibility of the window field
The context-window field on register and model-update messages SHALL be optional. A server SHALL accept messages without it, and a bridge SHALL work against a server that ignores it.

#### Scenario: Old bridge against new server
- **WHEN** a bridge that does not send `contextWindow` registers
- **THEN** the server SHALL resolve the window via its registry or the heuristic and SHALL NOT error
