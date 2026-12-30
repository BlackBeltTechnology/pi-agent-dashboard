## MODIFIED Requirements

### Requirement: Bridge event count for skip-wipe detection
The bridge extension SHALL include an `eventCount` field in the `session_register` message, representing the number of conversation entries in the current session branch. A bridge that supports it SHALL also include `leafEntryId` (the id of the last entry of that branch) and `liveTailOpen` (true when a turn is in progress — the same value the bridge then uses for its own replay); both are optional. The server SHALL store `eventCount` as `lastEntryCount` (and `leafEntryId` with it) and compare against them on subsequent reconnects to decide whether to wipe the event store. A wipe SHALL be skipped only for a register that carries `leafEntryId`, which a bridge sends only when it also marks replayed events; a register without it SHALL always wipe. For a match with an earlier bridge register, the wipe SHALL be skipped only when the stored events are complete: the replay that filled the store ended with `replay_complete`. A cold hydration SHALL also record a fingerprint of the hydrated branch (entry count, leaf entry id, and the store's highest seq after the insert). A register SHALL skip the wipe for that fingerprint only when `eventCount` and `leafEntryId` match it, `liveTailOpen` is `false`, and the store has not changed since the hydration. The kept store then equals what the bridge replay would have stored, apart from event timestamps and context-window metadata, which are accepted differences.

#### Scenario: Event count matches — skip wipe
- **WHEN** bridge reconnects with `session_register { sessionId: "s1", eventCount: 200, leafEntryId: "e200" }` and the server's stored `lastEntryCount` and leaf for session "s1" are `200` and `"e200"`, recorded by an earlier bridge register whose replay ended with `replay_complete`, and events exist in the event store
- **THEN** the server SHALL NOT call `deleteEventsForSession("s1")`
- **AND** the server SHALL NOT send `session_state_reset` to browsers at register
- **AND** the server SHALL leave bridge replay mode after receiving `replay_complete`

#### Scenario: A replay over a complete store was cut off — skip wipe
- **WHEN** the server kept a complete store for a register, the socket closed before that replay's `replay_complete`, and the bridge reconnects with the same `eventCount` and `leafEntryId`
- **THEN** the server SHALL NOT wipe the stored events

#### Scenario: The replay that filled the store was cut off — full wipe
- **WHEN** the socket closed before `replay_complete` during the replay that was filling the store of session "s1", and the bridge reconnects with the same `eventCount` and `leafEntryId`
- **THEN** the server SHALL perform the full wipe
- **AND** after the new replay the store SHALL hold the whole branch

#### Scenario: The session timed out after a complete replay — skip wipe
- **WHEN** a session with a complete store was unregistered by heartbeat timeout and its bridge reconnects with the same `eventCount` and `leafEntryId`
- **THEN** the server SHALL NOT wipe the stored events

#### Scenario: Event count mismatch — full wipe
- **WHEN** bridge reconnects with `session_register { sessionId: "s1", eventCount: 150 }` but the server's stored `lastEntryCount` for "s1" is `200`
- **THEN** the server SHALL call `deleteEventsForSession("s1")`
- **AND** the server SHALL send `session_state_reset` to browser subscribers

#### Scenario: No eventCount provided — full wipe (backward compat)
- **WHEN** bridge reconnects with `session_register` without `eventCount`
- **THEN** the server SHALL perform the existing full wipe behavior

#### Scenario: Session ID changed — always full wipe
- **WHEN** bridge reconnects with a different `sessionId` than previously registered on the same WebSocket
- **THEN** the server SHALL perform the full wipe regardless of `eventCount`

#### Scenario: Old bridge with a matching eventCount — full wipe
- **WHEN** a bridge that sends no `leafEntryId` reconnects with an `eventCount` equal to the stored `lastEntryCount`
- **THEN** the server SHALL perform the full wipe

#### Scenario: Resume after browsing a cold session — skip wipe
- **WHEN** an ended session was cold-hydrated from a transcript whose branch has 6,531 entries and leaf entry id `e-last`, and nothing was inserted for it since
- **AND** a bridge then registers it with `eventCount: 6531`, `leafEntryId: "e-last"`, `liveTailOpen: false`
- **THEN** the server SHALL NOT wipe the stored events and SHALL NOT send `session_state_reset`
- **AND** the replayed events SHALL NOT be inserted again

#### Scenario: Hydration-learned fingerprint with a different leaf — full wipe
- **WHEN** a cold-hydrated session is registered with a matching `eventCount` but a different `leafEntryId`
- **THEN** the server SHALL perform the full wipe

#### Scenario: Hydration-learned fingerprint while a turn is in progress — full wipe
- **WHEN** a cold-hydrated session is registered with matching `eventCount` and `leafEntryId` but `liveTailOpen: true`
- **THEN** the server SHALL perform the full wipe, so the bridge's still-open tool calls replace the hydration's closed ones

#### Scenario: Old bridge without leafEntryId after cold hydration — full wipe
- **WHEN** a cold-hydrated session is registered with a matching `eventCount` but no `leafEntryId` or no `liveTailOpen`
- **THEN** the server SHALL perform the full wipe

#### Scenario: Store changed after hydration — full wipe
- **WHEN** a cold-hydrated session receives a server-synthesized event (for example a session-end heal event) and is then registered with a matching fingerprint
- **THEN** the server SHALL perform the full wipe

#### Scenario: Transcript without a resolvable leaf records no fingerprint
- **WHEN** a cold hydration reads a transcript whose branch has no entry id
- **THEN** no fingerprint SHALL be recorded and the next register SHALL perform the full wipe
