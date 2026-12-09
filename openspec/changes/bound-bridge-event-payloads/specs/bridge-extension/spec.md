## MODIFIED Requirements

### Requirement: Remove stats_update message send from bridge
The bridge extension SHALL NOT call `extractTurnStats()` or send `stats_update` protocol messages. The `turn_end` event SHALL be forwarded as a raw `event_forward` message.

The bridge SHALL enrich `turn_end` events with `contextUsage` from `ctx.getContextUsage()` before forwarding, since this data is only available via the pi process API.

The forwarded `turn_end` SHALL NOT carry pi's boundary payload (`context`, `entries`, `toolResults`), per the boundary-payload redaction of `catch-all-event-forwarding`, whether or not `contextUsage` is available.

#### Scenario: turn_end forwarded with contextUsage enrichment
- **WHEN** a `turn_end` event fires
- **THEN** the bridge SHALL attach `contextUsage` (from `ctx.getContextUsage()`) to the event data and forward it as `event_forward`

#### Scenario: No stats_update message sent
- **WHEN** a `turn_end` event fires
- **THEN** the bridge SHALL NOT send a `stats_update` protocol message

#### Scenario: turn_end without contextUsage is still redacted
- **WHEN** a `turn_end` event fires and `ctx.getContextUsage()` returns `undefined`
- **THEN** the forwarded `turn_end` has no `contextUsage`, `context`, `entries` or `toolResults` field
- **AND** it still carries `turnIndex` and `message`

#### Scenario: Context stats still update after redaction
- **WHEN** a `turn_end` with `contextUsage.tokens` 46056 is forwarded
- **THEN** the session's `contextTokens` becomes 46056
