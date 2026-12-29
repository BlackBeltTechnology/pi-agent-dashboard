# Spec Delta

## MODIFIED Requirements

### Requirement: Source-tag stamp gated by strong signal; legacy fallback logged and non-persistent

When the server receives `session_register`, it SHALL
delegate the `source: "dashboard"` stamp decision to
`decideDashboardSource`. The function SHALL accept four inputs:
`dashboardSpawned` (strong signal), `pendingCount` (legacy cwd-FIFO
counter snapshot), `isNewSession`, and `strictCorrelation` (server env
flag).

The function SHALL return `{ shouldStamp, consumeLegacyCounter,
persistMeta }`:

- **Strong-signal branch:** when `dashboardSpawned === true`,
  `shouldStamp = true`, `consumeLegacyCounter = false`,
  `persistMeta = true`. The server SHALL update `sessionManager`,
  broadcast `session_updated`, AND persist `{ source: "dashboard" }`
  to the session's `.meta.json` sidecar via `mergeSessionMeta`.

- **Legacy fallback branch:** when `dashboardSpawned !== true` AND
  `pendingCount > 0` AND `isNewSession === true` AND
  `strictCorrelation === false`, `shouldStamp = true`,
  `consumeLegacyCounter = true`, `persistMeta = false`. The server
  SHALL update `sessionManager`, broadcast `session_updated`, decrement
  the cwd counter, AND log a single-line warning identifying
  `sessionId` and `cwd`. The server SHALL NOT write the sidecar.

- **Strict-mode suppression:** when `dashboardSpawned !== true` AND
  `strictCorrelation === true`, the legacy branch SHALL be suppressed
  regardless of `pendingCount`. Return value SHALL be
  `{ shouldStamp: false, consumeLegacyCounter: false,
  persistMeta: false }`. The server SHALL NOT update state, broadcast,
  consume the counter, or write the sidecar.

- **No-match branch:** otherwise return all-`false`.

The server SHALL read `strictCorrelation` once at module init from
`process.env.STRICT_SPAWN_CORRELATION === "1"`.

#### Scenario: Strong signal stamps and persists
- **WHEN** `session_register { sessionId: "S", cwd: "/p", dashboardSpawned: true }` arrives
- **THEN** `sessionManager.update(S, { source: "dashboard" })` SHALL be called
- **AND** `broadcastSessionUpdated(S, { source: "dashboard" })` SHALL be called
- **AND** `mergeSessionMeta(sessionFile, { source: "dashboard" })` SHALL be called
- **AND** the legacy cwd counter SHALL NOT be decremented
- **AND** no fallback log line SHALL be emitted

#### Scenario: Strong signal on reattach re-stamps without persisting twice
- **WHEN** the same session reattaches with `dashboardSpawned: true` and current `source === "dashboard"`
- **THEN** `sessionManager.update` SHALL NOT be invoked (idempotent guard already in code)
- **AND** `broadcastSessionUpdated` SHALL NOT be invoked
- **AND** `mergeSessionMeta` MAY still be invoked (best-effort, idempotent for identical content)

#### Scenario: Legacy fallback stamps in memory but not on disk
- **WHEN** `session_register { sessionId: "S", cwd: "/p" }` arrives without `dashboardSpawned`
- **AND** `pendingDashboardSpawns.get("/p") === 1`
- **AND** `isNewSession === true`
- **AND** `STRICT_SPAWN_CORRELATION !== "1"`
- **THEN** `sessionManager.update(S, { source: "dashboard" })` SHALL be called
- **AND** `broadcastSessionUpdated(S, { source: "dashboard" })` SHALL be called
- **AND** the counter for `/p` SHALL be decremented (entry removed when reaching 0)
- **AND** `mergeSessionMeta` SHALL NOT be called
- **AND** exactly one log line matching `[event-wiring] cwd-FIFO source-stamp fallback sessionId=S cwd=/p` SHALL be emitted

#### Scenario: Strict mode suppresses legacy fallback entirely
- **WHEN** the same legacy register arrives but `STRICT_SPAWN_CORRELATION === "1"`
- **THEN** `sessionManager.update` SHALL NOT be called
- **AND** `broadcastSessionUpdated` SHALL NOT be called
- **AND** the counter for `/p` SHALL NOT be decremented
- **AND** `mergeSessionMeta` SHALL NOT be called
- **AND** no fallback log line SHALL be emitted

#### Scenario: No pending entry → no stamp
- **WHEN** any `session_register` arrives, `dashboardSpawned !== true`, and `pendingCount === 0`
- **THEN** the server SHALL NOT stamp `source: "dashboard"` regardless of `strictCorrelation`
